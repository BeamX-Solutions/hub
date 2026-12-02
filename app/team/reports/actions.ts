'use server';
import { revalidatePath } from 'next/cache';
import { requireStaff } from '@/lib/auth';
import { getClient } from '@/lib/clients';
import { sendMail } from '@/lib/email';
import { fail, success, type FormState } from '@/lib/forms';
import { clientEmails } from '@/lib/notify';
import { isReportMonth, markEmailed, monthLabel, reportMeta, saveNote, setPublished } from '@/lib/reports';

async function target(form: FormData) {
  const month = String(form.get('month') ?? '');
  const client = await getClient(Number(form.get('clientId')));
  return client && isReportMonth(month) ? { client, month } : null;
}

/** Saves the note shown at the top of the report. Publishing can happen in the same step. */
export async function saveReport(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const t = await target(form);
  if (!t) return fail('That report could not be found.');
  const note = String(form.get('note') ?? '').trim().slice(0, 3000) || null;
  await saveNote(t.client.id, t.month, note);
  const path = `/team/reports/${t.client.id}/${t.month}`;

  if (form.get('publish')) {
    const already = (await reportMeta(t.client.id, t.month)).published_at;
    await setPublished(t.client.id, t.month, me.id);
    const to = await clientEmails(t.client.id);
    const firstTime = await markEmailed(t.client.id, t.month);
    if (firstTime) {
      await sendMail({
        to,
        subject: `[BeamX Hub] Your ${monthLabel(t.month)} report is ready`,
        heading: `${monthLabel(t.month)} report`,
        lines: [`Your monthly report from BeamX Solutions for ${t.client.name} is ready: the work we did, requests and what's coming up.`],
        action: { label: 'Read the report', path: `/portal/reports/${t.month}` },
      });
    }
    revalidatePath(path);
    revalidatePath('/team/reports');
    return success(already ? 'Saved. The client sees the updated report.'
      : !firstTime ? `Published again. ${t.client.name} was already emailed about this report, so no new email.`
      : to.length ? `Published. ${to.length === 1 ? to[0] : `${to.length} people at ${t.client.name}`} will get an email.` : `Published to ${t.client.name}'s portal. Nobody there has an email on file.`);
  }
  revalidatePath(path);
  return success('Note saved.');
}

export async function unpublishReport(_prev: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const t = await target(form);
  if (!t) return fail('That report could not be found.');
  await setPublished(t.client.id, t.month, null);
  revalidatePath(`/team/reports/${t.client.id}/${t.month}`);
  revalidatePath('/team/reports');
  return success("Unpublished. It's no longer in the client's portal.");
}
