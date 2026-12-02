import 'server-only';
import { db } from './db';

// Business details printed on invoices, editable by admins at /team/settings.
// Defaults hold only public details and wording from BeamX's last Zoho invoice (INV-116). Contact and bank
// details are deliberately not in the code: an admin enters them once in Settings and they live in the database.

export const SETTING_DEFAULTS = {
  company_name: 'BeamX Solutions',
  company_address: 'Lagos\nNigeria',
  company_phone: '',
  company_email: '',
  company_website: 'www.beamxsolutions.com',
  bank_name: '',
  bank_account_number: '',
  bank_account_name: '',
  time_tracking: 'off',          // 'on' shows Time in the sidebar and on tasks and clients
  reply_within_hours: '24',      // a client message unanswered for longer than this is flagged (requests list, dashboard)
  invoice_prefix: 'INV-',
  invoice_next: '117',
  invoice_terms: 'Due on Receipt',
  invoice_notes:
    'Thank you for choosing BeamX Solutions!\nYour partnership powers smarter, data-driven growth. Every solution we deliver is built to move your metrics and scale your business with confidence.',
  invoice_conditions:
    'This invoice covers payment for the scope of work outlined in the above project. Any additional services outside this scope may be quoted and billed separately.',
} as const;

export type SettingKey = keyof typeof SETTING_DEFAULTS;
export type Settings = Record<SettingKey, string>;

/** Whether the optional time-tracking feature is switched on (Settings). */
export const timeTrackingOn = async () => (await getSettings()).time_tracking === 'on';

/** How long a client message may wait for a reply before Hub flags it. */
export const replyWithinHours = async () => Number((await getSettings()).reply_within_hours) || 24;

export async function getSettings(): Promise<Settings> {
  const rows = await db()<{ key: string; value: string }[]>`select key, value from settings`;
  const out: Settings = { ...SETTING_DEFAULTS };
  for (const r of rows) if (r.key in out) out[r.key as SettingKey] = r.value;
  return out;
}

export async function saveSettings(values: Partial<Settings>) {
  const sql = db();
  for (const [key, value] of Object.entries(values)) {
    if (!(key in SETTING_DEFAULTS) || value == null) continue;
    await sql`insert into settings (key, value) values (${key}, ${value})
              on conflict (key) do update set value = excluded.value`;
  }
}

/**
 * Takes the next invoice number (e.g. INV-117) and moves the counter on, in one statement so two people
 * creating invoices at once can't get the same number. Skips numbers already used.
 */
export async function claimInvoiceNumber(): Promise<string> {
  const sql = db();
  const prefix = (await getSettings()).invoice_prefix;
  for (let tries = 0; tries < 50; tries++) {
    const start = Number(SETTING_DEFAULTS.invoice_next);
    const [{ n }] = await sql`
      insert into settings (key, value) values ('invoice_next', ${String(start + 1)})
      on conflict (key) do update set value = ((settings.value)::int + 1)::text
      returning (value::int - 1) as n`;
    const number = `${prefix}${n}`;
    const [taken] = await sql`select 1 from invoices where number = ${number}`;
    if (!taken) return number;
  }
  throw new Error('Could not find a free invoice number. Check the next number in Settings.');
}
