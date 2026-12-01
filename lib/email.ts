import 'server-only';
import { Resend } from 'resend';
import { appName, orgName, siteUrl } from './config';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

type Mail = { to: string | string[]; subject: string; heading: string; lines: string[]; action?: { label: string; path: string } };

/** Sends a simple branded email. Never throws: email problems must not break the action that triggered them. */
export async function sendMail(m: Mail) {
  const to = (Array.isArray(m.to) ? m.to : [m.to]).filter(Boolean);
  if (to.length === 0) return;
  const link = m.action ? `${siteUrl}${m.action.path}` : null;
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.info(`[email skipped: no RESEND_API_KEY] to=${to.join(',')} subject="${m.subject}"${link ? ` link=${link}` : ''}`);
    return;
  }
  const html = `
  <div style="background:#f4f5f7;padding:32px 16px;font-family:Montserrat,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1d2433">
    <div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e3e6eb;border-top:4px solid #0f5ae0;border-radius:10px;padding:28px">
      <p style="font-size:12px;letter-spacing:2px;color:#02428e;font-weight:600;margin:0 0 14px;text-transform:uppercase">${esc(appName)} · ${esc(orgName)}</p>
      <h1 style="font-size:20px;margin:0 0 14px;color:#1d1d1b">${esc(m.heading)}</h1>
      ${m.lines.map((l) => `<p style="font-size:15px;line-height:1.55;margin:0 0 12px;white-space:pre-wrap">${esc(l)}</p>`).join('')}
      ${link ? `<p style="margin:22px 0 0"><a href="${link}" style="display:inline-block;background:#0f5ae0;color:#fff;padding:11px 18px;border-radius:7px;text-decoration:none;font-size:14px;font-weight:600">${esc(m.action!.label)}</a></p>` : ''}
    </div>
  </div>`;
  try {
    await new Resend(key).emails.send({ from: process.env.EMAIL_FROM ?? `${appName} <onboarding@resend.dev>`, to, subject: m.subject, html });
  } catch (e) {
    console.error('email failed', e);
  }
}

/** Short excerpt of a message body for notification emails. */
export const excerpt = (s: string, n = 400) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);
