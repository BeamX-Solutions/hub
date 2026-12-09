'use client';
import Link from 'next/link';
import { useActionState, useEffect, useRef } from 'react';
import { SubmitButton } from '@/components/forms';
import { IconAlert, IconCheck } from '@/components/icons';
import { importLogins, type ImportState } from './actions';

const yes = <span className="import-yes" aria-label="yes">●</span>;

export function ImportForm() {
  // React empties a form's fields after each submit, the file box included. The chosen file is kept here and
  // put back, so "Add" sends the file that was checked. (The form keeps the server action itself, so it also
  // works without JavaScript.)
  const [state, action] = useActionState(importLogins, {} as ImportState);
  const input = useRef<HTMLInputElement>(null);
  const file = useRef<File | null>(null);
  useEffect(() => {
    const el = input.current;
    if (!el || !file.current || el.files?.length) return;
    const dt = new DataTransfer();
    dt.items.add(file.current);
    el.files = dt.files;
  }, [state]);
  const p = state.preview;
  const fresh = p?.rows.filter((r) => r.status === 'new') ?? [];
  const others = p?.rows.filter((r) => r.status !== 'new') ?? [];
  return (
    <form action={action} className="stack">
      <div className="card">
        <div className="card__body stack">
          <div className="field">
            <label htmlFor="file">Spreadsheet (.xlsx or .csv, up to 2 MB)</label>
            <input id="file" name="file" type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              ref={input} required onChange={(e) => { file.current = e.currentTarget.files?.[0] ?? null; }} />
          </div>
          <div className="row">
            <SubmitButton name="mode" value="check" pending="Reading…">Check the file</SubmitButton>
            {fresh.length > 0 && (
              <SubmitButton className="btn btn--ghost" name="mode" value="import" pending="Adding…"
                confirm={`Add ${fresh.length} login${fresh.length === 1 ? '' : 's'} to the vault?`}>
                Add {fresh.length} login{fresh.length === 1 ? '' : 's'}
              </SubmitButton>
            )}
          </div>
          {state.error && <p className="notice notice--error" role="alert"><IconAlert /><span>{state.error}</span></p>}
          {state.ok && (
            <div className="notice" role="status"><IconCheck />
              <div className="notice__text">{state.ok} <Link href="/team/vault">Open the vault</Link>. Now delete the spreadsheet from your computer and any shared drive.</div>
            </div>
          )}
        </div>
      </div>

      {p && (
        <div className="card">
          <div className="card__head"><h2>{fresh.length} to add{others.length ? `, ${others.length} left out` : ''}</h2></div>
          <div className="card__body stack">
            <p className="small muted" style={{ margin: 0 }}>
              Columns read: {p.columns.join(', ') || 'none'}.
              {p.unknownColumns.length > 0 && <> Kept in each login&rsquo;s notes: {p.unknownColumns.join(', ')}.</>}
              {' '}Passwords aren&rsquo;t shown here; a dot means the row has one.
            </p>
          </div>
          <div className="table-wrap">
            <table className="table import-table">
              <thead>
                <tr><th>Row</th><th>Name</th><th>Client</th><th>Category</th><th>Username</th><th>Password</th><th>2FA</th><th>Notes</th><th></th></tr>
              </thead>
              <tbody>
                {[...fresh, ...others].map((r) => (
                  <tr key={`${r.sheet}-${r.line}`} className={r.status === 'new' ? undefined : 'import-table__out'}>
                    <td className="small faint">{r.sheet} {r.line}</td>
                    <td>{r.label || <span className="faint">—</span>}{r.url && <div className="small faint">{r.url}</div>}</td>
                    <td>
                      {r.clientName ?? 'BeamX'}{r.projectName && <div className="small faint">{r.projectName}</div>}
                      {r.clientGiven && <div className="small warn-text">No client called &ldquo;{r.clientGiven}&rdquo;: saved as BeamX&rsquo;s</div>}
                    </td>
                    <td>{r.categoryName}</td>
                    <td>{r.username ?? <span className="faint">—</span>}</td>
                    <td>{r.hasPassword && yes}</td>
                    <td>{r.hasTotp && yes}</td>
                    <td>{r.hasNotes && yes}</td>
                    <td className="small">{r.status === 'new' ? 'New' : r.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </form>
  );
}
