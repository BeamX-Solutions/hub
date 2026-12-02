'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** Tabs across the admin pages, which share one "Admin" link in the sidebar. */
export function AdminTabs({ openErrors = 0 }: { openErrors?: number }) {
  const path = usePathname();
  const tab = (href: string, label: React.ReactNode) => (
    <Link href={href} className="tab" aria-current={path === href || path.startsWith(`${href}/`) ? 'page' : undefined}>{label}</Link>
  );
  return (
    <nav className="tabs" aria-label="Admin">
      {tab('/team/people', 'Team members')}
      {tab('/team/settings', 'Settings')}
      {tab('/team/errors', <>Errors{openErrors > 0 && <span className="nav-link__count nav-link__count--bad" style={{ marginLeft: 6 }}>{openErrors}</span>}</>)}
    </nav>
  );
}
