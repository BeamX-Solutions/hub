import 'server-only';
import { db } from './db';
import { todayISO } from './format';
import type { Priority } from './labels';
import type { NewSuggestion, WeeklyReport } from './weekly';

// Suggestions from a weekly report without Claude: plain rules over the report's own layout. Lines under a Backlog
// heading that no open task covers become "New task"; lines under a Tasks/Done heading that match an open task become
// "Mark done". A ### heading (or a line like "Acme Bakery:") names the client for the lines under it. Like Claude's
// suggestions, nothing changes until a person applies one. Runs every time a report is saved.

type Section = 'backlog' | 'done' | 'other';
type Line = { section: Section; group: string | null; text: string; raw: string; sub: string[]; checked: boolean };

const BACKLOG = /^(backlog|next|next steps?|next week|to ?do|todo|upcoming|planned|plans?|plans? for (next|this) week|what'?s next|in progress|ongoing|pending|blockers?)$/;
const DONE = /^(tasks?|tasks? (done|completed)|done|completed|finished|accomplishments?|achievements?|this week|last week|work done|what i did|progress)$/;
const PLACEHOLDER = new Set(['', 'whats next', 'what you finished in a sentence or two', 'none', 'nil', 'na', 'n a', 'tbd']);
const BULLET = /^(\s*)(?:[-*+•●▪◦–]|\d{1,2}[.)])\s+(.*)$/;

/** Lowercase words only: Markdown, links and punctuation removed. */
export function norm(s: string): string {
  return s.toLowerCase()
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[’‘`]/g, "'").replace(/'/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** For comparing names and titles: like norm, with plurals made singular ("Velvet Palms" = "Velvet Palm", "Bakeries" = "Bakery"). */
const singular = (w: string) => (w.length > 4 && w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const key = (s: string) => norm(s).split(' ').map(singular).join(' ');

/** Report text without Markdown: bold/italic/code marks dropped, escaped characters (\*, \_) kept as themselves. */
const ESCAPED = ['*', '_', '`', '~'];
function clean(s: string): string {
  const marked = s.replace(/\\([\\`*_{}[\]()#+\-.!|>~<])/g, (_, c: string) => {
    const i = ESCAPED.indexOf(c);
    return i >= 0 ? String.fromCharCode(0xe000 + i) : c; // kept out of the way of the mark-stripping below
  });
  return marked.replace(/\*\*|__|~~|`/g, '').replace(/(^|\s)[*_](\S)/g, '$1$2').replace(/(\S)[*_](?=\s|$|[.,;:!?])/g, '$1')
    .replace(/[\ue000-\ue003]/g, (c) => ESCAPED[c.charCodeAt(0) - 0xe000]).trim();
}

/**
 * Splits a report into its lines of work, each with the section and group heading it sits under. Reports come typed in
 * Hub's editor, as Markdown, or pasted from Word, so sections may be "## Backlog", "Backlog:", "**Backlog**" or a
 * numbered "2. Backlog"; groups may be "### Acme Bakery", "Acme Bakery:" or a short line naming a client
 * (`isGroup`). In a Backlog or Tasks section, plain sentences count as lines of work as well as bullets.
 */
export function readReport(body: string, isGroup: (name: string) => boolean = () => false): Line[] {
  const out: Line[] = [];
  let section: Section = 'other';
  let group: string | null = null;
  let sectionLevel = 2; // a # heading at this level or above, that isn't a section name, ends the section
  let sectionStart = 0; // sub-bullets attach only to a line in the current section
  const setSection = (sec: Section, level: number) => { section = sec; group = null; sectionLevel = level; sectionStart = out.length; };
  const sectionOf = (n: string): Section | null => (BACKLOG.test(n) ? 'backlog' : DONE.test(n) ? 'done' : null);

  for (const rawLine of body.replace(/\r\n?/g, '\n').replace(/&nbsp;|\u00a0/g, ' ').split('\n')) {
    if (!rawLine.trim()) continue;
    const b = rawLine.match(BULLET);
    if (b) {
      let text = clean(b[2]);
      let checked = false;
      const box = text.match(/^\[([ xX])\]\s*(.*)$/);
      if (box) { checked = box[1] !== ' '; text = box[2].trim(); }
      const indented = b[1].replace(/\t/g, '  ').length >= 2;
      const asSection = !indented && sectionOf(norm(text.replace(/:$/, '')));
      if (asSection) { setSection(asSection, 0); continue; }
      const prev = out.length > sectionStart ? out[out.length - 1] : undefined;
      if (indented && prev) { if (text) prev.sub.push(text); continue; }
      out.push({ section, group, text, raw: b[2].trim(), sub: [], checked });
      continue;
    }
    const h = rawLine.match(/^\s*(#{1,6})\s+(.*)$/);
    const name = clean((h ? h[2] : rawLine).replace(/:\s*$/, '').replace(/^\s*(\*\*|__)|(\*\*|__)\s*$/g, '')).replace(/:\s*$/, '');
    const n = norm(name);
    const sec = sectionOf(n);
    if (h) {
      const level = h[1].length;
      if (sec) setSection(sec, level);
      else if (level <= sectionLevel) setSection('other', level);
      else group = name;
      continue;
    }
    const short = rawLine.trim().length <= 60;
    if (short && sec) { setSection(sec, 0); continue; }
    const labelled = short && (/:\s*$/.test(rawLine) || /^\s*(\*\*|__).+(\*\*|__):?\s*$/.test(rawLine));
    if (labelled || (rawLine.trim().length <= 40 && !/[.!?]$/.test(name) && isGroup(name))) { group = name; continue; }
    // A plain sentence: work in its own right inside a Backlog or Tasks section (pasted reports often have no bullets).
    if (section !== 'other') out.push({ section, group, text: clean(rawLine.trim()), raw: rawLine.trim(), sub: [], checked: false });
  }
  return out;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MON = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const PREP = '(?:by|due|before|on|deadline:?)';
const DAY_MONTH = new RegExp(`[\\s,(-]*\\b${PREP}\\s+(?:[a-z]+day,?\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON}(?:,?\\s+(\\d{4}))?\\b`, 'i');
const MONTH_DAY = new RegExp(`[\\s,(-]*\\b${PREP}\\s+(?:[a-z]+day,?\\s+)?${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, 'i');
const ISO = new RegExp(`[\\s,(-]*\\b${PREP}\\s+(\\d{4})-(\\d{2})-(\\d{2})\\b`, 'i');

function makeDate(y: number | null, m: number, d: number, today: string): string | null {
  const year = y ?? Number(today.slice(0, 4));
  const date = new Date(Date.UTC(year, m, d));
  if (date.getUTCMonth() !== m || date.getUTCDate() !== d) return null;
  let iso = date.toISOString().slice(0, 10);
  // "by 5 January" written in December means next January.
  if (!y && iso < today) iso = new Date(Date.UTC(year + 1, m, d)).toISOString().slice(0, 10);
  return iso;
}

/** Finds "by 20 December", "due Dec 20, 2026", "before 2026-12-20": returns the date and the text without it. */
export function findDue(text: string, today = todayISO()): { due: string | null; rest: string } {
  let m = text.match(ISO);
  if (m) return { due: makeDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]), today), rest: text.replace(m[0], '') };
  m = text.match(DAY_MONTH);
  if (m) return { due: makeDate(m[3] ? Number(m[3]) : null, MONTHS.indexOf(m[2].toLowerCase().slice(0, 3)), Number(m[1]), today), rest: text.replace(m[0], '') };
  m = text.match(MONTH_DAY);
  if (m) return { due: makeDate(m[3] ? Number(m[3]) : null, MONTHS.indexOf(m[1].toLowerCase().slice(0, 3)), Number(m[2]), today), rest: text.replace(m[0], '') };
  return { due: null, rest: text };
}

type Named = { id: number; name: string };

/** The client a heading or note names, by client name or one of its projects. "BeamX" and "internal" mean none. */
function findClient(name: string | null, clients: Named[], projects: { client_id: number; name: string }[]): number | null {
  if (!name) return null;
  const k = key(name);
  if (!k || /\b(beamx|internal|admin|general)\b/.test(k)) return null;
  const hit = (n: string) => {
    const c = key(n);
    return c === k || (c.length >= 4 && ` ${k} `.includes(` ${c} `)) || (k.length >= 4 && ` ${c} `.includes(` ${k} `));
  };
  return clients.find((c) => hit(c.name))?.id ?? projects.find((p) => hit(p.name))?.client_id ?? null;
}

/** A client named inside a line ("Fix the Acme Bakery login form"), by client or project name, for lines with no heading. */
function mentioned(text: string, clients: Named[], projects: { client_id: number; name: string }[]): number | null {
  const k = ` ${key(text)} `;
  const inLine = (n: string) => { const c = key(n); return c.length >= 4 && k.includes(` ${c} `); };
  return clients.find((c) => inLine(c.name))?.id ?? projects.find((p) => inLine(p.name))?.client_id ?? null;
}

/** Same work: equal titles, or one contains the other and the shorter is at least three words. */
export function sameWork(a: string, b: string): boolean {
  const x = key(a), y = key(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.split(' ').length >= 3 && ` ${long} `.includes(` ${short} `);
}

type OpenTask = { id: number; title: string; client_id: number | null; assignee_ids: number[] };
type Decided = { kind: string; title: string; reason: string | null; task_id: number | null };

/** The pure part: report lines in, suggestions out. */
export function rulesFor(
  report: Pick<WeeklyReport, 'user_id' | 'body'>,
  data: { tasks: OpenTask[]; clients: Named[]; projects: { client_id: number; name: string }[]; decided: Decided[] },
  today = todayISO(),
): NewSuggestion[] {
  const items: NewSuggestion[] = [];
  const usedTasks = new Set(data.decided.filter((d) => d.kind === 'complete_task' && d.task_id).map((d) => d.task_id!));
  const seen: string[] = data.decided.filter((d) => d.kind === 'create_task').flatMap((d) => [d.title, d.reason ?? '']).filter(Boolean);
  // Prefer the author's own tasks (or nobody's) when a finished line could match more than one.
  const mineFirst = [...data.tasks].sort((a, b) => Number(b.assignee_ids.includes(report.user_id) || !b.assignee_ids.length) - Number(a.assignee_ids.includes(report.user_id) || !a.assignee_ids.length));

  // A line that is just a name ("Acme Bakery", "Acme Bakery website", "BeamX Hub"), not a task that mentions one.
  const names = [...data.clients.map((c) => key(c.name)), ...data.projects.map((p) => key(p.name))].filter((c) => c.length >= 3);
  const isGroup = (name: string) => {
    const k = key(name);
    const words = k.split(' ').length;
    if (words > 4) return false;
    if (/^(beamx|internal)\b/.test(k)) return words <= 3;
    return names.some((c) => (k === c || k.startsWith(`${c} `)) && words - c.split(' ').length <= 1);
  };
  for (const line of readReport(report.body, isGroup)) {
    if (items.length >= 40) break;
    if (PLACEHOLDER.has(norm(line.text))) continue;
    const reason = line.text.slice(0, 500);

    // A trailing note like "(Acme Bakery, in progress, due 5 Dec)", as Hub's own draft writes them.
    let text = line.text;
    let noteClient: number | null = null;
    let due: string | null = null;
    const note = text.match(/\s*\(([^()]*)\)\s*\.?$/);
    if (note) {
      const parts = note[1].split(',').map((p) => p.trim());
      noteClient = parts.map((p) => findClient(p, data.clients, data.projects)).find((c) => c) ?? null;
      const noteDue = findDue(` ${note[1]}`, today).due;
      if (noteClient || noteDue || parts.some((p) => /^(in progress|to ?do|blocked|waiting)$/i.test(p))) {
        text = text.slice(0, note.index);
        due = noteDue;
      }
    }

    if (line.checked || line.section === 'done') {
      const t = mineFirst.find((x) => !usedTasks.has(x.id) && sameWork(text, x.title));
      if (!t) continue;
      usedTasks.add(t.id);
      items.push({ kind: 'complete_task', title: t.title, detail: null, reason, client_id: t.client_id, task_id: t.id, assignee_id: null, due_on: null, priority: 'normal' });
      continue;
    }
    if (line.section !== 'backlog') continue;

    const found = findDue(text, today);
    if (found.due) { due = found.due; text = found.rest; }
    let title = text.replace(/[\s.;:,-]+$/, '').trim();
    title = title.charAt(0).toUpperCase() + title.slice(1);
    if (title.length < 3) continue;
    if (title.length > 160) title = `${title.slice(0, 157).trimEnd()}…`;
    if (data.tasks.some((x) => sameWork(title, x.title))) continue; // already on the board
    if (seen.some((s) => sameWork(title, s) || sameWork(reason, s))) continue; // already suggested, applied or dismissed
    seen.push(title);

    const priority: Priority = /\b(urgent|asap|critical)\b/i.test(line.text) ? 'urgent' : /\b(high priority|important)\b/i.test(line.text) ? 'high' : 'normal';
    items.push({
      kind: 'create_task', title, detail: line.sub.length ? line.sub.map((s) => `- ${s}`).join('\n').slice(0, 4000) : null, reason,
      client_id: noteClient ?? (line.group ? findClient(line.group, data.clients, data.projects) : mentioned(title, data.clients, data.projects)), task_id: null,
      assignee_id: report.user_id, due_on: due, priority,
    });
  }
  return items;
}

/** Reads the report against Hub's open tasks, clients and projects, and what was already decided from it. */
export async function suggestByRules(report: WeeklyReport): Promise<NewSuggestion[]> {
  const sql = db();
  const [tasks, clients, projects, decided] = await Promise.all([
    sql<OpenTask[]>`select id, title, client_id,
      coalesce((select array_agg(user_id) from task_assignees ta where ta.task_id = tasks.id), '{}') as assignee_ids
      from tasks where status <> 'done' order by id`,
    sql<Named[]>`select id, name from clients where status <> 'archived' order by lower(name)`,
    sql<{ client_id: number; name: string }[]>`select client_id, name from projects where status = 'active'`,
    sql<Decided[]>`select kind, title, reason, task_id from report_suggestions where report_id = ${report.id} and status <> 'pending'`,
  ]);
  return rulesFor(report, { tasks, clients, projects, decided });
}
