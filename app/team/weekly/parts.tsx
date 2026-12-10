import { DocEditor } from '@/components/DocEditor';
import { ActionForm, SubmitButton } from '@/components/forms';
import { saveReport } from './actions';

export const TEMPLATE = `## Tasks

### Project or client
- What you finished, in a sentence or two

## Backlog
- What's next
`;

/** New report or edit. A new one picks its week; an edit keeps it. */
export function ReportForm({ id, week, body, fromHub }: { id?: number; week?: string; body: string; fromHub?: boolean }) {
  return (
    <ActionForm action={saveReport} reset={false}>
      {id ? <input type="hidden" name="id" value={id} /> : (
        <div className="field" style={{ maxWidth: 260 }}>
          <label htmlFor="week">Week</label>
          <input id="week" name="week" type="date" required defaultValue={week} />
          <span className="hint">Any day in the week works: it is saved as that week&rsquo;s Monday.</span>
        </div>
      )}
      <div className="field">
        <label htmlFor="body">Report</label>
        {fromHub && <span className="hint"><strong>Hub started this from your tasks and work log since last Monday.</strong> Add anything else you did, then save.</span>}
        <DocEditor id="body" name="body" defaultValue={body} label="Report" placeholder="Write your report, or paste it from Word or Google Docs." />
        <span className="hint">
          Pasting from Word or Google Docs keeps your headings and lists. Put next steps under a <strong>Backlog</strong> heading
          and Hub offers to turn them into tasks.{id && ' Saving checks the report again, replacing any suggestions you haven’t dealt with yet.'}
        </span>
      </div>
      <div><SubmitButton pending="Saving…">{id ? 'Save changes' : 'Save report'}</SubmitButton></div>
    </ActionForm>
  );
}
