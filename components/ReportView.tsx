import Link from 'next/link';
import { fmtDayYear, fmtMoney } from '@/lib/format';
import { requestStatusLabel, type RequestStatus } from '@/lib/labels';
import { kindLabel } from '@/lib/renewals';
import { monthLabel, type ReportData } from '@/lib/reports';
import { fmtDuration, fmtPct } from '@/lib/uptime';
import { PrintButton } from './PrintButton';

const fmtHours = (m: number) => { const h = Math.floor(m / 60), r = m % 60; return [h ? `${h}h` : '', r ? `${r}m` : ''].filter(Boolean).join(' ') || '0h'; };

/** A client's monthly report. The same view is used by the team (before publishing) and by the client. */
export function ReportView({ clientName, month, note, data, linkBase }: {
  clientName: string; month: string; note: string | null; data: ReportData; linkBase: '/team/requests' | '/portal/requests';
}) {
  const d = data;
  return (
    <article className="report card">
      <header className="report__head">
        <div>
          <div className="report__eyebrow">Monthly report</div>
          <h2 className="report__title">{monthLabel(month)}</h2>
          <div className="muted">{clientName} · prepared by BeamX Solutions</div>
        </div>
        <PrintButton />
      </header>

      {note && <p className="report__note pre">{note}</p>}

      <div className="report__stats">
        <div><span className="report__num">{d.work.length}</span><span>work items completed</span></div>
        <div><span className="report__num">{d.completed.length}</span><span>requests completed</span></div>
        <div><span className="report__num">{d.opened}</span><span>new requests</span></div>
        {d.minutes != null && <div><span className="report__num">{fmtHours(d.minutes)}</span><span>spent on your work</span></div>}
      </div>

      <section className="report__section">
        <h3>Work done</h3>
        {d.work.length === 0 ? <p className="muted">No completed work was logged this month.</p> : (
          <ul className="report__list">
            {d.work.map((a) => (
              <li key={a.id}>
                <span className="report__date">{fmtDayYear(a.created_at).replace(/ \d{4}$/, '')}</span>
                <span>{a.summary.replace(/^Completed: /, '')}{a.detail ? <span className="muted"> · {a.detail}</span> : null}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="report__section">
        <h3>Requests</h3>
        {d.completed.length === 0 && d.stillOpen.length === 0 ? <p className="muted">No requests this month.</p> : (
          <ul className="report__list">
            {d.completed.map((r) => (
              <li key={`c${r.id}`}><span className="badge badge--green">Done</span><Link href={`${linkBase}/${r.id}`}>{r.title}</Link></li>
            ))}
            {d.stillOpen.map((r) => (
              <li key={`o${r.id}`}><span className="badge badge--blue">{requestStatusLabel[r.status as RequestStatus]}</span><Link href={`${linkBase}/${r.id}`}>{r.title}</Link></li>
            ))}
          </ul>
        )}
      </section>

      {d.uptime.length > 0 && (
        <section className="report__section">
          <h3>Your sites</h3>
          <ul className="report__list">
            {d.uptime.map((u) => (
              <li key={u.id}>
                <span className="report__date">{fmtPct(u.pct)}</span>
                <span>{u.name} <span className="muted">· {u.pct == null ? 'monitoring started after this month' : u.outages === 0 ? 'no outages' : `${u.outages} outage${u.outages === 1 ? '' : 's'}, ${fmtDuration(u.down_minutes)} in all`}</span></span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {d.renewals.length > 0 && (
        <section className="report__section">
          <h3>Coming up in the next 60 days</h3>
          <ul className="report__list">
            {d.renewals.map((r) => (
              <li key={`${r.name}-${r.kind}`}>
                <span className="report__date">{fmtDayYear(r.expires_on)}</span>
                <span>{r.name} <span className="muted">· {kindLabel[r.kind as keyof typeof kindLabel] ?? r.kind}{r.auto_renew ? ' · renews automatically' : ''}</span></span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(d.invoices.length > 0 || d.owed > 0) && (
        <section className="report__section">
          <h3>Invoices</h3>
          {d.invoices.length > 0 && (
            <ul className="report__list">
              {d.invoices.map((i) => (
                <li key={i.id}><span className="report__date">{fmtDayYear(i.issued_on).replace(/ \d{4}$/, '')}</span><span>{i.number} · {fmtMoney(i.total)} · {i.status === 'paid' ? 'paid' : 'awaiting payment'}</span></li>
              ))}
            </ul>
          )}
          {d.owed > 0 && <p className="small">Balance outstanding across all invoices: <strong>{fmtMoney(d.owed)}</strong></p>}
        </section>
      )}

      <footer className="report__foot small muted">Thank you for working with BeamX Solutions. Reply on any request in Hub if you have questions about this report.</footer>
    </article>
  );
}
