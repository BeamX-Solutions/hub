import 'server-only';
import { db } from './db';
import { readSpreadsheet, type Sheet } from './sheet';
import { parseTotpKey } from './totp';
import { CATEGORIES, categoryLabel, createCredential, type Category } from './vault';

// Bulk-adds logins to the vault from a spreadsheet (Vault → Import). Columns are recognised by their
// headings, in any order and on any sheet; columns Hub doesn't know are kept in the login's notes.
// The preview never carries a password, 2FA key or note back to the page: only whether one is there.

type Field = 'label' | 'client' | 'project' | 'category' | 'url' | 'username' | 'password' | 'totp' | 'notes';

// Headings, lower-cased with spaces and punctuation removed. First match wins, so specific ones come first.
const HEADINGS: [Field, RegExp][] = [
  ['totp', /^(2fa|twofa|totp|otp|mfa|authenticator)(key|secret|code|setupkey)?$/],
  ['password', /^(password|pass|passwd|pwd|passcode|pin|secret)$/],
  ['username', /^(username|user|userid|login|loginemail|loginid|email|emailaddress|emailusername|usernameemail|account)$/],
  ['url', /^(url|link|loginurl|loginlink|website|site|siteurl|address|webaddress|domain|portal)$/],
  ['client', /^(client|clientname|company|customer|business|owner|for|brand)$/],
  ['project', /^(project|projectname|app)$/],
  ['category', /^(category|type|kind|group)$/],
  ['notes', /^(notes?|comments?|remarks?|details|info|extra|other)$/],
  ['label', /^(label|name|service|platform|tool|title|what|description|accountname|servicename|platformname|system)$/],
];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const fieldFor = (heading: string): Field | null => {
  const h = norm(heading);
  return h ? (HEADINGS.find(([, re]) => re.test(h))?.[0] ?? null) : null;
};

// Category from the sheet's own word, else guessed from the label and address.
const CATEGORY_WORDS: [Category, RegExp][] = [
  ['hosting', /cpanel|hosting|host|vercel|netlify|render|heroku|digitalocean|aws|azure|gcp|cloud|server|vps|truehost|whogohost|hostinger|railway|github|gitlab|expo/],
  ['domain', /domain|namecheap|name\.com|godaddy|dns|registrar|cloudflare|nira|qservers/],
  ['cms', /wordpress|wp-admin|wp admin|cms|webflow|wix|shopify|squarespace|strapi|sanity|admin panel|dashboard/],
  ['email', /e-?mail|gmail|zoho mail|outlook|webmail|mailbox|resend|sendgrid|mailchimp|google workspace/],
  ['database', /database|supabase|postgres|mysql|mongo|firebase|neon|planetscale|redis/],
  ['analytics', /analytics|search console|tag manager|hotjar|clarity|mixpanel|posthog/],
  ['social', /facebook|instagram|twitter|\bx\.com|linkedin|tiktok|youtube|meta business|pinterest|threads|social/],
  ['payment', /paystack|flutterwave|stripe|paypal|bank|payment|monnify|opay|moniepoint/],
];
function categoryFrom(given: string, label: string, url: string): Category {
  const g = norm(given);
  const exact = CATEGORIES.find((c) => c === g) ?? (g === 'websiteadmin' || g === 'admin' ? 'cms' : g === 'payments' ? 'payment' : undefined);
  if (exact) return exact;
  const text = `${given} ${label} ${url}`.toLowerCase();
  return CATEGORY_WORDS.find(([, re]) => re.test(text))?.[0] ?? 'other';
}

const hostOf = (u: string) => {
  try { return new URL(/^[a-z]+:\/\//i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; }
};
const OURS = /^(beamx|beamxsolutions|beamx solutions|internal|ours|us|self|agency|company)$/i;

export type ImportRow = {
  sheet: string;
  line: number;              // row number as Excel shows it
  label: string;
  clientId: number | null;
  clientName: string | null; // matched client, or null for BeamX's own
  clientGiven: string | null; // what the sheet said, when it matched nothing
  projectId: number | null;
  projectName: string | null;
  category: Category;
  categoryName: string;
  url: string | null;
  username: string | null;
  hasPassword: boolean;
  hasTotp: boolean;
  hasNotes: boolean;
  status: 'new' | 'duplicate' | 'skip';
  reason?: string;
};
type Secrets = { password: string | null; totp: string | null; notes: string | null };

export type ImportPlan = { rows: ImportRow[]; secrets: Secrets[]; columns: string[]; unknownColumns: string[] };

export async function planImport(bytes: Buffer, fileName: string): Promise<ImportPlan> {
  const sheets = readSpreadsheet(bytes, fileName);
  const sql = db();
  const [clients, projects, existing] = await Promise.all([
    sql<{ id: number; name: string }[]>`select id, name from clients`,
    sql<{ id: number; client_id: number | null; name: string; url: string | null }[]>`select id, client_id, name, url from projects`,
    sql<{ label: string; client_id: number | null; username: string | null }[]>`select label, client_id, username from credentials`,
  ]);
  const seen = new Set(existing.map((c) => key(c.label, c.client_id, c.username)));
  const plan: ImportPlan = { rows: [], secrets: [], columns: [], unknownColumns: [] };

  for (const sheet of sheets) {
    const head = findHeader(sheet);
    if (!head) continue;
    const { index, fields } = head;
    for (const [i, h] of sheet.rows[index].entries()) {
      if (!h) continue;
      if (fields[i]) plan.columns.push(`${h} → ${fieldName[fields[i]!]}`);
      else plan.unknownColumns.push(h);
    }
    // A sheet named after a client stands in for a missing Client column.
    const sheetClient = matchClient(sheet.name, clients);

    for (let r = index + 1; r < sheet.rows.length; r++) {
      const cells = sheet.rows[r];
      if (!cells.some(Boolean)) continue;
      const get = (f: Field) => cells.filter((_, i) => fields[i] === f).find(Boolean) ?? '';
      const extras = cells.map((v, i) => (!fields[i] && v && sheet.rows[index][i] ? `${sheet.rows[index][i]}: ${v}` : '')).filter(Boolean);

      const rawUrl = get('url');
      const url = rawUrl ? (/^[a-z]+:\/\//i.test(rawUrl) ? rawUrl : hostOf(rawUrl) ? `https://${rawUrl}` : null) : null;
      const host = url ? hostOf(url) : '';

      // Client: the Client column, else the sheet's name, else a project whose address matches this login's.
      const given = get('client');
      let client = given ? matchClient(given, clients) : sheetClient;
      let project = null as (typeof projects)[number] | null;
      if (!given && !client && host) {
        project = projects.find((p) => p.url && (hostOf(p.url) === host || host.endsWith(`.${hostOf(p.url)}`))) ?? null;
        client = project ? clients.find((c) => c.id === project!.client_id) ?? null : null;
      }
      const clientGiven = given && !client && !OURS.test(given.trim()) ? given : null;
      if (client && !project) {
        const pn = norm(get('project'));
        const mine = projects.filter((p) => p.client_id === client!.id);
        project = (pn && mine.find((p) => norm(p.name) === pn)) || (host && mine.find((p) => p.url && hostOf(p.url) === host)) || null;
      }

      const username = get('username').slice(0, 200) || null;
      const label = (get('label') || [host, username].filter(Boolean).join(' · ') || '').slice(0, 120);
      const password = get('password').slice(0, 500) || null;
      const totpRaw = get('totp');
      const totp = totpRaw ? parseTotpKey(totpRaw) : null;
      const noteParts = [get('notes'), ...extras];
      if (totpRaw && !totp) noteParts.push(`2FA (not a setup key): ${totpRaw}`);
      if (clientGiven) noteParts.push(`Client in the sheet: ${clientGiven}`);
      const notes = noteParts.filter(Boolean).join('\n').slice(0, 5000) || null;

      const row: ImportRow = {
        sheet: sheet.name, line: r + 1, label, clientId: client?.id ?? null, clientName: client?.name ?? null, clientGiven,
        projectId: project?.id ?? null, projectName: project?.name ?? null,
        category: categoryFrom(get('category'), label, url ?? ''), categoryName: '', url, username,
        hasPassword: !!password, hasTotp: !!totp, hasNotes: !!notes, status: 'new',
      };
      row.categoryName = categoryLabel[row.category];
      if (!label) Object.assign(row, { status: 'skip', reason: 'No name, address or username' });
      else if (!password && !totp && !username) Object.assign(row, { status: 'skip', reason: 'Nothing to log in with' });
      else {
        const k = key(label, row.clientId, username);
        if (seen.has(k)) Object.assign(row, { status: 'duplicate', reason: 'Already in the vault' });
        seen.add(k);
      }
      plan.rows.push(row);
      plan.secrets.push({ password, totp, notes });
    }
  }
  plan.columns = [...new Set(plan.columns)];
  plan.unknownColumns = [...new Set(plan.unknownColumns)];
  return plan;
}

/** Saves the plan's new rows. Each goes through createCredential, so secrets are encrypted and the add is logged. */
export async function applyImport(plan: ImportPlan, userId: number): Promise<number> {
  let added = 0;
  for (const [i, r] of plan.rows.entries()) {
    if (r.status !== 'new') continue;
    const s = plan.secrets[i];
    await createCredential(
      { clientId: r.clientId, projectId: r.projectId, label: r.label, category: r.category, url: r.url, username: r.username },
      { password: s.password, totpSecret: s.totp, notes: s.notes },
      userId,
    );
    added++;
  }
  return added;
}

const fieldName: Record<Field, string> = {
  label: 'Name', client: 'Client', project: 'Project', category: 'Category', url: 'Address',
  username: 'Username', password: 'Password', totp: '2FA key', notes: 'Notes',
};
const key = (label: string, clientId: number | null, username: string | null) =>
  `${norm(label)}|${clientId ?? 0}|${(username ?? '').toLowerCase()}`;

/** The heading row: the first of the top 10 rows naming at least two known columns, one of them a password, username or name. */
function findHeader(sheet: Sheet) {
  for (let index = 0; index < Math.min(10, sheet.rows.length); index++) {
    const fields = sheet.rows[index].map(fieldFor);
    const known = new Set(fields.filter(Boolean));
    if (known.size >= 2 && (known.has('password') || known.has('username') || known.has('label'))) return { index, fields };
  }
  return null;
}

function matchClient(name: string, clients: { id: number; name: string }[]) {
  const n = norm(name);
  if (!n || OURS.test(name.trim())) return null;
  const exact = clients.find((c) => norm(c.name) === n);
  if (exact) return exact;
  // A partial name ("Velvet" for "Velvet Palm") counts only when it fits exactly one client: "NBA" fits two.
  const near = clients.filter((c) => n.length >= 3 && (norm(c.name).includes(n) || n.includes(norm(c.name))));
  return near.length === 1 ? near[0] : null;
}
