'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

// "Back" on nested pages: goes up one level (a report → the reports list, a client's edit page → the client),
// rather than to the browser's previous page, which after saving a form would be the form again.

const LISTS: Record<string, string> = {
  requests: 'Requests', tasks: 'Tasks', recurring: 'Recurring tasks', projects: 'Projects', templates: 'Plan templates', calendar: 'Calendar', time: 'Time',
  clients: 'Clients', reports: 'Reports', invoices: 'Invoices', renewals: 'Renewals', uptime: 'Uptime',
  vault: 'Vault', wiki: 'Wiki', weekly: 'Weekly reports', settings: 'Admin', people: 'People', errors: 'Errors',
  search: 'Search', activity: 'Work log', status: 'Status', team: 'Your team',
};
const ITEMS: Record<string, string> = {
  clients: 'the client', projects: 'the project', requests: 'the request', tasks: 'the task', invoices: 'the invoice', wiki: 'the page',
  weekly: 'the report', uptime: 'the site', vault: 'the entry', renewals: 'the renewal', recurring: 'the schedule',
};

/** The page one level up, or null on top-level pages. */
export function parentOf(path: string): { href: string; label: string } | null {
  const parts = path.split('/').filter(Boolean);
  if (parts.length < 3 || !['team', 'portal'].includes(parts[0])) return null;
  let up = parts.slice(0, -1);
  // A client's monthly report has no page for the client alone: go to Reports.
  if (up[1] === 'reports' && up.length === 3) up = up.slice(0, 2);
  const last = up[up.length - 1];
  const label = /^\d+$/.test(last) ? `Back to ${ITEMS[up[up.length - 2]] ?? 'the previous page'}` : `Back to ${LISTS[last] ?? 'the previous page'}`;
  return { href: `/${up.join('/')}`, label };
}

export function BackLink() {
  const parent = parentOf(usePathname() ?? '');
  if (!parent) return null;
  return (
    <Link href={parent.href} className="back-link no-print">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="icon" aria-hidden focusable="false">
        <path d="M15 18l-6-6 6-6" />
      </svg>
      {parent.label}
    </Link>
  );
}
