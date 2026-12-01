'use server';
// Every action here works only on the signed-in client's own data: ids from the form are always
// checked against session.clientId before anything is read or written.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { logActivity } from '@/lib/activity';
import { readFiles, saveAttachments } from '@/lib/attachments';
import { requireClient } from '@/lib/auth';
import { getProject } from '@/lib/clients';
import { excerpt, sendMail } from '@/lib/email';
import { fail, intOrNull, success, type FormState } from '@/lib/forms';
import { staffEmails } from '@/lib/notify';
import { addComment, createRequest, getRequestForClient, setRequestStatus } from '@/lib/requests';
import { createUser, getUser, getUserByEmail, setActive, type User } from '@/lib/users';
import { firstError, v } from '@/lib/validation';
import { sendInvite } from '@/lib/invites';

export async function submitRequest(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireClient();
  const parsed = z.object({ title: v.title, body: v.body, priority: v.priority }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return fail(firstError(parsed.error));
  const att = readFiles(form);
  if ('error' in att) return fail(att.error);
  let projectId = intOrNull(form, 'projectId');
  if (projectId && (await getProject(projectId))?.client_id !== me.clientId) projectId = null;

  const id = await createRequest({ clientId: me.clientId, projectId, ...parsed.data, createdBy: me.id });
  if (att.files.length) await saveAttachments(att.files, { requestId: id, commentId: null, userId: me.id, internal: false });
  await logActivity({ clientId: me.clientId, actorId: me.id, kind: 'request_created', summary: `Request opened: ${parsed.data.title}`, requestId: id, clientVisible: true });
  await sendMail({
    to: await staffEmails(),
    subject: `[BeamX Hub] ${parsed.data.priority === 'urgent' ? 'URGENT ' : ''}New request from ${me.clientName}: ${parsed.data.title}`,
    heading: parsed.data.title,
    lines: [`${me.name} (${me.clientName}) opened a new ${parsed.data.priority} priority request.`, excerpt(parsed.data.body)].filter(Boolean),
    action: { label: 'Open in Hub', path: `/team/requests/${id}` },
  });
  redirect(`/portal/requests/${id}?new=1`);
}

export async function clientComment(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireClient();
  const req = await getRequestForClient(Number(form.get('requestId')), me.clientId);
  if (!req) return fail('That request could not be found.');
  const body = v.comment.safeParse(form.get('body'));
  if (!body.success) return fail(firstError(body.error));
  const att = readFiles(form);
  if ('error' in att) return fail(att.error);
  const commentId = await addComment({ requestId: req.id, authorId: me.id, body: body.data, internal: false });
  const failedFiles = att.files.length ? await saveAttachments(att.files, { requestId: req.id, commentId, userId: me.id, internal: false }) : 0;

  // If we were waiting on the client, their reply hands it back to the team.
  // A reply on a closed request reopens it, so it is not missed.
  const reopen = req.status === 'awaiting_client' || req.status === 'done' || req.status === 'declined';
  if (reopen) {
    await setRequestStatus(req.id, 'in_progress');
    await logActivity({
      clientId: me.clientId, actorId: me.id, kind: 'request_status', requestId: req.id, clientVisible: true,
      summary: `${req.title}: ${req.status === 'awaiting_client' ? 'client replied' : 'reopened by client'}`,
    });
  }
  await sendMail({
    to: await staffEmails(),
    subject: `[BeamX Hub] ${me.clientName} replied: ${req.title}`,
    heading: `${me.name} replied`,
    lines: [excerpt(body.data), reopen && req.status !== 'awaiting_client' ? 'This reopened a closed request.' : ''].filter(Boolean),
    action: { label: 'Open in Hub', path: `/team/requests/${req.id}` },
  });
  revalidatePath(`/portal/requests/${req.id}`);
  return success(failedFiles ? `Sent, but ${failedFiles} file${failedFiles > 1 ? 's' : ''} could not be uploaded. Please try attaching again.` : 'Sent. The BeamX team has been notified.');
}

// ---- Client admins managing their own colleagues ----

async function requireClientAdmin() {
  const me = await requireClient();
  if (me.role !== 'client_admin') throw new Error('Client admins only');
  return me;
}

/** A user at the same client, or null. */
async function colleague(id: number, clientId: number): Promise<User | null> {
  const u = await getUser(id);
  return u && u.kind === 'client' && u.client_id === clientId ? u : null;
}

export async function inviteColleague(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireClientAdmin();
  const name = v.name.safeParse(form.get('name'));
  if (!name.success) return fail(firstError(name.error));
  const email = v.email.safeParse(form.get('email'));
  if (!email.success) return fail(firstError(email.error));
  const role = form.get('role') === 'client_admin' ? 'client_admin' : 'client_member';
  if (await getUserByEmail(email.data)) return fail(`${email.data} already has a Hub account. Ask BeamX if they need to be moved.`);
  const user = await createUser({ email: email.data, name: name.data, kind: 'client', role, clientId: me.clientId });
  await sendInvite(user, me.name);
  revalidatePath('/portal/team');
  return success(`Invite sent to ${user.email}.`);
}

export async function manageColleague(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireClientAdmin();
  const target = await colleague(Number(form.get('id')), me.clientId);
  if (!target) return fail('That person could not be found.');
  if (target.id === me.id) return fail('You cannot change your own access here.');
  const op = String(form.get('op'));
  switch (op) {
    case 'invite':
      if (target.has_password) return fail(`${target.name} has already set up their account. They can use "Forgot your password?" on the sign-in page.`);
      await sendInvite(target, me.name);
      break;
    case 'pause':
      await setActive(target.id, false);
      break;
    case 'activate':
      await setActive(target.id, true);
      break;
    default:
      return fail('Unknown change.');
  }
  revalidatePath('/portal/team');
  return success(op === 'invite' ? `Invite resent to ${target.email}.` : op === 'pause' ? `${target.name} can no longer sign in.` : `${target.name} can sign in again.`);
}
