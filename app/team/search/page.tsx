import Link from 'next/link';
import { Empty, PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { searchEverything } from '@/lib/search';

export const metadata = { title: 'Search' };

/** One search across requests, tasks, clients, people, projects, invoices, renewals, uptime, the Vault and the wiki. */
export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const me = await staffPage();
  const q = (await searchParams).q ?? '';
  const { term, groups } = await searchEverything(q, me);
  const total = groups.reduce((n, g) => n + g.hits.length, 0);

  return (
    <>
      <PageHead title="Search" sub="Requests and their messages, tasks, clients, people, projects, invoices, renewals, sites, Vault logins and the wiki." />
      <form className="filters" action="/team/search" role="search">
        <input name="q" type="search" defaultValue={term} placeholder="Search everything" aria-label="Search everything" style={{ flex: 1, minWidth: 220 }} autoFocus={!term} />
        <button className="btn btn--sm">Search</button>
      </form>

      {!term ? null : term.length < 2 && !/^\d+$/.test(term) ? (
        <div className="card"><Empty>Type at least two letters.</Empty></div>
      ) : total === 0 ? (
        <div className="card"><Empty>Nothing matches &ldquo;{term}&rdquo;.</Empty></div>
      ) : (
        <>
          <nav className="search-jump" aria-label="Jump to">
            {groups.map((g) => <a key={g.key} href={`#${g.key}`}>{g.label} <span className="tab__n">{g.hits.length}{g.more ? '+' : ''}</span></a>)}
          </nav>
          <div className="stack">
            {groups.map((g) => (
              <section className="card" key={g.key} id={g.key} aria-labelledby={`h-${g.key}`}>
                <div className="card__head">
                  <h2 id={`h-${g.key}`}>{g.label}</h2>
                  {g.more && (g.key === 'wiki'
                    ? <Link href={`/team/wiki?q=${encodeURIComponent(term)}`} className="small">All wiki results</Link>
                    : <span className="small faint">First {g.hits.length}. Add a word to narrow it down.</span>)}
                </div>
                <ul className="list">
                  {g.hits.map((h) => (
                    <li key={h.href + h.title + h.meta.join()}>
                      <Link href={h.href} className="item-title">{h.title}</Link>
                      {h.meta.length > 0 && <div className="meta">{h.meta.map((m, i) => <span key={i}>{m}</span>)}</div>}
                      {h.snippet && <div className="small muted" style={{ marginTop: 4 }}>{h.snippet}</div>}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </>
  );
}
