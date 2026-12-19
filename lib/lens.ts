import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { db } from './db';

// BeamX Lens (the AI adviser app) sends a client here when a lead is won: POST /api/lens/clients, signed with
// LENS_SHARED_SECRET (the same value as HUB_LENS_SECRET in Lens). Hub creates the client, or links the one it
// already has, and answers with its id. No email, no invite, no user. See Lens spec 0023.

export const LENS_MAX_BODY_BYTES = 16 * 1024;
const MAX_AGE_SECONDS = 300;
const MAX_AHEAD_SECONDS = 60;

/** The shared secret, or null when Lens sending is not set up (the endpoint then answers 503). */
export function lensSecret(): string | null {
  const s = process.env.LENS_SHARED_SECRET ?? '';
  return s.length >= 32 ? s : null;
}

/**
 * Checks `X-Lens-Signature: v1=<hex HMAC-SHA256 of "<timestamp>.<raw body>">` and the timestamp window.
 * Never throws: anything malformed is simply false.
 */
export function verifyLensSignature(body: string, timestamp: string | null, signature: string | null, secret: string, nowSeconds: number): boolean {
  if (!timestamp || !signature || !/^\d{1,12}$/.test(timestamp)) return false;
  const ts = Number(timestamp);
  if (nowSeconds - ts > MAX_AGE_SECONDS || ts - nowSeconds > MAX_AHEAD_SECONDS) return false;
  if (!signature.startsWith('v1=')) return false;
  const hex = signature.slice(3);
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) return false;
  const expected = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest();
  const given = Buffer.from(hex, 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export const lensClientSchema = z.object({
  lensUserId: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(200),
  contactName: z.string().trim().max(200).nullable(),
  contactEmail: z.email().max(254),
  notes: z.string().max(4000),
  sentBy: z.email().max(254),
});
export type LensClient = z.infer<typeof lensClientSchema>;
export type LensImport = { clientId: number; outcome: 'created' | 'linked' };

/**
 * Finds the client Lens means, or creates it. Match order (lowest id within a step): same Lens id, then the same
 * contact email, then a client user with that email. A match changes nothing visible; it only fills lens_user_id
 * when it is empty. A new client gets one team-only activity entry.
 */
export async function importLensClient(c: LensClient): Promise<LensImport> {
  const sql = db();
  const email = c.contactEmail.trim().toLowerCase();
  const [match] = await sql<{ id: number }[]>`
    select id from (
      (select id, 1 as step from clients where lens_user_id = ${c.lensUserId} order by id limit 1)
      union all
      (select id, 2 as step from clients where lower(contact_email) = ${email} order by id limit 1)
      union all
      (select client_id as id, 3 as step from users
        where kind = 'client' and client_id is not null and lower(email) = ${email} order by client_id limit 1)
    ) m order by step limit 1`;
  if (match) {
    await sql`
      update clients set lens_user_id = ${c.lensUserId}
      where id = ${match.id} and lens_user_id is null
        and not exists (select 1 from clients where lens_user_id = ${c.lensUserId})`;
    return { clientId: match.id, outcome: 'linked' };
  }

  return sql.begin(async (tx) => {
    // A send racing this one may insert first: then nothing comes back and we link to its row instead.
    const [row] = await tx<{ id: number }[]>`
      insert into clients (name, contact_name, contact_email, notes, status, lens_user_id)
      values (${c.name}, ${c.contactName || null}, ${email}, ${c.notes}, 'active', ${c.lensUserId})
      on conflict (lens_user_id) where lens_user_id is not null do nothing
      returning id`;
    if (!row) {
      const [won] = await tx<{ id: number }[]>`select id from clients where lens_user_id = ${c.lensUserId}`;
      return { clientId: won.id, outcome: 'linked' as const };
    }
    await tx`insert into activity (client_id, actor_id, kind, summary, client_visible)
             values (${row.id}, null, 'lens_import', ${`Added from Lens by ${c.sentBy}`}, false)`;
    return { clientId: row.id, outcome: 'created' as const };
  });
}
