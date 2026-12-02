import Link from 'next/link';
import { Empty, PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { timeAgo } from '@/lib/format';
import { listPages, searchPages, type WikiListItem } from '@/lib/wiki';

export const metadata = { title: 'Wiki' };

function PageRow({ p }: { p: WikiListItem }) {
  return (
    <li className="row row--between">
      <div className="grow">
        <Link href={`/team/wiki/${p.id}`} className="item-title">{p.title}</Link>
        {p.client_name && <div className="meta"><span>{p.client_name}</span></div>}
      </div>
      <span className="small faint nowrap" title={p.updated_by_name ? `Last edited by ${p.updated_by_name}` : undefined}>{timeAgo(p.updated_at)}</span>
    </li>
  );
}

export default async function WikiHome({ searchParams }: { searchParams: Promise<{ q?: string; deleted?: string }> }) {
  await staffPage();
  const { q, deleted } = await searchParams;
  const query = q?.trim() ?? '';
  const [pages, hits] = await Promise.all([listPages(), query ? searchPages(query) : Promise.resolve(null)]);
  const pinned = pages.filter((p) => p.pinned);
  const groups = new Map<string, WikiListItem[]>();
  for (const p of pages) {
    const s = p.section ?? 'Other';
    groups.set(s, [...(groups.get(s) ?? []), p]);
  }
  const recent = [...pages].sort((a, b) => +new Date(b.updated_at) - +new Date(a.updated_at)).slice(0, 6);

  return (
    <>
      <PageHead title="Wiki" sub="How BeamX does things: procedures, how-tos and client setup notes. Team only.">
        <Link href="/team/wiki/new?template=sop" className="btn btn--ghost">New procedure</Link>
        <Link href="/team/wiki/new" className="btn">New page</Link>
      </PageHead>
      {deleted && <p className="notice" role="status" style={{ marginBottom: 14 }}>Page deleted.</p>}

      <form className="filters" action="/team/wiki" role="search">
        <input name="q" type="search" defaultValue={query} placeholder="Search the wiki" aria-label="Search the wiki" style={{ flex: 1, minWidth: 220 }} />
        <button className="btn btn--ghost btn--sm">Search</button>
        {query && <Link href="/team/wiki" className="small">Clear</Link>}
      </form>

      {hits ? (
        <div className="card">
          <div className="card__head"><h2>Results for &ldquo;{query}&rdquo;</h2><span className="small faint">{hits.length}</span></div>
          {hits.length === 0 ? <Empty>Nothing matches. <Link href={`/team/wiki/new?title=${encodeURIComponent(query)}`}>Start a page called &ldquo;{query}&rdquo;</Link>?</Empty> : (
            <ul className="list">
              {hits.map((h) => (
                <li key={h.id}>
                  <Link href={`/team/wiki/${h.id}`} className="item-title">{h.title}</Link>
                  <div className="meta">{h.section && <span>{h.section}</span>}{h.client_name && <span>{h.client_name}</span>}<span>{timeAgo(h.updated_at)}</span></div>
                  {h.snippet && <div className="small muted" style={{ marginTop: 4 }}>{h.snippet}</div>}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : pages.length === 0 ? (
        <div className="card">
          <Empty>
            The wiki is empty. Good first pages: <Link href="/team/wiki/new?template=sop&title=How%20we%20deploy%20a%20site">How we deploy a site</Link>,{' '}
            <Link href="/team/wiki/new?template=sop&title=Onboarding%20a%20new%20client">Onboarding a new client</Link>,{' '}
            <Link href="/team/wiki/new?template=sop&title=Renewing%20a%20domain">Renewing a domain</Link>.
          </Empty>
        </div>
      ) : (
        <div className="grid2">
          <div className="stack">
            {[...groups].map(([section, rows]) => (
              <div className="card" key={section}>
                <div className="card__head"><h2>{section}</h2><span className="small faint">{rows.length}</span></div>
                <ul className="list">{rows.map((p) => <PageRow key={p.id} p={p} />)}</ul>
              </div>
            ))}
          </div>
          <div className="stack">
            {pinned.length > 0 && (
              <div className="card">
                <div className="card__head"><h2>Pinned</h2></div>
                <ul className="list">{pinned.map((p) => <PageRow key={p.id} p={p} />)}</ul>
              </div>
            )}
            <div className="card">
              <div className="card__head"><h2>Recently edited</h2></div>
              <ul className="list">
                {recent.map((p) => (
                  <li key={p.id}>
                    <Link href={`/team/wiki/${p.id}`} className="item-title">{p.title}</Link>
                    <div className="meta"><span>{timeAgo(p.updated_at)}{p.updated_by_name ? ` by ${p.updated_by_name}` : ''}</span></div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
