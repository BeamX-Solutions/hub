import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, SubmitButton } from '@/components/forms';
import { PageHead } from '@/components/ui';
import { clientOptions } from '@/lib/clients';
import { eventTime, getEvent } from '@/lib/events';
import { fmtDateTime } from '@/lib/format';
import { removeEvent } from '../../actions';
import { EventForm } from '../../parts';

export const metadata = { title: 'Event' };

const longDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const event = Number.isInteger(id) && id > 0 ? await getEvent(id) : null;
  if (!event) notFound();
  const clients = await clientOptions();
  const link = event.location && /^https?:\/\//i.test(event.location) ? event.location : null;
  return (
    <div className="narrow-form">
      <PageHead title={event.title} crumbs={<Link href={`/team/calendar?month=${event.day.slice(0, 7)}`}>Calendar</Link>}
        sub={<>{longDay(event.day)} · {eventTime(event)}{event.client_name && <> · <Link href={`/team/clients/${event.client_id}`}>{event.client_name}</Link></>}</>} />
      {(event.location || event.notes) && (
        <div className="card" style={{ maxWidth: 760, marginBottom: 16 }}>
          <div className="card__body">
            {event.location && <p><strong>Where:</strong> {link ? <a href={link} target="_blank" rel="noopener noreferrer">{link}</a> : event.location}</p>}
            {event.notes && <p className="pre" style={{ marginTop: event.location ? 8 : 0 }}>{event.notes}</p>}
          </div>
        </div>
      )}
      <details className="disclosure" style={{ maxWidth: 760 }}>
        <summary><span className="btn btn--ghost btn--sm">Edit</span></summary>
        <div className="card" style={{ marginTop: 10 }}>
          <div className="card__body"><EventForm event={event} clients={clients} /></div>
        </div>
      </details>
      <p className="small faint" style={{ marginTop: 16 }}>
        Added by {event.creator_name ?? 'someone no longer at BeamX'} · last changed {fmtDateTime(event.updated_at)}
      </p>
      <ActionForm action={removeEvent} reset={false} className="row" >
        <input type="hidden" name="id" value={event.id} />
        <SubmitButton className="btn btn--danger btn--sm" pending="Deleting…" confirm={`Delete "${event.title}" from the calendar?`}>Delete event</SubmitButton>
      </ActionForm>
    </div>
  );
}
