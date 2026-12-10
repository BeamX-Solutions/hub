import Link from 'next/link';
import { PageHead } from '@/components/ui';
import { clientOptions } from '@/lib/clients';
import { todayISO } from '@/lib/format';
import { EventForm } from '../parts';

export const metadata = { title: 'Add event' };

export default async function NewEventPage({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const { day } = await searchParams;
  const clients = await clientOptions();
  return (
    <div className="narrow-form">
      <PageHead title="Add an event" crumbs={<Link href="/team/calendar">Calendar</Link>}
        sub="A meeting, call, visit or day off: anything on the calendar that isn't a task." />
      <div className="card" style={{ maxWidth: 760 }}>
        <div className="card__body">
          <EventForm clients={clients} day={/^\d{4}-\d{2}-\d{2}$/.test(day ?? '') ? day : todayISO()} />
        </div>
      </div>
    </div>
  );
}
