import 'server-only';
import { Resend } from 'resend';
import { appName, orgName, siteUrl } from './config';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export type Mail = {
  to: string | string[]; subject: string; heading: string; lines: string[]; action?: { label: string; path: string };
  /** A personal reply address (lib/replies.ts). The email then says it can be answered by replying. */
  replyTo?: string;
};

/** Put at the top of emails that can be answered by replying. Everything from this line down is cut from a reply. */
export const REPLY_MARKER = '##- Please type your reply above this line -##';

function render(m: Mail): { html: string; text: string } {
  const link = m.action ? `${siteUrl}${m.action.path}` : null;
  const replyNote = m.replyTo ? 'You can reply to this email, or open Hub.' : null;
  const html = `
  ${m.replyTo ? `<div style="font-family:Arial,sans-serif;font-size:12px;color:#8a94a6;padding:0 0 8px">${esc(REPLY_MARKER)}</div>` : ''}
  <div style="background:#f4f5f7;padding:32px 16px;font-family:Montserrat,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1d2433">
    <div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e3e6eb;border-top:4px solid #0f5ae0;border-radius:10px;padding:28px">
      <p style="font-size:12px;letter-spacing:2px;color:#02428e;font-weight:600;margin:0 0 14px;text-transform:uppercase">${esc(appName)} · ${esc(orgName)}</p>
      <h1 style="font-size:20px;margin:0 0 14px;color:#1d1d1b">${esc(m.heading)}</h1>
      ${m.lines.map((l) => `<p style="font-size:15px;line-height:1.55;margin:0 0 12px;white-space:pre-wrap">${esc(l)}</p>`).join('')}
      ${link ? `<p style="margin:22px 0 0"><a href="${link}" style="display:inline-block;background:#0f5ae0;color:#fff;padding:11px 18px;border-radius:7px;text-decoration:none;font-size:14px;font-weight:600">${esc(m.action!.label)}</a></p>` : ''}
      ${replyNote ? `<p style="font-size:13px;color:#6b7280;margin:18px 0 0">${esc(replyNote)}</p>` : ''}
    </div>
  </div>`;
  const text = [
    m.replyTo ? `${REPLY_MARKER}\n` : '',
    m.heading, '', ...m.lines.flatMap((l) => [l, '']),
    link ? `${m.action!.label}: ${link}` : '',
    replyNote ?? '',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n').trim();
  return { html, text };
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
