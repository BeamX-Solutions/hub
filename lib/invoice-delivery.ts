import 'server-only';
import { sendMail, type Sender } from './email';
import { invoicePdf } from './invoice-pdf';
import { invoiceItems, invoicePayments, type Invoice } from './invoices';
import { clientEmails } from './notify';
import { getSettings } from './settings';

const money = (n: number) => n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The file name an invoice PDF is saved as, e.g. "INV-200 - Acme Bakery.pdf". */
export const invoiceFileName = (inv: Invoice) => `${inv.number} - ${inv.client_name.replace(/[^\w .&-]/g, '')}.pdf`;

/**
 * Emails a just-sent invoice, with its PDF attached, to the client's portal users and contact email (who may have no
 * portal login, hence the attachment), or for a one-off invoice to the email typed on it. From the person who sent
 * it, if given (maintenance plans send as Hub). Returns who it went to.
 */
export async function emailInvoice(inv: Invoice, sender?: Sender): Promise<string[]> {
  const s = await getSettings();
  const portal = inv.client_id == null ? [] : await clientEmails(inv.client_id);
  const to = [...new Set([...portal, ...(inv.client_email ? [inv.client_email.toLowerCase()] : [])])];
  if (!to.length) return to;
  const [items, payments] = await Promise.all([invoiceItems(inv.id), invoicePayments(inv.id)]);
  const pdf = Buffer.from(await invoicePdf(inv, items, payments, s));
  await sendMail({
    sender,
    attachments: [{ filename: invoiceFileName(inv), content: pdf }],
    to,
    subject: `[BeamX Hub] Invoice ${inv.number} from ${s.company_name}`,
    heading: `Invoice ${inv.number}`,
    lines: [
      `${s.company_name} has sent ${inv.client_name} an invoice for ${inv.currency} ${money(Number(inv.total))}.`,
      `Terms: ${inv.terms}. The invoice is attached as a PDF.`,
      // A one-off customer has no portal: the PDF is all they get.
      ...(inv.client_id == null ? [] : ['If you use the BeamX Hub portal, you can also find it there.']),
    ],
    action: inv.client_id == null ? undefined : { label: 'View invoice', path: `/portal/invoices/${inv.id}` },
  });
  return to;
}
