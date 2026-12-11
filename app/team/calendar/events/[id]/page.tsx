import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, SubmitButton } from '@/components/forms';
import { PageHead } from '@/components/ui';
import { clientOptions } from '@/lib/clients';
import { staffPage } from '@/lib/auth';
import { eventClashes, eventTime, getEvent } from '@/lib/events';
import { fmtDateTime } from '@/lib/format';
import { listStaff } from '@/lib/users';
import { removeEvent } from '../../actions';
import { EventForm } from '../../parts';

export const metadata = { title: 'Event' };

const longDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const DID: Record<string, string> = { added: 'Event added.', saved: 'Event saved.' };

export default async function EventPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ did?: string }> }) {
  await staffPage();
  const id = Number((await params).id);
  const { did } = await searchParams;
  const event = Number.isInteger(id) && id > 0 ? await getEvent(id) : null;
  if (!event) notFound();
  const [clients, staff, clashes] = await Promise.all([clientOptions(), listStaff(), eventClashes(event)]);
  // Paused people already in it stay listed, so saving doesn't drop them.
  const pickable = staff.filter((s) => s.active || event.people_ids.includes(s.id));
  const link = event.location && /^https?:\/\//i.test(event.location) ? event.location : null;
  return (
    <div className="narrow-form">
      <PageHead title={event.title} crumbs={<Link href={`/team/calendar?month=${event.day.slice(0, 7)}`}>Calendar</Link>}
        sub={<>{longDay(event.day)} · {eventTime(event)}{event.client_name && <> · <Link href={`/team/clients/${event.client_id}`}>{event.client_name}</Link></>}</>} />
      {did && DID[did] && <p className="notice" role="status" style={{ marginBottom: 16, maxWidth: 760 }}><span>{DID[did]}</span></p>}
      {clashes.length > 0 && (
        <div className="notice notice--warn" role="alert" style={{ marginBottom: 16, maxWidth: 760 }}>
          <strong>Heads up: {clashes.length === 1 ? 'someone in it is' : 'people in it are'} busy then.</strong>
          <ul style={{ paddingLeft: 18, marginTop: 4 }}>
            {clashes.map((c, i) => <li key={i}>{c.name}: {c.what}</li>)}
          </ul>
        </div>
      )}
      <div className="card" style={{ maxWidth: 760, marginBottom: 16 }}>
        <div className="card__body">
          <p><strong>Who:</strong> {event.people_names.length ? event.people_names.join(', ') : 'The whole team'}</p>
          {(event.location || event.notes) && <div style={{ marginTop: 8 }}>
            {event.location && <p><strong>Where:</strong> {link ? <a href={link} target="_blank" rel="noopener noreferrer">{link}</a> : event.location}</p>}
            {event.notes && <p className="pre" style={{ marginTop: event.location ? 8 : 0 }}>{event.notes}</p>}
          </div>}
        </div>
      </div>
      <details className="disclosure" style={{ maxWidth: 760 }}>
        <summary><span className="btn btn--ghost btn--sm">Edit</span></summary>
        <div className="card" style={{ marginTop: 10 }}>
          <div className="card__body"><EventForm event={event} clients={clients} staff={pickable} /></div>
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
