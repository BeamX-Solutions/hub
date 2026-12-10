import Link from 'next/link';
import { ActionForm, SubmitButton } from '@/components/forms';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { hasCalendarFeed } from '@/lib/events';
import { makeCalendarFeed } from '../actions';

export const metadata = { title: 'Calendar link' };

export default async function SubscribePage() {
  const me = await staffPage();
  const on = await hasCalendarFeed(me.id);
  return (
    <div className="narrow-form">
      <PageHead title="See Hub in your own calendar" crumbs={<Link href="/team/calendar">Calendar</Link>}
        sub="A private link that Zoho Calendar, Google Calendar, Outlook or your phone can subscribe to." />
      <div className="card" style={{ maxWidth: 760 }}>
        <div className="card__body">
          <p>Your calendar app shows Hub&apos;s events, renewals and invoices due, and <strong>your own</strong> open tasks with due dates. It checks for changes every few hours (Google can take up to a day). It can only read: changes are made in Hub.</p>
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
