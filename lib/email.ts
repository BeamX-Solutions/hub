import 'server-only';
import { Resend } from 'resend';
import { appName, orgName, siteUrl } from './config';
import { renderEmail } from './email-template';

export type Mail = {
  to: string | string[]; subject: string; heading: string; lines: string[]; action?: { label: string; path: string };
  /** A personal reply address (lib/replies.ts). The email then says it can be answered by replying. */
  replyTo?: string;
};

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

function payload(m: Mail) {
  return {
    from: process.env.EMAIL_FROM ?? `${appName} <onboarding@resend.dev>`,
    to: recipients(m), subject: m.subject, ...render(m),
    ...(m.replyTo && { replyTo: m.replyTo }),
    // Tells out-of-office responders not to answer Hub's notifications.
    headers: { 'Auto-Submitted': 'auto-generated' },
  };
}

function logSkipped(m: Mail) {
  const link = m.action ? `${siteUrl}${m.action.path}` : null;
  console.info(`[email skipped: no RESEND_API_KEY] to=${recipients(m).join(',')} subject="${m.subject}"${link ? ` link=${link}` : ''}${m.replyTo ? ` reply-to=${m.replyTo}` : ''}`);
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
      if (error) console.error('email failed', error);
    }
  } catch (e) {
    console.error('email failed', e);
  }
}

/** Short excerpt of a message body for notification emails. */
export const excerpt = (s: string, n = 400) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);
