import 'server-only';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { balance, type Invoice, type InvoiceItem, type Payment } from './invoices';
import type { Settings } from './settings';

// Draws an invoice as an A4 PDF in the same layout as BeamX's Zoho invoices.
// Uses the standard PDF fonts (no downloads); text they can't show (e.g. ₦) is swapped for a safe equivalent.

const BLUE = rgb(0.06, 0.35, 0.88);       // #0F5AE0
const NAVY = rgb(0.01, 0.26, 0.56);       // #02428E
const INK = rgb(0.11, 0.11, 0.1);
const MUTED = rgb(0.4, 0.42, 0.46);
const LINE = rgb(0.85, 0.86, 0.88);
const TINT = rgb(0.9, 0.95, 1);
const W = 595.28, H = 841.89, M = 48;

// Read once per server instance. next.config.mjs makes sure the file ships with the server code.
let logoFile: Promise<Buffer> | undefined;
const logoBytes = () => (logoFile ??= readFile(path.join(process.cwd(), 'public', 'invoice-logo.jpg')));

const money = (n: number | string) => Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export async function invoicePdf(inv: Invoice, items: InvoiceItem[], payments: Payment[], s: Settings): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${inv.number} - ${inv.client_name}`);
  pdf.setAuthor(s.company_name);
  pdf.setCreator('Hub (BeamX Solutions)');
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  // Text the standard fonts can't encode becomes something they can.
  const safe = (text: string, font: PDFFont) =>
    [...text.replace(/₦/g, 'NGN ').replace(/[​-‍﻿]/g, '')].map((ch) => {
      if (ch === '\n') return ch;
      try { font.encodeText(ch); return ch; } catch { return '?'; }
    }).join('');
  const width = (t: string, size: number, font: PDFFont) => font.widthOfTextAtSize(safe(t, font), size);
  /** Splits text into lines that fit `maxWidth`, keeping the author's own line breaks. */
  const wrap = (text: string, size: number, font: PDFFont, maxWidth: number) => {
    const out: string[] = [];
    for (const para of safe(text, font).split('\n')) {
      let line = '';
      for (const word of para.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(next, size) <= maxWidth || !line) line = next;
        else { out.push(line); line = word; }
      }
      out.push(line);
    }
    return out;
  };

  let page: PDFPage = pdf.addPage([W, H]);
  let y = H - M;
  const text = (t: string, x: number, yy: number, o: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb>; align?: 'left' | 'right' } = {}) => {
    const size = o.size ?? 9.5, font = o.font ?? regular;
    const str = safe(t, font);
    const xx = o.align === 'right' ? x - font.widthOfTextAtSize(str, size) : x;
    page.drawText(str, { x: xx, y: yy, size, font, color: o.color ?? INK });
  };
  const newPageIfNeeded = (room: number) => {
    if (y - room < M + 30) { page = pdf.addPage([W, H]); y = H - M; }
  };

  // ---- Header: title and balance (left), logo box (right)
  text('INVOICE', M, y - 26, { size: 30, color: BLUE });
  text(`Invoice# ${inv.number}`, M, y - 46, { size: 10, font: bold, color: NAVY });
  text('Balance Due', M, y - 72, { size: 8.5, font: bold });
  text(`${inv.currency}${money(balance(inv))}`, M, y - 89, { size: 13, font: bold });
  if (inv.status === 'paid') text('PAID', M, y - 108, { size: 11, font: bold, color: rgb(0.12, 0.48, 0.3) });
  if (inv.status === 'void') text('VOID', M, y - 108, { size: 11, font: bold, color: rgb(0.77, 0.22, 0.18) });

  // BeamX's logo, the same image as on the Zoho invoices (public/invoice-logo.jpg, 800 x 523).
  const logo = await pdf.embedJpg(await logoBytes());
  const boxW = 190, boxH = boxW * (logo.height / logo.width), boxX = W - M - boxW, boxY = y - boxH;
  page.drawImage(logo, { x: boxX, y: boxY, width: boxW, height: boxH });

  // Company details under the logo, right-aligned
  let cy = boxY - 18;
  text(s.company_name, W - M, cy, { size: 10, font: bold, align: 'right' });
  for (const l of [...s.company_address.split('\n'), s.company_phone, s.company_email, s.company_website].filter(Boolean)) {
    cy -= 14; text(l, W - M, cy, { size: 9.5, color: NAVY, align: 'right' });
  }

  // ---- Dates (left) and Bill To (right)
  y = Math.min(cy, y - 130) - 40;
  const rowsLeft: [string, string][] = [['Invoice Date :', day(inv.issued_on)], ['Terms :', inv.terms], ['Due Date :', day(inv.due_on)]];
  rowsLeft.forEach(([k, v], i) => { text(k, M, y - i * 18, { color: NAVY }); text(v, M + 125, y - i * 18); });
  text('Bill To', W / 2 + 20, y - 14, { color: NAVY });
  text(inv.client_name, W / 2 + 20, y - 30, { font: bold, size: 10.5 });
  // A one-off customer's address, under their name (up to 6 lines, as the form allows).
  const address = (inv.bill_address ?? '').split('\n').filter(Boolean).slice(0, 6).flatMap((l) => wrap(l, 9.5, regular, W / 2 - 20 - M)).slice(0, 8);
  address.forEach((l, i) => text(l, W / 2 + 20, y - 44 - i * 13, { size: 9.5 }));
  y -= Math.max(70, 54 + address.length * 13);

  // ---- Items table
  const cols = { n: M + 10, desc: M + 34, qty: W - M - 170, rate: W - M - 90, amount: W - M - 8 };
  const drawHead = () => {
    page.drawRectangle({ x: M, y: y - 22, width: W - 2 * M, height: 22, color: BLUE });
    text('#', cols.n, y - 15, { color: rgb(1, 1, 1) });
    text('Item & Description', cols.desc, y - 15, { color: rgb(1, 1, 1) });
    text('Qty', cols.qty, y - 15, { color: rgb(1, 1, 1), align: 'right' });
    text('Rate', cols.rate, y - 15, { color: rgb(1, 1, 1), align: 'right' });
    text('Amount', cols.amount, y - 15, { color: rgb(1, 1, 1), align: 'right' });
    y -= 22;
  };
  drawHead();
  items.forEach((it, i) => {
    const lines = wrap(it.description, 9, regular, cols.qty - cols.desc - 50);
    const rowH = Math.max(26, 12 * lines.length + 14);
    if (y - rowH < M + 40) { page = pdf.addPage([W, H]); y = H - M; drawHead(); }
    text(String(i + 1), cols.n, y - 16);
    lines.forEach((l, j) => text(l, cols.desc, y - 16 - j * 12, { size: 9, color: MUTED }));
    text(money(it.qty), cols.qty, y - 16, { align: 'right' });
    text(money(it.rate), cols.rate, y - 16, { align: 'right' });
    text(money(it.amount), cols.amount, y - 16, { align: 'right' });
    y -= rowH;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: LINE });
  });

  // ---- Totals
  newPageIfNeeded(110);
  const tx = W - M - 130, vx = W - M - 8;
  y -= 20; text('Sub Total', tx, y, { align: 'right' }); text(money(inv.subtotal), vx, y, { align: 'right' });
  y -= 24; text('Total', tx, y, { font: bold, align: 'right' }); text(`${inv.currency}${money(inv.total)}`, vx, y, { font: bold, align: 'right' });
  if (Number(inv.amount_paid) > 0) {
    y -= 22; text('Payment Made', tx, y, { align: 'right' }); text(`(-) ${money(inv.amount_paid)}`, vx, y, { align: 'right', color: rgb(0.77, 0.22, 0.18) });
  }
  y -= 14;
  page.drawRectangle({ x: W / 2 + 20, y: y - 30, width: W / 2 - M - 20, height: 30, color: TINT });
  text('Balance Due', tx, y - 19, { font: bold, align: 'right' });
  text(`${inv.currency}${money(balance(inv))}`, vx, y - 19, { font: bold, align: 'right' });
  y -= 60;

  // ---- Payments received (when any)
  if (payments.length) {
    newPageIfNeeded(30 + payments.length * 14);
    text('Payments received', M, y, { color: NAVY, size: 10.5 }); y -= 16;
    for (const p of payments) { text(`${day(p.paid_on)}   ${inv.currency}${money(p.amount)}${p.note ? `   ${p.note}` : ''}`, M, y, { size: 8.5, color: MUTED }); y -= 13; }
    y -= 10;
  }

  // ---- Notes, bank details, terms
  const block = (title: string, body: string | null, size = 8.5) => {
    if (!body) return;
    const lines = wrap(body, size, regular, W - 2 * M);
    newPageIfNeeded(24 + lines.length * (size + 3.5));
    text(title, M, y, { color: NAVY, size: 10.5 }); y -= 16;
    for (const l of lines) { text(l, M, y, { size, color: INK }); y -= size + 3.5; }
    y -= 12;
  };
  block('Notes', inv.notes);
  const bank = [s.bank_name, s.bank_account_number, s.bank_account_name].filter(Boolean);
  if (bank.length) {
    newPageIfNeeded(16 * bank.length + 10);
    for (const l of bank) { text(l, M, y, { size: 10.5 }); y -= 15; }
    y -= 14;
  }
  block('Terms & Conditions', inv.conditions);

  // ---- Footer on every page
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    p.drawLine({ start: { x: M, y: M + 4 }, end: { x: W - M, y: M + 4 }, thickness: 0.6, color: LINE });
    const foot = safe(`${s.company_name} · ${s.company_website}`, regular);
    p.drawText(foot, { x: M, y: M - 10, size: 8, font: regular, color: MUTED });
    const n = `${i + 1} of ${pages.length}`;
    p.drawText(n, { x: W - M - regular.widthOfTextAtSize(n, 8), y: M - 10, size: 8, font: regular, color: MUTED });
  });
  void width;
  return pdf.save();
}
