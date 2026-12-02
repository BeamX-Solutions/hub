// The look of every email Hub sends. Plain functions with no app imports, so it can be previewed on its own.
// Email clients are fussy: tables for layout, inline styles only, and a PNG logo (Gmail drops SVG images).

export type EmailContent = {
  heading: string;
  lines: string[];
  action?: { label: string; url: string };
  /** Shown above everything; anything below it is cut from a reply (see lib/replies.ts). */
  replyMarker?: string;
  /** e.g. "You can reply to this email, or open Hub." */
  replyNote?: string;
  siteUrl: string;
  appName: string;
  orgName: string;
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const FONT = "Montserrat,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const C = { page: '#f4f5f7', card: '#ffffff', border: '#e3e6eb', ink: '#1d1d1b', text: '#3b4252', faint: '#8a94a6', blue: '#0f5ae0' };

export function renderEmail(m: EmailContent): { html: string; text: string } {
  const host = m.siteUrl.replace(/^https?:\/\//, '');
  const preheader = (m.lines[0] ?? m.heading).replace(/\s+/g, ' ').slice(0, 140);
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(m.heading)}</title></head>
<body style="margin:0;padding:0;background:${C.page};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>
${m.replyMarker ? `<div style="font-family:Arial,sans-serif;font-size:12px;color:${C.faint};padding:10px 16px 0">${esc(m.replyMarker)}</div>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page}">
  <tr><td align="center" style="padding:28px 16px 36px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px">
      <tr><td style="padding:0 4px 18px">
        <a href="${m.siteUrl}" style="text-decoration:none">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
            <td valign="middle"><img src="${m.siteUrl}/email-logo.png" width="34" height="34" alt="BeamX" style="display:block;border:0"></td>
            <td valign="middle" style="padding-left:10px;font-family:${FONT}">
              <div style="font-size:19px;line-height:1.1;font-weight:700;color:${C.ink}">${esc(m.appName)}</div>
              <div style="font-size:10.5px;line-height:1.4;font-weight:600;letter-spacing:1.2px;text-transform:uppercase;color:${C.faint}">${esc(m.orgName)}</div>
            </td>
          </tr></table>
        </a>
      </td></tr>
      <tr><td style="background:${C.card};border:1px solid ${C.border};border-radius:14px;padding:34px 34px 30px;font-family:${FONT}">
        <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;font-weight:700;color:${C.ink}">${esc(m.heading)}</h1>
        ${m.lines.map((l) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.65;color:${C.text};white-space:pre-wrap">${esc(l)}</p>`).join('\n        ')}
        ${m.action ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:26px 0 0"><tr>
          <td style="border-radius:9px;background:${C.blue}"><a href="${m.action.url}" style="display:inline-block;padding:13px 22px;font-family:${FONT};font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:9px">${esc(m.action.label)}</a></td>
        </tr></table>
        <p style="margin:22px 0 0;font-size:12.5px;line-height:1.55;color:${C.faint}">Button not working? Copy this link into your browser:<br><a href="${m.action.url}" style="color:${C.faint};word-break:break-all">${esc(m.action.url)}</a></p>` : ''}
      </td></tr>
      <tr><td style="padding:18px 6px 0;font-family:${FONT};font-size:12.5px;line-height:1.6;color:${C.faint}">
        ${m.replyNote ? `<div style="margin:0 0 6px;color:${C.text}">${esc(m.replyNote)}</div>` : ''}
        Sent by ${esc(m.appName)}, the ${esc(m.orgName)} client portal · <a href="${m.siteUrl}" style="color:${C.faint}">${esc(host)}</a>
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`;

  const text = [
    m.replyMarker ? `${m.replyMarker}\n` : '',
    `${m.appName} · ${m.orgName}`, '',
    m.heading, '', ...m.lines.flatMap((l) => [l, '']),
    m.action ? `${m.action.label}: ${m.action.url}` : '', '',
    m.replyNote ?? '',
    `Sent by ${m.appName}, the ${m.orgName} client portal · ${host}`,
  ].filter((l, i, a) => l !== '' || (i > 0 && a[i - 1] !== '')).join('\n').trim();
  return { html, text };
}
