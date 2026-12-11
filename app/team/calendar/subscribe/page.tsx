import Link from 'next/link';
import { ActionForm, SubmitButton } from '@/components/forms';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { listCalendarSources, MAX_CALENDARS } from '@/lib/calendar-sync';
import { hasCalendarFeed } from '@/lib/events';
import { fmtDateTime, timeAgo } from '@/lib/format';
import { makeCalendarFeed, ownCalendar } from '../actions';

export const metadata = { title: 'Connect calendars' };

export default async function SubscribePage({ searchParams }: { searchParams: Promise<{ did?: string }> }) {
  const me = await staffPage();
  const { did } = await searchParams;
  const [on, sources] = await Promise.all([hasCalendarFeed(me.id), listCalendarSources(me.id)]);
  return (
    <div className="narrow-form">
      <PageHead title="Connect calendars" crumbs={<Link href="/team/calendar">Calendar</Link>}
        sub="Show your Google, Zoho or Outlook calendars in Hub, and Hub in your calendar app." />

      {did === 'removed' && <p className="notice" role="status" style={{ marginBottom: 16, maxWidth: 760 }}><span>That calendar is no longer shown in Hub, and what Hub had kept from it is deleted.</span></p>}
      <div className="card" id="own" style={{ maxWidth: 760 }}>
        <div className="card__head"><h2>Your calendars in Hub</h2></div>
        <div className="card__body">
          <p>Paste a calendar&apos;s <strong>private iCal link</strong> and Hub shows your appointments on the calendar. Under <em>My calendar</em> you see them in full. Everyone else only sees that you&apos;re busy and when, never titles or places. Appointments marked &quot;free&quot; aren&apos;t shown to them at all.</p>
          <p className="small muted" style={{ marginTop: 8 }}>You can connect several (say, Google and Zoho), up to 5. Hub can only read them, and checks for changes every 15 minutes. Changes are made in your own calendar.</p>
          {sources.length > 0 && (
            <ul className="list" style={{ marginTop: 12 }}>
              {sources.map((src) => (
                <li key={src.id} className="row row--between" style={{ alignItems: 'flex-start' }}>
                  <div className="grow">
                    <div className="item-title">{src.name} <span className="small faint">· {src.host}</span></div>
                    <div className="meta">
                      <span>{src.synced_at ? <>Last updated {timeAgo(src.synced_at)} ({src.event_count} {src.event_count === 1 ? 'entry' : 'entries'})</> : 'Not read yet'}</span>
                    </div>
                    {src.error && <p className="small" role="alert" style={{ color: 'var(--warn)', marginTop: 4 }}>The latest try ({src.checked_at ? fmtDateTime(src.checked_at) : 'just now'}) failed: {src.error}</p>}
                  </div>
                  <ActionForm action={ownCalendar} reset={false} className="row">
                    <input type="hidden" name="sourceId" value={src.id} />
                    <SubmitButton name="op" value="refresh" className="btn btn--ghost btn--sm" pending="Updating…">Update now</SubmitButton>
                    <SubmitButton name="op" value="remove" className="btn btn--ghost btn--sm" pending="Removing…" confirm={`Stop showing your ${src.name} calendar in Hub? What Hub kept from it is deleted.`}>Remove</SubmitButton>
                  </ActionForm>
                </li>
              ))}
            </ul>
          )}
          {sources.length < MAX_CALENDARS ? (
            <ActionForm action={ownCalendar} className="form" reset>
              {sources.length > 0 && <h3 style={{ fontSize: 14, marginTop: 8 }}>Add another calendar</h3>}
              <div className="fields2">
                <div className="field">
                  <label htmlFor="calName">Name <span className="faint">(optional)</span></label>
                  <input id="calName" name="name" maxLength={60} autoComplete="off" placeholder="e.g. Work" />
                </div>
                <div className="field">
                  <label htmlFor="url">Private iCal link</label>
                  <input id="url" name="url" type="text" inputMode="url" autoComplete="off" spellCheck={false} maxLength={2000}
                    placeholder="https://calendar.google.com/calendar/ical/…/private-…/basic.ics" />
                </div>
              </div>
              <div className="row">
                <SubmitButton name="op" value="add" pending="Reading your calendar…">Connect calendar</SubmitButton>
              </div>
            </ActionForm>
          ) : <p className="small muted" style={{ marginTop: 10 }}>You have connected {MAX_CALENDARS} calendars, the most Hub takes. Remove one to add another.</p>}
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
