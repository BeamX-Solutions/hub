import 'server-only';
import { Resend } from 'resend';
import { appName, orgName, siteUrl } from './config';
import { renderEmail } from './email-template';

export type Mail = {
  to: string | string[]; subject: string; heading: string; lines: string[]; action?: { label: string; path: string };
  /** A personal reply address (lib/replies.ts). The email then says it can be answered by replying. */
  replyTo?: string;
  /**
   * The person at BeamX the email is from (a reply, an invoice they sent). It then comes from their own address when
   * that is on Hub's sending domain (otherwise "Name via Hub"), replies without a Hub reply address go to them, and
   * they get a copy (bcc) so it is in their own mailbox.
   */
  sender?: Sender;
  /** Set false on all but one email of a group, so the sender gets one copy. */
  copySender?: boolean;
  /** Files to attach, e.g. an invoice PDF. */
  attachments?: { filename: string; content: Buffer }[];
};

export type Sender = { name: string; email: string };

/** Put at the top of emails that can be answered by replying. Everything from this line down is cut from a reply. */
export const REPLY_MARKER = '##- Please type your reply above this line -##';

function render(m: Mail) {
  return renderEmail({
    heading: m.heading, lines: m.lines, siteUrl, appName, orgName,
    action: m.action ? { label: m.action.label, url: `${siteUrl}${m.action.path}` } : undefined,
    replyMarker: m.replyTo ? REPLY_MARKER : undefined,
    replyNote: m.replyTo ? 'You can reply to this email, or open Hub.' : undefined,
  });
}

const recipients = (m: Mail) => (Array.isArray(m.to) ? m.to : [m.to]).filter(Boolean);

const hubFrom = () => process.env.EMAIL_FROM || `${appName} <onboarding@resend.dev>`;
const addressOf = (from: string) => (from.match(/<([^>]+)>/)?.[1] ?? from).trim().toLowerCase();
const displayName = (s: string) => `"${s.replace(/["<>\\\r\n]/g, '').trim()}"`;

/** Who an email is from: Hub's address, or a staff member's own when it is on the same (verified) domain. */
export function fromFor(sender?: Sender): string {
  const hub = hubFrom();
  if (!sender) return hub;
  const hubAddress = addressOf(hub);
  const domain = hubAddress.split('@')[1];
  const own = sender.email.trim().toLowerCase();
  if (domain && own.endsWith(`@${domain}`)) return `${displayName(`${sender.name} at ${orgName}`)} <${own}>`;
  return `${displayName(`${sender.name} via ${orgName} ${appName}`)} <${hubAddress}>`;
}

function payload(m: Mail) {
  const replyTo = m.replyTo ?? m.sender?.email;
  const bcc = m.sender && m.copySender !== false && !recipients(m).includes(m.sender.email) ? [m.sender.email] : [];
  return {
    from: fromFor(m.sender),
    to: recipients(m), subject: m.subject, ...render(m),
    ...(replyTo && { replyTo }),
    ...(bcc.length && { bcc }),
    ...(m.attachments?.length && { attachments: m.attachments }),
    // Tells out-of-office responders not to answer Hub's notifications.
    headers: { 'Auto-Submitted': 'auto-generated' },
  };
}

function logSkipped(m: Mail) {
  const link = m.action ? `${siteUrl}${m.action.path}` : null;
  const p = payload(m);
  const who = m.sender ? ` from=${p.from}${p.bcc ? ` bcc=${p.bcc.join(',')}` : ''}` : '';
  const files = m.attachments?.length ? ` attachments=${m.attachments.map((a) => a.filename).join(',')}` : '';
  console.info(`[email skipped: no RESEND_API_KEY] to=${recipients(m).join(',')} subject="${m.subject}"${link ? ` link=${link}` : ''}${m.replyTo ? ` reply-to=${m.replyTo}` : ''}${who}${files}`);
}

/** Sends a simple branded email. Never throws: email problems must not break the action that triggered them. */
export async function sendMail(m: Mail) {
  await sendMails([m]);
}

/** Sends several emails in one call to Resend (up to 100), e.g. one per person with their own reply address. Never throws. */
export async function sendMails(mails: Mail[]) {
  const list = mails.filter((m) => recipients(m).length > 0);
  if (list.length === 0) return;
  const key = process.env.RESEND_API_KEY;
  if (!key) { list.forEach(logSkipped); return; }
  try {
    const resend = new Resend(key);
    for (let i = 0; i < list.length; i += 100) {
      const chunk = list.slice(i, i + 100).map(payload);
      const { error } = chunk.length === 1 ? await resend.emails.send(chunk[0]) : await resend.batch.send(chunk);
      if (error) await failed(error, chunk);
    }
  } catch (e) {
    await failed(e, list.map(payload));
  }
}

/** Shows a failed send under Admin → Errors (without emailing about it), so it isn't lost in the server log. */
async function failed(e: unknown, chunk: { subject: string }[]) {
  console.error('email failed', e);
  const err = e as { name?: string; message?: string };
  try {
    const { recordError } = await import('./errors');
    await recordError({
      source: 'server', name: err?.name ?? 'EmailError', quiet: true, route: 'email',
      message: `Email not sent (${chunk.length === 1 ? `"${chunk[0].subject}"` : `${chunk.length} emails`}): ${err?.message ?? String(e)}`,
    });
  } catch (inner) {
    console.error('could not record email failure', inner);
  }
}

/** Short excerpt of a message body for notification emails. */
export const excerpt = (s: string, n = 400) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);
