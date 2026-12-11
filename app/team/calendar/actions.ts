'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireStaff } from '@/lib/auth';
import { addCalendarSource, refreshCalendarSource, removeCalendarSource } from '@/lib/calendar-sync';
import { getClient } from '@/lib/clients';
import { siteUrl } from '@/lib/config';
import { createEvent, deleteEvent, eventClashes, getEvent, newCalendarFeed, stopCalendarFeed, updateEvent } from '@/lib/events';
import { fail, intOrNull, success, type FormState } from '@/lib/forms';
import { getUser } from '@/lib/users';
import { firstError, v } from '@/lib/validation';

const time = z.string().trim().regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/, 'Pick a valid time.').transform((s) => (s === '' ? null : s));
const fields = z.object({
  title: v.title,
  day: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick the date.').refine((s) => !Number.isNaN(Date.parse(s)), 'Pick a valid date.'),
  startTime: time,
  endTime: time,
  location: v.optionalText(500),
  notes: v.optionalText(2000),
}).refine((e) => !e.endTime || !!e.startTime, { message: 'Add a start time too, or clear the end time.' })
  .refine((e) => !e.endTime || !e.startTime || e.endTime > e.startTime, { message: 'The end time must be after the start time.' });

/** Adds an event, or saves changes to one (when the form has an id). */
export async function saveEvent(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const id = intOrNull(form, 'id');
  if (id && !(await getEvent(id))) return fail('That event no longer exists.');
  const parsed = fields.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fail(firstError(parsed.error));
  const clientId = intOrNull(form, 'clientId');
  if (clientId && !(await getClient(clientId))) return fail('That client no longer exists.');
  // People already in the event may stay even if paused; anyone new must be active staff.
  const current = id ? (await getEvent(id))?.people_ids ?? [] : [];
  const peopleIds = [...new Set(form.getAll('peopleIds').map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  for (const p of peopleIds) {
    if (current.includes(p)) continue;
    const u = await getUser(p);
    if (!u || u.kind !== 'staff' || !u.active) return fail('Choose active team members.');
  }
  const input = { ...parsed.data, clientId, peopleIds };
  const saved = id ?? (await createEvent(input, me.id));
  if (id) await updateEvent(id, input);
  revalidatePath('/team/calendar');
  // When someone in it is busy then, go to the event so the warning is seen; otherwise back to the month.
  const event = await getEvent(saved);
  if (event && (await eventClashes(event)).length) redirect(`/team/calendar/events/${saved}?did=${id ? 'saved' : 'added'}`);
  redirect(`/team/calendar?month=${parsed.data.day.slice(0, 7)}&event=${saved}${id ? '&did=saved' : '&did=added'}`);
}

export async function removeEvent(_prev: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const e = await getEvent(Number(form.get('id')));
  if (!e) return fail('That event no longer exists.');
  await deleteEvent(e.id);
  revalidatePath('/team/calendar');
  redirect(`/team/calendar?month=${e.day.slice(0, 7)}&did=deleted`);
}

/** Makes (or replaces) the signed-in person's private calendar feed link, and shows it once. */
export async function makeCalendarFeed(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  if (form.get('op') === 'stop') {
    await stopCalendarFeed(me.id);
    revalidatePath('/team/calendar/subscribe');
    return success('Your calendar link is off. Calendars subscribed to it stop updating.');
  }
  const token = await newCalendarFeed(me.id);
  revalidatePath('/team/calendar/subscribe');
  return { ok: 'Your new calendar link is below. Copy it now: Hub only shows it once. Any older link has stopped working.', link: `${siteUrl}/api/calendar/${token}` };
}

/** The signed-in person's own calendars (Google, Zoho, Outlook, iCloud) shown in Hub: add one, read one now, or remove one. */
export async function ownCalendar(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const op = form.get('op');
  const id = intOrNull(form, 'sourceId');
  const done = () => { revalidatePath('/team/calendar'); revalidatePath('/team/calendar/subscribe'); };
  const entries = (n: number) => `${n} ${n === 1 ? 'entry' : 'entries'}`;
  if (op === 'remove' || op === 'refresh') {
    if (!id) return fail('That calendar is no longer connected.');
    if (op === 'remove') {
      if (!(await removeCalendarSource(me.id, id))) return fail('That calendar is no longer connected.');
      done();
      // Its row (where the form's message would show) is gone, so say it at the top of the page.
      redirect('/team/calendar/subscribe?did=removed#own');
    }
    const r = await refreshCalendarSource(me.id, id);
    done();
    return 'error' in r ? fail(r.error) : success(`Updated: ${entries(r.count)} in the coming months.`);
  }
  const url = String(form.get('url') ?? '').trim();
  if (!url) return fail('Paste the private iCal link of your calendar.');
  if (url.length > 2000) return fail('That link is too long.');
  const r = await addCalendarSource(me.id, url, String(form.get('name') ?? ''));
  if ('error' in r) return fail(r.error);
  done();
  return success(`${r.name} connected. Hub found ${entries(r.count)} between last month and six months ahead, and will check for changes every 15 minutes.`);
}
