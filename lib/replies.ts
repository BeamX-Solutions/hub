import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { logActivity } from './activity';
import { allowedFile, MAX_FILES, saveAttachments } from './attachments';
import { db } from './db';
import { REPLY_MARKER, excerpt, sendMail, sendMails, type Mail } from './email';
import { recordErrorSafely } from './errors';
import { clientRecipients, staffEmails } from './notify';
import { addComment, getRequestForClient, setRequestStatus, type Request } from './requests';
import { sessionConfigured } from './session';
import { getUser, getUserByEmail, type User } from './users';

// Clients answer request emails by replying to them.
//
// Sending: each person at the client gets their own copy of a request email, with a Reply-To address that names the
// request and the person, signed so it can't be guessed or altered: reply+<request>-<user>-<signature>@<domain>.
// Receiving: Resend receives mail for INBOUND_EMAIL_DOMAIN and calls /api/inbound-email (signed with
// RESEND_WEBHOOK_SECRET). Hub then fetches the message from Resend, checks that the reply address is genuine, that the
// sender's address is that person's, that they still have access, and that it isn't an auto-reply, cuts off the
// quoted email below the reply, and adds the rest to the conversation as if they had typed it in the portal.
//
// Switched on by setting INBOUND_EMAIL_DOMAIN and RESEND_WEBHOOK_SECRET. Without them, emails go out as before.
// Only clients can reply by email: staff replies stay in Hub, so nothing reaches a client by accident.

export const inboundDomain = () => (process.env.INBOUND_EMAIL_DOMAIN ?? '').trim().toLowerCase().replace(/^@/, '');
export const emailRepliesOn = () => !!inboundDomain() && !!process.env.RESEND_WEBHOOK_SECRET && sessionConfigured();

const signature = (requestId: number, userId: number) =>
  createHmac('sha256', `hub-reply\n${process.env.SESSION_SECRET ?? ''}`).update(`${requestId}.${userId}`).digest('hex').slice(0, 24);

/** The personal reply address for one person on one request. */
export const replyAddress = (requestId: number, userId: number) => `reply+${requestId}-${userId}-${signature(requestId, userId)}@${inboundDomain()}`;

/** The request and person named by a genuine reply address, or null. Matches any case (some mail systems change it). */
export function parseReplyAddress(address: string): { requestId: number; userId: number } | null {
  const m = address.trim().toLowerCase().match(/^reply\+(\d{1,9})-(\d{1,9})-([0-9a-f]{24})@(.+)$/);
  if (!m || m[4] !== inboundDomain()) return null;
  const requestId = Number(m[1]), userId = Number(m[2]);
  const expected = Buffer.from(signature(requestId, userId)), given = Buffer.from(m[3]);
  return expected.length === given.length && timingSafeEqual(expected, given) ? { requestId, userId } : null;
}

/** Emails everyone at a client about one of their requests. With email replies on, each person can answer by replying. */
/**
 * Emails everyone at the client who can sign in to the portal. With a sender, it comes from them and they get one copy
 * unless `copy` is false (bare status changes). Returns how many people it went to (0 = nobody to email).
 */
export async function mailClientAboutRequest(clientId: number, requestId: number, mail: Omit<Mail, 'to' | 'replyTo' | 'copySender'>, copy = true): Promise<number> {
  const people = await clientRecipients(clientId);
  if (!people.length) return 0;
  if (!emailRepliesOn()) await sendMail({ ...mail, to: people.map((p) => p.email), copySender: copy });
  else await sendMails(people.map((p, i) => ({ ...mail, to: p.email, replyTo: replyAddress(requestId, p.id), copySender: copy && i === 0 })));
  return people.length;
}

// ---- A client's reply, typed in the portal or sent by email ----

export type ReplyAuthor = { id: number; name: string; clientId: number; clientName: string | null };

/**
 * Adds a client's reply to their request: the message and its files, then hands the request back to the team if it
 * was waiting on the client, or reopens it if it was closed, and tells the team. Callers have already checked that the
 * request belongs to the author's client. Returns how many files could not be stored.
 */
export async function recordClientReply(req: Request, me: ReplyAuthor, body: string, files: File[], viaEmail = false): Promise<{ commentId: number; failedFiles: number }> {
  const commentId = await addComment({ requestId: req.id, authorId: me.id, body, internal: false, viaEmail });
  const failedFiles = files.length ? await saveAttachments(files, { requestId: req.id, commentId, userId: me.id, internal: false }) : 0;

  // If we were waiting on the client, their reply hands it back to the team.
  // A reply on a closed request reopens it, so it is not missed.
  const reopen = req.status === 'awaiting_client' || req.status === 'done' || req.status === 'declined';
  if (reopen) {
    await setRequestStatus(req.id, 'in_progress');
    await logActivity({
      clientId: me.clientId, actorId: me.id, kind: 'request_status', requestId: req.id, clientVisible: true,
      summary: `${req.title}: ${req.status === 'awaiting_client' ? 'client replied' : 'reopened by client'}`,
    });
  }
  await sendMail({
    to: await staffEmails(),
    subject: `[BeamX Hub] ${me.clientName} replied: ${req.title}`,
    heading: `${me.name} replied${viaEmail ? ' by email' : ''}`,
    lines: [excerpt(body), reopen && req.status !== 'awaiting_client' ? 'This reopened a closed request.' : ''].filter(Boolean),
    action: { label: 'Open in Hub', path: `/team/requests/${req.id}` },
  });
  return { commentId, failedFiles };
}

// ---- Reading the reply out of an email ----

const decodeEntities = (s: string) => s
  .replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/gi, '&');

/** Rough plain text from an HTML email, for when there's no text part. */
export function htmlToText(html: string): string {
  return decodeEntities(html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h\d|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ''));
}

/**
 * The new part of a reply: everything above Hub's marker line, the "On … wrote:" line, an Outlook-style header
 * block or a forwarded-message line, without quoted (">") lines or a signature.
 */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    const next = (lines[i + 1] ?? '').trim();
    const cut =
      l.includes(REPLY_MARKER.slice(0, 20)) ||
      (/^On\b/i.test(l) && (/wrote:$/i.test(l) || (/wrote:$/i.test(next) && l.length < 200))) ||
      /^-{2,}\s*(Original Message|Forwarded message)\s*-{2,}$/i.test(l) ||
      /^_{20,}$/.test(l) ||
      (/^From:\s/i.test(l) && lines.slice(i + 1, i + 5).some((x) => /^(Sent|Date|To|Subject):\s/i.test(x.trim()))) ||
      l === '--' || l === '-- ' || lines[i] === '-- ' ||
      /^Sent from my (iPhone|iPad|Android|phone|mobile)/i.test(l) || /^Get Outlook for /i.test(l);
    if (cut) { end = i; break; }
  }
  return lines.slice(0, end)
    .filter((l) => !/^\s*>/.test(l))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ---- The webhook from Resend ----

/** Checks a Resend (Svix / Standard Webhooks) signature: HMAC-SHA256 of "id.timestamp.body", sent within 5 minutes. */
export function verifyWebhook(body: string, headers: Headers): boolean {
  const secret = process.env.RESEND_WEBHOOK_SECRET ?? '';
  const get = (k: string) => headers.get(`svix-${k}`) ?? headers.get(`webhook-${k}`) ?? '';
  const id = get('id'), timestamp = get('timestamp'), sigs = get('signature');
  if (!secret || !id || !/^\d+$/.test(timestamp) || !sigs) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const expected = Buffer.from(createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64'));
  return sigs.split(' ').some((s) => {
    const given = Buffer.from(s.split(',')[1] ?? '');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

type ReceivedEvent = { email_id: string; from: string; to?: string[]; cc?: string[]; received_for?: string[]; subject?: string };
type ReceivedEmail = {
  from: string; subject: string; text: string | null; html: string | null; headers: Record<string, string> | null;
  attachments: { id: string; filename: string | null; size: number; content_type: string; content_disposition: string | null; content_id: string | null }[];
};
export type InboundResult = { status: 'added' | 'ignored' | 'rejected' | 'duplicate'; reason?: string; commentId?: number };

const apiBase = () => (process.env.RESEND_API_BASE || 'https://api.resend.com').replace(/\/$/, '');
async function resendGet<T>(path: string): Promise<T> {
  const key = process.env.RESEND_RECEIVING_KEY || process.env.RESEND_API_KEY;
  if (!key) throw new Error('No Resend API key to fetch the received email with (RESEND_API_KEY).');
  const res = await fetch(`${apiBase()}${path}`, { headers: { authorization: `Bearer ${key}` }, cache: 'no-store', signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Resend ${path.replace(/[\w-]{20,}/g, '…')} answered HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

const addressOf = (s: string) => (s.match(/<([^<>\s]+@[^<>\s]+)>/)?.[1] ?? s).trim().toLowerCase();

/** Out-of-office and other automatic replies. Adding them would put noise in the thread. */
function isAutoReply(e: ReceivedEmail): boolean {
  const h = Object.fromEntries(Object.entries(e.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v).toLowerCase()]));
  if (h['auto-submitted'] && h['auto-submitted'] !== 'no') return true;
  if (h['x-autoreply'] || h['x-autorespond'] || h['x-auto-response-suppress']?.includes('all')) return true;
  if (/^(bulk|junk|list|auto_reply)$/.test(h['precedence'] ?? '')) return true;
  return /^\s*(auto(matic)?[ -]?reply|out of (the )?office|autoreply|away from)/i.test(e.subject ?? '');
}

const MAX_EMAIL_FILE_BYTES = 10 * 1024 * 1024;

/**
 * Handles one email Resend received. Never adds the same email twice (Resend retries until it gets a 2xx); throws
 * only for problems worth retrying (fetching from Resend failed), after marking the email as failed.
 */
export async function handleInboundEmail(ev: ReceivedEvent): Promise<InboundResult> {
  const sql = db();
  const addresses = [...(ev.to ?? []), ...(ev.cc ?? []), ...(ev.received_for ?? [])].map(addressOf);
  const target = addresses.map(parseReplyAddress).find((x) => x != null) ?? null;
  const from = addressOf(ev.from ?? '');

  // Claim the email. A retry of one that failed earlier is tried again; anything else is a duplicate.
  const [claimed] = await sql`
    insert into inbound_emails (provider_id, from_address, subject, request_id, user_id)
    values (${ev.email_id}, ${from.slice(0, 300)}, ${(ev.subject ?? '').slice(0, 300)}, ${target?.requestId ?? null}, ${target?.userId ?? null})
    on conflict (provider_id) do update set status = 'processing', received_at = now()
      where inbound_emails.status = 'failed'
    returning id`;
  if (!claimed) return { status: 'duplicate' };
  const finish = async (r: InboundResult | { status: 'failed'; reason: string }) => {
    await sql`update inbound_emails set status = ${r.status}, reason = ${r.reason ?? null}, comment_id = ${'commentId' in r ? r.commentId ?? null : null} where id = ${claimed.id}`;
    return r as InboundResult;
  };

  if (!target) {
    const toUs = addresses.some((a) => a.endsWith(`@${inboundDomain()}`));
    return finish({ status: 'ignored', reason: toUs ? 'The reply address was not genuine (changed or from another Hub).' : 'Not sent to a Hub reply address.' });
  }
  const canReply = (u: User | null): u is User => !!u && u.kind === 'client' && u.active && u.has_password && u.client_id != null;
  const addressee = await getUser(target.userId);
  const [client] = canReply(addressee) ? await sql`select name, status from clients where id = ${addressee.client_id}` : [];
  if (!canReply(addressee) || !client || client.status === 'archived') {
    return finish({ status: 'rejected', reason: 'That person no longer has access to Hub.' });
  }
  const req = await getRequestForClient(target.requestId, addressee.client_id!);
  if (!req) return finish({ status: 'rejected', reason: 'The request no longer exists.' });
  // The sender must be the person the reply address was made for, or a colleague at the same client who was
  // copied in. Both the secret address and a known sender are needed, so a forged From alone gets nowhere.
  let user: User = addressee;
  if (from !== addressee.email.toLowerCase()) {
    const colleague = await getUserByEmail(from);
    if (!canReply(colleague) || colleague.client_id !== addressee.client_id) {
      await recordErrorSafely({
        source: 'server', name: 'EmailReply', route: '/api/inbound-email',
        message: `An email reply to request #${req.id} was not added: it came from ${from}, which is not a Hub user at ${client.name}. Ask them to reply from the address they sign in with, or to use Hub.`,
      });
      return finish({ status: 'rejected', reason: `Sent from ${from}, which is not a Hub user at ${client.name}.` });
    }
    user = colleague;
  }

  let email: ReceivedEmail;
  try {
    email = await resendGet<ReceivedEmail>(`/emails/receiving/${encodeURIComponent(ev.email_id)}`);
  } catch (e) {
    await finish({ status: 'failed', reason: (e as Error).message.slice(0, 300) });
    throw e;
  }
  if (isAutoReply(email)) return finish({ status: 'ignored', reason: 'An automatic reply (out of office or similar).' });

  // Files: real attachments only (not images inside a signature), in Hub's allowed types and limits.
  const files: File[] = [], skipped: string[] = [];
  let total = 0;
  for (const a of email.attachments ?? []) {
    const name = a.filename ?? 'file';
    if (a.content_disposition === 'inline' && a.content_id) continue;
    if (!allowedFile(name)) { skipped.push(`${name} (that kind of file can't be attached)`); continue; }
    if (files.length >= MAX_FILES || total + a.size > MAX_EMAIL_FILE_BYTES) { skipped.push(`${name} (too many or too large)`); continue; }
    try {
      const meta = await resendGet<{ download_url: string }>(`/emails/receiving/${encodeURIComponent(ev.email_id)}/attachments/${encodeURIComponent(a.id)}`);
      const res = await fetch(meta.download_url, { cache: 'no-store', signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      files.push(new File([bytes], name, { type: a.content_type }));
      total += bytes.length;
    } catch (e) {
      console.error('could not download emailed attachment', name, e);
      skipped.push(`${name} (could not be downloaded)`);
    }
  }

  let body = stripQuoted(email.text?.trim() ? email.text : htmlToText(email.html ?? ''));
  if (skipped.length) body = `${body}\n\n[Not attached: ${skipped.join(', ')}. Please add these in Hub.]`.trim();
  if (!body && files.length === 0) return finish({ status: 'ignored', reason: 'The reply was empty once the quoted email was removed.' });
  body = (body || '(Files attached)').slice(0, 20000);

  const { commentId, failedFiles } = await recordClientReply(req, { id: user.id, name: user.name, clientId: user.client_id!, clientName: client.name }, body, files, true);
  return finish({ status: 'added', commentId, reason: failedFiles ? `${failedFiles} file${failedFiles > 1 ? 's' : ''} could not be stored.` : undefined });
}

export type InboundEmail = {
  id: number; from_address: string | null; subject: string | null; request_id: number | null; status: string; reason: string | null;
  received_at: Date; user_name: string | null; request_title: string | null;
};

export async function recentInboundEmails(limit = 15): Promise<InboundEmail[]> {
  return db()<InboundEmail[]>`
    select e.id, e.from_address, e.subject, e.request_id, e.status, e.reason, e.received_at, u.name as user_name, r.title as request_title
    from inbound_emails e left join users u on u.id = e.user_id left join requests r on r.id = e.request_id
    order by e.received_at desc limit ${limit}`;
}
