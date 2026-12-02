import 'server-only';
import { sendMail } from './email';
import type { Invoice } from './invoices';
import { clientEmails } from './notify';
import { getSettings } from './settings';

const money = (n: number) => n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Emails a just-sent invoice to the client's portal users and contact email. Returns who it went to. */
export async function emailInvoice(inv: Invoice): Promise<string[]> {
  const s = await getSettings();
  const to = [...new Set([...(await clientEmails(inv.client_id)), ...(inv.client_email ? [inv.client_email.toLowerCase()] : [])])];
  await sendMail({
    to,
    subject: `[BeamX Hub] Invoice ${inv.number} from ${s.company_name}`,
    heading: `Invoice ${inv.number}`,
    lines: [
      `${s.company_name} has sent ${inv.client_name} an invoice for ${inv.currency} ${money(Number(inv.total))}.`,
      `Terms: ${inv.terms}. You can view it and download a PDF in your Hub portal.`,
    ],
    action: { label: 'View invoice', path: `/portal/invoices/${inv.id}` },
  });
  return to;
}
