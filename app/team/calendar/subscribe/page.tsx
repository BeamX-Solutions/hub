import Link from 'next/link';
import { ActionForm, SubmitButton } from '@/components/forms';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { getCalendarSource } from '@/lib/calendar-sync';
import { hasCalendarFeed } from '@/lib/events';
import { fmtDateTime, timeAgo } from '@/lib/format';
import { makeCalendarFeed, ownCalendar } from '../actions';

export const metadata = { title: 'Connect calendars' };

export default async function SubscribePage() {
  const me = await staffPage();
  const [on, source] = await Promise.all([hasCalendarFeed(me.id), getCalendarSource(me.id)]);
  return (
    <div className="narrow-form">
      <PageHead title="Connect calendars" crumbs={<Link href="/team/calendar">Calendar</Link>}
        sub="Show your Google, Zoho or Outlook calendar in Hub, and Hub in your calendar app." />

      <div className="card" id="own" style={{ maxWidth: 760 }}>
        <div className="card__head"><h2>Your calendar in Hub</h2></div>
        <div className="card__body">
          <p>Paste your calendar&apos;s <strong>private iCal link</strong> and Hub shows your appointments on the calendar. Under <em>My calendar</em> you see them in full. Everyone else only sees that you&apos;re busy and when, never titles or places. Appointments marked &quot;free&quot; aren&apos;t shown to them at all.</p>
          <p className="small muted" style={{ marginTop: 8 }}>Hub can only read it, and checks for changes every 15 minutes. Changes are made in your own calendar.</p>
          {source && (
            <div className={`notice${source.error ? ' notice--warn' : ''}`} role={source.error ? 'alert' : undefined} style={{ marginTop: 12 }}>
              <span>
                Connected to <strong>{source.host}</strong>.{' '}
                {source.synced_at ? <>Last updated {timeAgo(source.synced_at)} ({source.event_count} {source.event_count === 1 ? 'entry' : 'entries'}).</> : 'Not read yet.'}
                {source.error && <> The latest try ({source.checked_at ? fmtDateTime(source.checked_at) : 'just now'}) failed: {source.error}</>}
              </span>
            </div>
          )}
          <ActionForm action={ownCalendar} className="form" reset>
            <div className="field">
              <label htmlFor="url">{source ? 'Change the link' : 'Private iCal link'}</label>
              <input id="url" name="url" type="text" inputMode="url" autoComplete="off" spellCheck={false} maxLength={2000}
                placeholder="https://calendar.google.com/calendar/ical/…/private-…/basic.ics" />
            </div>
            <div className="row">
              <SubmitButton name="op" value="save" pending="Reading your calendar…">{source ? 'Save the new link' : 'Connect my calendar'}</SubmitButton>
              {source && <SubmitButton name="op" value="refresh" className="btn btn--ghost btn--sm" pending="Updating…">Update now</SubmitButton>}
              {source && <SubmitButton name="op" value="remove" className="btn btn--ghost btn--sm" pending="Removing…" confirm="Stop showing your calendar in Hub? What Hub kept from it is deleted.">Remove</SubmitButton>}
            </div>
          </ActionForm>
          <ul className="small" style={{ paddingLeft: 18, display: 'grid', gap: 6, marginTop: 14 }}>
            <li><strong>Google Calendar</strong> (on a computer): Settings → under &quot;Settings for my calendars&quot; pick your calendar → Integrate calendar → <em>Secret address in iCal format</em>. If it isn&apos;t there, your Google Workspace admin has turned it off.</li>
            <li><strong>Zoho Calendar:</strong> Settings → Calendars → My calendars → your calendar → Export / share → <em>Private address (ICS)</em>.</li>
            <li><strong>Outlook:</strong> Settings → Calendar → Shared calendars → Publish a calendar → <em>ICS</em> link (choose &quot;Can view all details&quot; if you want titles here).</li>
            <li><strong>iPhone / iCloud:</strong> in the Calendar app, share the calendar as a <em>Public Calendar</em> and copy its link.</li>
          </ul>
          <p className="small muted" style={{ marginTop: 10 }}>Hub keeps the link encrypted and never shows it again. Anyone who has it can read your calendar, so if it gets out, reset it in Google or Zoho and paste the new one here.</p>
        </div>
      </div>

      <div className="card" style={{ maxWidth: 760, marginTop: 16 }}>
        <div className="card__head"><h2>Hub in your calendar app</h2></div>
        <div className="card__body">
          <p>A private link that Zoho Calendar, Google Calendar, Outlook or your phone can subscribe to. Your calendar app shows Hub&apos;s events, renewals and invoices due, and <strong>your own</strong> open tasks with due dates. It checks for changes every few hours (Google can take up to a day). It can only read: changes are made in Hub.</p>
          <p className="small muted" style={{ marginTop: 8 }}>
            {on ? 'You have a link. For safety Hub only shows it once; if you need it again, make a new one (the old one stops working).' : "You don't have a link yet."}
          </p>
          <ActionForm action={makeCalendarFeed} reset={false} className="row">
            <SubmitButton name="op" value="new" pending="Making…" confirm={on ? 'Make a new link? Calendars using your old link will stop updating until you add the new one.' : undefined}>
              {on ? 'Make a new link' : 'Make my calendar link'}
            </SubmitButton>
            {on && <SubmitButton name="op" value="stop" className="btn btn--ghost btn--sm" pending="Turning off…" confirm="Turn off your calendar link? Calendars using it stop updating.">Turn off my link</SubmitButton>}
          </ActionForm>
        </div>
      </div>
      <div className="card" style={{ maxWidth: 760, marginTop: 16 }}>
        <div className="card__head"><h2>Adding the link</h2></div>
        <div className="card__body">
          <ul style={{ paddingLeft: 18, display: 'grid', gap: 6 }}>
            <li><strong>Zoho Calendar:</strong> Settings → Calendars → Subscribed calendars → Subscribe → By URL, then paste the link.</li>
            <li><strong>Google Calendar</strong> (on a computer): Other calendars → + → From URL, then paste the link.</li>
            <li><strong>Outlook:</strong> Add calendar → Subscribe from web, then paste the link.</li>
            <li><strong>iPhone:</strong> Settings → Calendar → Accounts → Add Account → Other → Add Subscribed Calendar.</li>
          </ul>
          <p className="small muted" style={{ marginTop: 10 }}>Keep the link to yourself: anyone who has it can see what&apos;s on the calendar. If it gets out, make a new one.</p>
        </div>
      </div>
    </div>
  );
}
