import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, ConfirmButton } from '@/components/forms';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { fmtDayYear, todayISO } from '@/lib/format';
import { getEntry, taskOptions } from '@/lib/time';
import { projectOptions } from '@/lib/vault';
import { removeEntry } from '../actions';
import { EntryForm } from '../parts';

export const metadata = { title: 'Edit time' };

export default async function EditTimePage({ params }: { params: Promise<{ id: string }> }) {
  const me = await staffPage();
  const id = Number((await params).id);
  const e = Number.isInteger(id) && id > 0 ? await getEntry(id) : null;
  if (!e) notFound();
  const editable = (e.user_id === me.id || me.isAdmin) && !e.invoice_id;
  const [clients, projects, tasks] = await Promise.all([clientOptions(), projectOptions(), taskOptions()]);
  return (
    <div className="narrow-form">
      <PageHead title="Edit time" crumbs={<Link href={`/team/time?week=${e.worked_on.toISOString().slice(0, 10)}`}>Time</Link>}
        sub={`${e.user_name} · ${fmtDayYear(e.worked_on)}`} />
      <div className="card">
        <div className="card__body">
          {!editable ? (
            <p className="muted">{e.invoice_id ? 'This time has been invoiced, so it can no longer be changed.' : 'Only the person who logged this, or an admin, can change it.'}</p>
          ) : (
            <>
              <EntryForm o={{ clients, projects, tasks }} today={todayISO()} entry={e} />
              <ActionForm action={removeEntry} reset={false} className="row" >
                <input type="hidden" name="id" value={e.id} />
                <ConfirmButton confirm="Delete this time entry?">Delete entry</ConfirmButton>
              </ActionForm>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
