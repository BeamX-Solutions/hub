import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { PageHead } from '@/components/ui';
import { clientOptions } from '@/lib/clients';
import { todayISO } from '@/lib/format';
import { getInvoice, invoiceItems } from '@/lib/invoices';
import { getSettings } from '@/lib/settings';
import { InvoiceForm } from '../../InvoiceForm';

export const metadata = { title: 'Edit invoice' };

export default async function EditInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const inv = Number.isInteger(id) && id > 0 ? await getInvoice(id) : null;
  if (!inv) notFound();
  if (inv.status !== 'draft') redirect(`/team/invoices/${inv.id}`);
  const [items, clients, s] = await Promise.all([invoiceItems(inv.id), clientOptions(), getSettings()]);
  return (
    <div className="narrow-form">
      <PageHead title={`Edit ${inv.number}`} crumbs={<Link href={`/team/invoices/${inv.id}`}>{inv.number}</Link>} sub="Drafts can be changed freely until you send them." />
      <div className="card"><div className="card__body">
        <InvoiceForm inv={inv} items={items} clients={clients} s={s} today={todayISO()} />
      </div></div>
    </div>
  );
}
