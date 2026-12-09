import 'server-only';
import { inflateRawSync } from 'node:zlib';

// Reads the cells of an Excel workbook (.xlsx) or a CSV file into plain rows of text, with no dependency:
// an .xlsx file is a zip of XML parts, and only the cell values are needed (no formulas, styles or dates).
// Used by the vault import, so it is strict about size: zip bombs and huge sheets are refused.

export type Sheet = { name: string; rows: string[][] };

const MAX_PART = 20 * 1024 * 1024; // largest unpacked XML part
const MAX_ROWS = 5000;
const MAX_COLS = 50;

export class SheetError extends Error {}

export function readSpreadsheet(bytes: Buffer, fileName: string): Sheet[] {
  const isZip = bytes.length > 4 && bytes.readUInt32LE(0) === 0x04034b50;
  if (isZip) return readXlsx(bytes);
  if (/\.xls$/i.test(fileName) || (bytes[0] === 0xd0 && bytes[1] === 0xcf)) {
    throw new SheetError('That is an old-style .xls file. In Excel, use File → Save As → Excel Workbook (.xlsx), then upload that.');
  }
  return [{ name: fileName.replace(/\.[^.]+$/, ''), rows: readCsv(bytes.toString('utf8')) }];
}

// ---- zip

function unzip(buf: Buffer): Map<string, () => Buffer> {
  // The end-of-central-directory record is in the last 64 KB (it may be followed by a comment).
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new SheetError('That file looks damaged. Open it in Excel and save it again.');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, () => Buffer>();
  for (let n = 0; n < count && n < 2000; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new SheetError('That file looks damaged. Open it in Excel and save it again.');
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    out.set(name, () => {
      if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new SheetError('That file looks damaged.');
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + size);
      if (method === 0) return data;
      if (method !== 8) throw new SheetError('That file uses a compression Hub can\'t read. Save it again from Excel.');
      try {
        return inflateRawSync(data, { maxOutputLength: MAX_PART });
      } catch {
        throw new SheetError('That spreadsheet is too large or damaged. Keep it to the logins only.');
      }
    });
  }
  return out;
}

// ---- xlsx

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : entities[e.toLowerCase()]);
/** All the text in an element: plain <t> or rich-text runs, ignoring phonetic hints (<rPh>). */
const textOf = (xml: string) =>
  unescapeXml([...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];

function readXlsx(buf: Buffer): Sheet[] {
  const zip = unzip(buf);
  const part = (name: string) => zip.get(name)?.().toString('utf8');
  const workbook = part('xl/workbook.xml');
  if (!workbook) throw new SheetError('That isn\'t an Excel workbook. Upload an .xlsx or .csv file.');

  const rels = new Map<string, string>();
  for (const m of (part('xl/_rels/workbook.xml.rels') ?? '').matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(m[0], 'Id'), target = attr(m[0], 'Target');
    if (id && target) rels.set(id, target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  }
  const shared = [...(part('xl/sharedStrings.xml') ?? '').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));

  const sheets: Sheet[] = [];
  for (const m of workbook.matchAll(/<sheet\b[^>]*>/g)) {
    if (attr(m[0], 'state') === 'hidden' || attr(m[0], 'state') === 'veryHidden') continue;
    const target = rels.get(attr(m[0], 'r:id') ?? '');
    const xml = target && part(target);
    if (!xml) continue;
    sheets.push({ name: unescapeXml(attr(m[0], 'name') ?? 'Sheet'), rows: sheetRows(xml, shared) });
  }
  return sheets;
}

const colIndex = (ref: string) => {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

function sheetRows(xml: string, shared: string[]): string[][] {
  const rows: string[][] = [];
  for (const r of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    if (rows.length >= MAX_ROWS) throw new SheetError(`That sheet has over ${MAX_ROWS} rows. Keep it to the logins only.`);
    const row: string[] = [];
    let next = 0;
    for (const c of (r[1] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attr(c[1], 'r');
      const i = ref ? colIndex(ref) : next;
      next = i + 1;
      if (i < 0 || i >= MAX_COLS) continue;
      const type = attr(c[1], 't');
      const inner = c[2] ?? '';
      const v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let value = '';
      if (type === 's') value = shared[Number(v)] ?? '';
      else if (type === 'inlineStr') value = textOf(inner);
      else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
      else if (v != null) value = unescapeXml(v);
      row[i] = value;
    }
    rows.push(Array.from(row, (x) => (x ?? '').trim()));
  }
  return rows;
}

// ---- csv

export function readCsv(text: string): string[][] {
  text = text.replace(/^﻿/, '');
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const delim = [',', ';', '\t'].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) { row.push(cell.trim()); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell.trim()); rows.push(row); row = []; cell = '';
      if (rows.length > MAX_ROWS) throw new SheetError(`That file has over ${MAX_ROWS} rows. Keep it to the logins only.`);
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.map((r) => r.slice(0, MAX_COLS));
}
