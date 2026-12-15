import Link from 'next/link';
import type { ReactNode } from 'react';

// A small Markdown renderer for wiki pages. It builds React elements directly (never HTML strings), so page
// text can't inject markup or scripts. Supported: ## headings, paragraphs, **bold**, *italic*, `code`,
// ``` code blocks ```, - lists, 1. lists, - [ ] steps (shown numbered), > quotes, ---, [text](https://…), bare links and
// [[Page title]] or [[Page title|label]] links between wiki pages, | tables | (a <br> in a cell is a line break) and
// ![images](/files/doc/<key>) uploaded in the editor (no other image addresses: those would show as their alt text).
// A backslash before punctuation (\\*, \\_, \\[) shows the character itself, as the document editor
// (components/DocEditor.tsx) writes them.

const SAFE_URL = /^(https?:\/\/|mailto:|\/)/i;
const IMAGE_SRC = /^\/files\/doc\/[A-Za-z0-9_-]{16,64}$/;
const INLINE = /(!\[[^\]\n]*\]\([^)\s]+(?:\s+"[^"\n]*")?\))|(\\[\\`*_{}[\]()#+\-.!|>~<])|(`[^`\n]+`)|(\[\[[^\]\n]+\]\])|(\[[^\]\n]+\]\([^)\s]+\))|(\*\*[^*\n]+\*\*)|(\*[^*\s][^*\n]*\*|_[^_\s][^_\n]*_)|(https?:\/\/[^\s<]*[^\s<.,:;"')\]])/g;

function inline(text: string, titles: Map<string, number>, key = 'i'): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0, n = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${key}-${n++}`;
    const [all, image, escaped, code, wiki, link, bold, italic, url] = m;
    if (image) {
      const [, alt, src] = image.match(/^!\[([^\]]*)\]\(([^)\s]+)/)!;
      const altText = alt.replace(/\\(.)/g, '$1');
      out.push(IMAGE_SRC.test(src) ? <img key={k} src={src} alt={altText} loading="lazy" className="md-img" /> : altText);
    } else if (escaped) out.push(escaped.slice(1));
    else if (code) out.push(<code key={k}>{code.slice(1, -1)}</code>);
    else if (wiki) {
      const [target, label] = wiki.slice(2, -2).split('|').map((s) => s.trim());
      const id = titles.get(target.toLowerCase());
      out.push(id
        ? <Link key={k} href={`/team/wiki/${id}`} className="wiki-link">{label || target}</Link>
        : <Link key={k} href={`/team/wiki/new?title=${encodeURIComponent(target)}`} className="wiki-link wiki-link--missing" title="No page with this title yet. Click to create it.">{label || target}</Link>);
    } else if (link) {
      const [, label, href] = link.match(/^\[([^\]]+)\]\(([^)]+)\)$/)!;
      out.push(SAFE_URL.test(href)
        ? <a key={k} href={href} {...(href.startsWith('/') ? {} : { target: '_blank', rel: 'noreferrer noopener' })}>{inline(label, titles, k)}</a>
        : label);
    } else if (bold) out.push(<strong key={k}>{inline(bold.slice(2, -2), titles, k)}</strong>);
    else if (italic) out.push(<em key={k}>{inline(italic.slice(1, -1), titles, k)}</em>);
    else if (url) out.push(<a key={k} href={url} target="_blank" rel="noreferrer noopener">{url.replace(/^https?:\/\//, '')}</a>);
    else out.push(all);
    last = m.index + all.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Joins lines with <br /> so single line breaks in the text are kept. */
const lines = (rows: string[], titles: Map<string, number>, key: string) =>
  rows.flatMap((r, i) => (i ? [<br key={`${key}-br${i}`} />, ...inline(r, titles, `${key}-${i}`)] : inline(r, titles, `${key}-${i}`)));

const LIST = /^(\s*)([-*]|\d+[.)])\s+(.*)$/;

// | A | B | tables: a row of cells, a | --- | :---: | line under it, then body rows until a line without a |.
const TABLE_SEP = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const isTable = (rows: string[], i: number) => rows[i].includes('|') && i + 1 < rows.length && rows[i + 1].includes('|') && TABLE_SEP.test(rows[i + 1]);
/** A table row's cells. A \\| in a cell is a | in the text, so only unescaped pipes split. */
const cellsOf = (row: string) => row.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim());
type Align = 'left' | 'center' | 'right' | undefined;
const alignOf = (c: string): Align => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : undefined);

export function Markdown({ text, titles = new Map() }: { text: string; titles?: Map<string, number> }) {
  // A line holding only "&nbsp;" is how an empty line from an early version of the document editor was saved.
  const rows = text.replace(/\r\n?/g, '\n').replace(/^[ \t]*&nbsp;[ \t]*$/gm, '').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < rows.length) {
    const row = rows[i];
    const key = `b${i}`;
    if (/^\s*```/.test(row)) {
      const code: string[] = [];
      i++;
      while (i < rows.length && !/^\s*```/.test(rows[i])) code.push(rows[i++]);
      i++; // closing fence
      blocks.push(<pre key={key} className="md-pre"><code>{code.join('\n')}</code></pre>);
      continue;
    }
    const h = row.match(/^(#{1,4})\s+(.+)$/);
    if (h) {
      const level = Math.min(4, h[1].length + 1); // # → h2: the page title is the only h1
      const content = inline(h[2].replace(/\s*#+\s*$/, ''), titles, key);
      blocks.push(level === 2 ? <h2 key={key}>{content}</h2> : level === 3 ? <h3 key={key}>{content}</h3> : <h4 key={key}>{content}</h4>);
      i++;
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(row)) { blocks.push(<hr key={key} />); i++; continue; }
    if (isTable(rows, i)) {
      const head = cellsOf(row);
      const align = cellsOf(rows[i + 1]).map(alignOf);
      i += 2;
      const body: string[][] = [];
      while (i < rows.length && rows[i].trim() && rows[i].includes('|')) body.push(cellsOf(rows[i++]));
      const cell = (t: string, k: string) => lines(t.split(/<br\s*\/?>/i), titles, k);
      const style = (j: number) => (align[j] ? { textAlign: align[j] } : undefined);
      blocks.push(
        <div key={key} className="md-table">
          <table>
            {head.some(Boolean) && <thead><tr>{head.map((c, j) => <th key={j} style={style(j)}>{cell(c, `${key}-h${j}`)}</th>)}</tr></thead>}
            <tbody>
              {body.map((r, ri) => <tr key={ri}>{head.map((_, j) => <td key={j} style={style(j)}>{cell(r[j] ?? '', `${key}-${ri}-${j}`)}</td>)}</tr>)}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*>/.test(row)) {
      const quote: string[] = [];
      while (i < rows.length && /^\s*>/.test(rows[i])) quote.push(rows[i++].replace(/^\s*>\s?/, ''));
      blocks.push(<blockquote key={key}>{lines(quote, titles, key)}</blockquote>);
      continue;
    }
    if (LIST.test(row)) {
      const items: { depth: number; ordered: boolean; text: string }[] = [];
      while (i < rows.length && LIST.test(rows[i])) {
        const [, indent, marker, t] = rows[i].match(LIST)!;
        const item = { depth: Math.min(3, Math.floor(indent.replace(/\t/g, '  ').length / 2)), ordered: /\d/.test(marker), text: t };
        // A top-level switch between "- " and "1. " starts a new list.
        if (items.length && item.depth === 0 && item.ordered !== items[0].ordered) break;
        items.push(item);
        i++;
      }
      // "- [ ] step" lists are shown as numbered steps (no tick boxes, which can't be ticked here anyway).
      // A step written "- [x]" gets a tick mark in front.
      const isTask = (t: string) => /^\[( |x|X)\]\s/.test(t);
      const ordered = items[0].ordered || items.every((it) => it.depth > 0 || isTask(it.text));
      const lis = items.map((it, j) => {
        const task = it.text.match(/^\[( |x|X)\]\s+(.*)$/);
        const style = it.depth ? { marginLeft: `${it.depth * 1.4}em` } : undefined;
        return task
          ? <li key={j} style={style}>{task[1] !== ' ' && <span className="md-done" aria-label="Done">✓ </span>}{inline(task[2], titles, `${key}-${j}`)}</li>
          : <li key={j} style={style}>{inline(it.text, titles, `${key}-${j}`)}</li>;
      });
      blocks.push(ordered ? <ol key={key}>{lis}</ol> : <ul key={key}>{lis}</ul>);
      continue;
    }
    if (!row.trim()) { i++; continue; }
    const para: string[] = [];
    while (i < rows.length && rows[i].trim() && !/^\s*(```|#{1,4}\s|>|(-{3,}|\*{3,})\s*$)/.test(rows[i]) && !LIST.test(rows[i]) && !isTable(rows, i)) para.push(rows[i++]);
    if (para.length === 0) para.push(rows[i++]); // e.g. "## " with no heading text: show it as written
    blocks.push(<p key={key}>{lines(para, titles, key)}</p>);
  }
  return <div className="md">{blocks}</div>;
}
