import { fmtDayYear } from '@/lib/format';
import type { ClientPlan } from '@/lib/milestones';

type M = ClientPlan['milestones'][number];
export const clientState = (m: M) => (m.completed_at ? 'done' : m.started ? 'in_progress' : 'not_started');
const label = { done: 'Done', in_progress: 'In progress', not_started: 'Coming up' } as const;
const tone = { done: 'green', in_progress: 'amber', not_started: 'grey' } as const;

/** A project's plan as the client sees it: each milestone's name, description, state and date. No tasks or people. */
export function ClientPlanTimeline({ plan }: { plan: ClientPlan }) {
  return (
    <ol className="plan">
      {plan.milestones.map((m, i) => {
        const s = clientState(m);
        return (
          <li key={m.id} className={`plan__item plan__item--${s}`}>
            <div className="plan__head">
              <span className="plan__n" aria-hidden="true">{s === 'done' ? '✓' : i + 1}</span>
              <div className="grow">
                <div className="row">
                  <strong>{m.name}</strong>
                  <span className={`badge badge--${tone[s]}`}>{label[s]}</span>
                </div>
                {m.description && <p className="small muted pre" style={{ marginTop: 4 }}>{m.description}</p>}
              </div>
              <span className="small muted nowrap">
                {m.completed_at ? `Finished ${fmtDayYear(m.completed_at)}` : m.due_on ? `Target ${fmtDayYear(m.due_on)}` : ''}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
