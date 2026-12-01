import Link from 'next/link';
import { PageHead } from '@/components/ui';
import { clientOptions } from '@/lib/clients';
import { todayISO } from '@/lib/format';
import { getSettings } from '@/lib/settings';
import { InvoiceForm } from '../InvoiceForm';

export const metadata = { title: 'New invoice' };

export default async function NewInvoicePage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const { client } = await searchParams;
  const [clients, s] = await Promise.all([clientOptions(), getSettings()]);
  return (
    <div className="narrow-form">
      <PageHead title="New invoice" crumbs={<Link href="/team/invoices">Invoices</Link>}
        sub={`It gets the next number (${s.invoice_prefix}${s.invoice_next}) and starts as a draft. Nothing reaches the client until you send it.`} />
      <div className="card"><div className="card__body">
        <InvoiceForm clients={clients} s={s} today={todayISO()} defaultClientId={/^\d+$/.test(client ?? '') ? Number(client) : null} />
      </div></div>
    </div>
  );
}
