import Link from 'next/link';
import { notFound } from 'next/navigation';
import { InvoiceView } from '@/components/InvoiceView';
import { PageHead } from '@/components/ui';
import { clientPage } from '@/lib/auth';
import { getInvoiceForClient, invoiceItems, invoicePayments } from '@/lib/invoices';
import { getSettings } from '@/lib/settings';

export const metadata = { title: 'Invoice' };

export default async function PortalInvoice({ params }: { params: Promise<{ id: string }> }) {
  const me = await clientPage();
  const id = Number((await params).id);
  // Scoped to the signed-in client in the query: anyone else's invoice is simply "not found".
  const inv = Number.isInteger(id) && id > 0 ? await getInvoiceForClient(id, me.clientId) : null;
  if (!inv) notFound();
  const [items, payments, s] = await Promise.all([invoiceItems(inv.id), invoicePayments(inv.id), getSettings()]);
  return (
    <div className="narrow">
      <PageHead title={inv.number} crumbs={<Link href="/portal/invoices">Invoices</Link>}>
        <a href={`/portal/invoices/${inv.id}/pdf`} className="btn">Download PDF</a>
      </PageHead>
      <InvoiceView inv={inv} items={items} payments={payments} s={s} />
    </div>
  );
}
