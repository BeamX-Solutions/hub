import { ActionForm, SubmitButton } from '@/components/forms';
import type { CalendarEntry } from '@/lib/events';
import { saveEvent } from './actions';

/** Add or edit a calendar event. Times are optional (none = all day); nobody ticked = the whole team. */
export function EventForm({ event, clients, staff, day, me }: {
  event?: CalendarEntry; clients: { id: number; name: string }[]; staff: { id: number; name: string }[]; day?: string; me?: number;
}) {
  const e = event;
  const people = e ? e.people_ids : me ? [me] : [];
  return (
    <ActionForm action={saveEvent} reset={false}>
      {e && <input type="hidden" name="id" value={e.id} />}
      <div className="field">
        <label htmlFor="title">What is it?</label>
        <input id="title" name="title" required maxLength={160} defaultValue={e?.title} placeholder="e.g. Call with Acme about the new site" />
      </div>
      <div className="fields3">
        <div className="field">
          <label htmlFor="day">Date</label>
          <input id="day" name="day" type="date" required defaultValue={e?.day ?? day} />
        </div>
        <div className="field">
          <label htmlFor="startTime">Starts <span className="faint">(optional)</span></label>
          <input id="startTime" name="startTime" type="time" defaultValue={e?.start_time ?? ''} />
        </div>
        <div className="field">
          <label htmlFor="endTime">Ends <span className="faint">(optional)</span></label>
          <input id="endTime" name="endTime" type="time" defaultValue={e?.end_time ?? ''} />
        </div>
      </div>
      <p className="hint" style={{ marginTop: -6 }}>Lagos time. Leave the times empty for an all-day event.</p>
      <fieldset className="access-people">
        <legend className="small muted">Who&apos;s in it? Tick nobody for something for the whole team, like &quot;Office closed&quot;.</legend>
        {staff.map((s) => (
          <label key={s.id} className="check small">
            <input type="checkbox" name="peopleIds" value={s.id} defaultChecked={people.includes(s.id)} /> {s.name}
          </label>
        ))}
      </fieldset>
      <div className="fields2">
        <div className="field">
          <label htmlFor="clientId">Client <span className="faint">(optional)</span></label>
          <select id="clientId" name="clientId" defaultValue={e?.client_id ?? ''}>
            <option value="">None (BeamX)</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="location">Where <span className="faint">(optional)</span></label>
          <input id="location" name="location" maxLength={500} defaultValue={e?.location ?? ''} placeholder="An address or a meeting link" />
        </div>
      </div>
      <div className="field">
        <label htmlFor="notes">Notes <span className="faint">(optional)</span></label>
        <textarea id="notes" name="notes" rows={3} maxLength={2000} defaultValue={e?.notes ?? ''} />
      </div>
      <div><SubmitButton pending="Saving…">{e ? 'Save event' : 'Add event'}</SubmitButton></div>
    </ActionForm>
  );
}
