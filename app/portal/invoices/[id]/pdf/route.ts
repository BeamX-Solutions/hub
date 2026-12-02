import { NextResponse } from 'next/server';
import { portalClientId } from '@/lib/auth';
import { invoicePdf } from '@/lib/invoice-pdf';
import { getInvoiceForClient, invoiceItems, invoicePayments } from '@/lib/invoices';
import { getSettings } from '@/lib/settings';

// Invoice PDF for a client (or staff using "View as client"): only that company's sent or paid invoices (checked in the query).
export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const clientId = await portalClientId();
  if (clientId == null) return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  const id = Number((await params).id);
  const inv = Number.isInteger(id) && id > 0 ? await getInvoiceForClient(id, clientId) : null;
  if (!inv) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const [items, payments, s] = await Promise.all([invoiceItems(inv.id), invoicePayments(inv.id), getSettings()]);
  const bytes = await invoicePdf(inv, items, payments, s);
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${inv.number} - ${inv.client_name.replace(/[^\w .&-]/g, '')}.pdf"`,
      'Cache-Control': 'no-store',
    },
  });
}
