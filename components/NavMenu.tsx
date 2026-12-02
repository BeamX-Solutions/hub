'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

/**
 * The sidebar's list of links. On wide screens it is always shown and scrolls on its own if it is taller than the
 * window. On phones it is folded behind a Menu button, and closes again after you pick a page.
 */
export function NavMenu({ children, label = 'Main' }: { children: React.ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => { setOpen(false); }, [path]);
  return (
    <>
      <button type="button" className="btn btn--ghost btn--sm nav-toggle" aria-expanded={open} aria-controls="sidebar-nav" onClick={() => setOpen((o) => !o)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="icon" aria-hidden focusable="false">
          {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
        Menu
      </button>
      <nav id="sidebar-nav" className={`sidebar__nav${open ? ' is-open' : ''}`} aria-label={label}>{children}</nav>
    </>
  );
}
