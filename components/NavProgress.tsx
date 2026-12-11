'use client';
import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';

// Instant feedback when moving between pages: a click on a link to another Hub page (or a search/filter form sent by
// GET) shows a thin bar at the top and dims the page until the new one arrives. It only watches the browser, so the
// server still answers with real redirects and 404s (a loading.tsx would turn those into 200s). Forms that save
// something have their own "Saving…" buttons, so they are left alone.
export function NavProgress() {
  return <Suspense fallback={null}><Progress /></Suspense>;
}

function Progress() {
  const pathname = usePathname();
  const search = useSearchParams();
  const [busy, setBusy] = useState(false);

  // The new page has arrived.
  useEffect(() => { setBusy(false); }, [pathname, search]);

  useEffect(() => {
    const goingTo = (url: URL) => url.origin === location.origin && !/^\/(api|files)\//.test(url.pathname)
      && (url.pathname !== location.pathname || url.search !== location.search); // not this page, nor a #hash on it
    const onClick = (e: MouseEvent) => {
      // Seen on the way down (capture), because Next.js's <Link> cancels the click to navigate by itself.
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
      if (goingTo(new URL(a.href, location.href))) setBusy(true);
    };
    const onSubmit = (e: SubmitEvent) => {
      const f = e.target as HTMLFormElement;
      if (e.defaultPrevented || f.method.toLowerCase() !== 'get' || !f.getAttribute('action')) return;
      setBusy(true);
    };
    document.addEventListener('click', onClick, true);
    document.addEventListener('submit', onSubmit);
    return () => { document.removeEventListener('click', onClick, true); document.removeEventListener('submit', onSubmit); };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('is-navigating', busy);
    if (!busy) return;
    const stop = setTimeout(() => setBusy(false), 15_000); // never stuck if a navigation is abandoned
    return () => clearTimeout(stop);
  }, [busy]);

  return (
    <>
      <div className={`nav-progress${busy ? ' is-busy' : ''}`} aria-hidden />
      <span className="sr-only" role="status" aria-live="polite">{busy ? 'Loading…' : ''}</span>
    </>
  );
}
