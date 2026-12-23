import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, ConfirmButton, QuickForm, SubmitButton } from '@/components/forms';
import { Markdown } from '@/components/Markdown';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { fmtDateTime, fmtDay, timeAgo } from '@/lib/format';
import { PRIORITIES, priorityLabel } from '@/lib/labels';
import { planOptions, type PlanOption } from '@/lib/milestones';
import { aiOn } from '@/lib/report-ai';
import { listStaff } from '@/lib/users';
import { getReport, listSuggestions, weekLabel, type Suggestion } from '@/lib/weekly';
import { teamWorkload, tooFull } from '@/lib/workload';
import { addReportTask, applyAllSuggestions, checkReport, decideSuggestion, deleteReportAction, suggestActions } from '../actions';

export const metadata = { title: 'Weekly report' };
// Asking Claude for suggestions can take a while on a long report.
export const maxDuration = 120;

const KIND: Record<Suggestion['kind'], string> = { create_task: 'New task', complete_task: 'Mark done', log_work: 'Work log', complete_milestone: 'Milestone done' };
const BADGE: Record<Suggestion['kind'], string> = { create_task: 'badge--blue', complete_task: 'badge--green', log_work: 'badge--violet', complete_milestone: 'badge--green' };
const dateValue = (d: Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : '');

type Opt = { id: number; name: string };

/** The "Project" picker: a project, or one of its milestones ("p:<id>" / "m:<id>"). */
function PlanSelect({ plans, value, id }: { plans: PlanOption[]; value: string; id?: string }) {
  return (
    <select name="plan" defaultValue={value} aria-label="Project" id={id}>
      <option value="">No project</option>
      {plans.map((p) => (
        <optgroup key={p.project_id} label={`${p.client_name ?? 'BeamX'} · ${p.project_name}`}>
          <option value={`p:${p.project_id}`}>{p.project_name} (no milestone)</option>
          {p.milestones.map((m) => <option key={m.id} value={`m:${m.id}`}>{p.project_name} → {m.name}{m.done ? ' (done)' : ''}</option>)}
        </optgroup>
      ))}
    </select>
  );
}

function Pending({ s, clients, staff, plans }: { s: Suggestion; clients: Opt[]; staff: Opt[]; plans: PlanOption[] }) {
  const applyLabel = { complete_task: 'Mark done', log_work: 'Add to work log', create_task: 'Create task', complete_milestone: 'Mark milestone done' }[s.kind];
  const buttons = (
    <div className="row">
      <SubmitButton className="btn btn--sm" name="op" value="apply" pending="Applying…">{applyLabel}</SubmitButton>
      <SubmitButton className="btn btn--ghost btn--sm" name="op" value="dismiss">Dismiss</SubmitButton>
    </div>
  );
  return (
    <li className="suggestion">
      <ActionForm action={decideSuggestion} reset={false} className="form form--tight">
        <input type="hidden" name="sid" value={s.id} />
        <div className="row row--between">
          <span className={`badge ${BADGE[s.kind]}`}>{KIND[s.kind]}</span>
          {s.client_name && s.kind === 'complete_task' && <span className="small faint">{s.client_name}</span>}
        </div>
        {s.kind === 'complete_milestone' ? (
          <div>
            <Link href={`/team/projects/${s.project_id}#milestone-${s.milestone_id}`} className="item-title">{s.project_name} → {s.milestone_name ?? s.title}</Link>
            {s.milestone_done && <span className="small faint"> (already done)</span>}
          </div>
        ) : s.kind === 'complete_task' ? (
          <div>
            <Link href={`/team/tasks/${s.task_id}`} className="item-title">{s.task_title ?? s.title}</Link>
            {s.task_status === 'done' && <span className="small faint"> (already done)</span>}
          </div>
        ) : (
          <>
            <input name="title" defaultValue={s.title} required maxLength={160} aria-label="Title" />
            <div className="fields2">
              <select name="clientId" defaultValue={s.client_id ?? ''} aria-label="Client">
                <option value="">{s.kind === 'log_work' ? 'Choose a client' : 'Internal (no client)'}</option>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              {s.kind === 'create_task' ? (
                <select name="assigneeId" defaultValue={s.assignee_id ?? ''} aria-label="Assign to">
                  <option value="">Unassigned</option>
                  {staff.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              ) : (
                <label className="check small">
                  <input type="hidden" name="visibility" value="1" />
                  <input type="checkbox" name="showToClient" defaultChecked /> The client sees this
                </label>
              )}
            </div>
            {s.kind === 'create_task' && s.assignee_reason && <p className="small faint">Suggested person: {s.assignee_reason}</p>}
            {s.kind === 'create_task' && plans.length > 0 && (
              <PlanSelect plans={plans} value={s.milestone_id ? `m:${s.milestone_id}` : s.project_id ? `p:${s.project_id}` : ''} />
            )}
            {s.kind === 'create_task' && (
              <div className="fields2">
                <input type="date" name="dueOn" defaultValue={dateValue(s.due_on)} aria-label="Due date" />
                <select name="priority" defaultValue={s.priority} aria-label="Priority">
                  {PRIORITIES.map((p) => <option key={p} value={p}>{priorityLabel[p]}</option>)}
                </select>
              </div>
            )}
            {s.detail && s.kind === 'create_task' && <p className="small muted">{s.detail}</p>}
          </>
        )}
        {s.reason && <p className="small faint suggestion__reason">From the report: &ldquo;{s.reason}&rdquo;</p>}
        {buttons}
      </ActionForm>
    </li>
  );
}

function Decided({ s }: { s: Suggestion }) {
  const what = s.status === 'dismissed' ? 'Dismissed'
    : s.kind === 'create_task' ? 'Task created' : s.kind === 'complete_task' ? 'Marked done' : s.kind === 'complete_milestone' ? 'Milestone marked done' : 'Logged';
  const target = s.kind === 'create_task' && s.result_task_id ? `/team/tasks/${s.result_task_id}`
    : s.kind === 'complete_milestone' && s.project_id ? `/team/projects/${s.project_id}`
    : s.kind === 'complete_task' && s.task_id ? `/team/tasks/${s.task_id}`
    : s.kind === 'log_work' && s.client_id ? `/team/clients/${s.client_id}` : null;
  return (
    <li className={s.status === 'dismissed' ? 'faint' : undefined}>
      <div>{target && s.status === 'applied' ? <Link href={target}>{s.title}</Link> : s.title}</div>
      <div className="meta">
        <span>{what}</span>
        {s.client_name && <span>{s.client_name}</span>}
        {s.project_name && <span>{s.project_name}{s.milestone_name ? ` → ${s.milestone_name}` : ''}</span>}
        {s.kind === 'create_task' && s.assignee_name && <span>{s.assignee_name}</span>}
        {s.kind === 'create_task' && s.due_on && <span>due {fmtDay(s.due_on)}</span>}
        {s.decided_at && <span>{timeAgo(s.decided_at)}{s.decided_by_name ? ` by ${s.decided_by_name}` : ''}</span>}
      </div>
    </li>
  );
}

export default async function WeeklyReportView({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; found?: string; did?: string; n?: string }>;
}) {
  const me = await staffPage();
  const id = Number((await params).id);
  const r = Number.isInteger(id) && id > 0 ? await getReport(id) : null;
  if (!r) notFound();
  const { saved, found, did, n } = await searchParams;
  const count = Math.max(0, Math.min(99, Number(n) || 0));
  const foundCount = Math.max(0, Math.min(99, Number(found) || 0));
  const foundText = (k: number) => (k ? `Hub found ${k} possible update${k === 1 ? '' : 's'} in it: check them on the right.` : '');
  const didText: Record<string, string> = {
    created: 'Task created and added to the board.', done: 'Task marked as done.', logged: 'Added to the client’s work log.',
    milestone: 'Milestone marked as done.',
    dismissed: 'Suggestion dismissed.', stale: 'That suggestion had already been dealt with.',
    all: `Applied ${count} suggestion${count === 1 ? '' : 's'}.`,
    checked: count ? foundText(count) : 'Hub found nothing new to add from this report.',
  };
  const mine = r.user_id === me.id;
  const manage = mine || me.isAdmin;
  const [suggestions, clients, staff, plans, workload] = await Promise.all([listSuggestions(r.id), clientOptions(), listStaff(), planOptions(), teamWorkload()]);
  const activeStaff = staff.filter((u) => u.active).map((u) => ({ id: u.id, name: u.name }));
  const pending = suggestions.filter((s) => s.status === 'pending');
  const decided = suggestions.filter((s) => s.status !== 'pending');
  const ai = aiOn();
  // Both checks replace what is still pending, so ask first when there is something to lose.
  const replaceAsk = pending.length ? `Replace the ${pending.length} suggestion${pending.length === 1 ? '' : 's'} you haven’t dealt with yet?` : undefined;

  return (
    <>
      <PageHead title={`${r.author_name}: ${weekLabel(r.week_of)}`} crumbs={<Link href="/team/weekly">Weekly reports</Link>}
        sub={`Written ${fmtDateTime(r.created_at)}${+new Date(r.updated_at) - +new Date(r.created_at) > 60_000 ? ` · edited ${timeAgo(r.updated_at)}` : ''}`}>
        {mine && <Link href={`/team/weekly/${r.id}/edit`} className="btn btn--ghost">Edit</Link>}
      </PageHead>
      {did && didText[did] && <p className="notice" role="status" style={{ marginBottom: 14 }}>{didText[did]}</p>}
      {saved && <p className="notice" role="status" style={{ marginBottom: 14 }}>Report saved. {foundText(foundCount) || (manage && ai && !r.suggested_at ? 'Next: ask Claude what to update in Hub.' : '')}</p>}

      <div className="grid2 weekly-grid">
        <article className="doc-page doc-text"><Markdown text={r.body} titles={new Map()} /></article>

        <div className="stack">
          <div className="card">
            <div className="card__head">
              <h2>Updates for Hub</h2>
              {pending.length > 0 && <span className="small faint">{pending.length} to check</span>}
            </div>
            <div className="card__body stack">
              {!manage ? (
                <p className="small muted">{r.author_name} or an admin can turn this report into tasks.</p>
              ) : (
                <>
                  <p className="small muted">
                    When the report is saved, Hub reads its <strong>Backlog</strong> and <strong>Tasks</strong> sections.
                    New backlog items become tasks to create (under the project and milestone they belong to), finished work that
                    matches an open task can be marked done, and so can a milestone whose work is finished.
                    Nothing changes until you apply it.
                  </p>
                  <div className="row">
                    <QuickForm action={checkReport}>
                      <input type="hidden" name="id" value={r.id} />
                      <SubmitButton className="btn btn--ghost btn--sm" pending="Checking…" confirm={replaceAsk}>Check the report again</SubmitButton>
                    </QuickForm>
                    {ai && (
                      <ActionForm action={suggestActions} reset={false} className="row">
                        <input type="hidden" name="id" value={r.id} />
                        <SubmitButton className="btn btn--ghost btn--sm" pending="Claude is reading the report…" confirm={replaceAsk}>{r.suggested_at ? 'Suggest again with Claude' : 'Suggest updates with Claude'}</SubmitButton>
                      </ActionForm>
                    )}
                  </div>
                  {ai && (
                    <p className="small faint">
                      {r.suggested_at
                        ? `Claude read this report ${timeAgo(r.suggested_at)}. `
                        : 'Claude reads the whole report, matches clients and dates, and suggests work to log too. '}
                      Either check replaces the suggestions you haven&rsquo;t dealt with yet.
                    </p>
                  )}
                </>
              )}
            </div>
            {pending.length > 0 && (
              <>
                <ul className="list suggestions">
                  {pending.map((s) => manage
                    ? <Pending key={s.id} s={s} clients={clients} staff={activeStaff} plans={plans} />
                    : <li key={s.id}><span className={`badge ${BADGE[s.kind]}`}>{KIND[s.kind]}</span> {s.title}</li>)}
                </ul>
                {manage && pending.length > 1 && (
                  <div className="card__body">
                    <ActionForm action={applyAllSuggestions} reset={false} className="row">
                      <input type="hidden" name="id" value={r.id} />
                      <SubmitButton className="btn btn--ghost btn--sm" pending="Applying…" confirm={`Apply all ${pending.length} without reviewing each one?`}>Apply all {pending.length} as suggested</SubmitButton>
                    </ActionForm>
                  </div>
                )}
              </>
            )}
          </div>

          {manage && (
            <div className="card">
              <div className="card__body">
                <details className="disclosure">
                  <summary><span className="btn btn--ghost btn--sm">Add a task from this report</span></summary>
                  <ActionForm action={addReportTask} reset={false} className="form form--tight">
                    <input type="hidden" name="id" value={r.id} />
                    <input name="title" required minLength={3} maxLength={160} placeholder="What needs doing" aria-label="Title" />
                    <div className="fields2">
                      <select name="clientId" defaultValue="" aria-label="Client">
                        <option value="">Internal (no client)</option>
                        {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                      <select name="assigneeId" defaultValue={activeStaff.some((u) => u.id === r.user_id) ? r.user_id : ''} aria-label="Assign to">
                        <option value="">Unassigned</option>
                        {activeStaff.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                      </select>
                    </div>
                    {plans.length > 0 && <PlanSelect plans={plans} value="" />}
                    <div className="fields2">
                      <input type="date" name="dueOn" aria-label="Due date" />
                      <select name="priority" defaultValue="normal" aria-label="Priority">
                        {PRIORITIES.map((p) => <option key={p} value={p}>{priorityLabel[p]}</option>)}
                      </select>
                    </div>
                    <textarea name="detail" rows={3} maxLength={4000} placeholder="Details (optional)" aria-label="Details" />
                    <label className="check small">
                      <input type="checkbox" name="showToClient" defaultChecked /> When done, show it in the client&rsquo;s work log
                    </label>
                    <div><SubmitButton className="btn btn--sm" pending="Adding…">Add task</SubmitButton></div>
                  </ActionForm>
                </details>
              </div>
            </div>
          )}

          {manage && workload.length > 0 && (
            <div className="card">
              <div className="card__head"><h2>The team&rsquo;s next 7 days</h2><span className="small faint">free of {workload[0].capacity} h</span></div>
              <div className="table-wrap">
                <table className="table workload">
                  <thead><tr><th>Who</th><th className="num">Open tasks</th><th className="num">Due</th><th className="num">Meetings</th><th className="num">Away</th><th className="num">Free</th></tr></thead>
                  <tbody>
                    {workload.map((l) => (
                      <tr key={l.id} className={tooFull(l) ? 'is-full' : undefined}>
                        <td>{l.name}</td><td className="num">{l.openTasks}</td><td className="num">{l.dueSoon}</td>
                        <td className="num">{l.meetingHours} h</td><td className="num">{l.daysAway ? `${l.daysAway} d` : '–'}</td>
                        <td className="num"><strong>{l.freeHours} h</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="small muted" style={{ padding: '8px 16px 12px' }}>Meetings come from Hub events and people&rsquo;s own calendars (09:00–17:00 on weekdays). When the person Hub would suggest for a new task is away 3 days or more, or has less than a day free, it suggests someone freer.</p>
            </div>
          )}

          {decided.length > 0 && (
            <div className="card">
              <div className="card__head"><h2>Done from this report</h2><span className="small faint">{decided.filter((s) => s.status === 'applied').length} applied</span></div>
              <ul className="list">{decided.map((s) => <Decided key={s.id} s={s} />)}</ul>
            </div>
          )}

          {manage && (
            <div className="card">
              <div className="card__body">
                <ActionForm action={deleteReportAction} reset={false} className="row">
                  <input type="hidden" name="id" value={r.id} />
                  <ConfirmButton confirm="Delete this report? Tasks already created from it stay.">Delete report</ConfirmButton>
                </ActionForm>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
