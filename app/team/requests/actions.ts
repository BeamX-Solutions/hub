'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { logActivity } from '@/lib/activity';
import { readFiles, saveAttachments } from '@/lib/attachments';
import { requireStaff } from '@/lib/auth';
import { getClient, getProject } from '@/lib/clients';
import { excerpt, sendMail, type Sender } from '@/lib/email';
import { fail, intOrNull, success, type FormState } from '@/lib/forms';
import { requestStatusLabel } from '@/lib/labels';
import { userEmail } from '@/lib/notify';
import { mailClientAboutRequest } from '@/lib/replies';
import { addComment, createRequest, getRequest, setRequestStatus, updateRequestDetails } from '@/lib/requests';
import { createTask } from '@/lib/tasks';
import { firstError, v } from '@/lib/validation';

/** Staff logging a request on a client's behalf (e.g. after a phone call or WhatsApp message). */
export async function createRequestAsStaff(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const parsed = z.object({ title: v.title, body: v.body, priority: v.priority }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return fail(firstError(parsed.error));
  const clientId = intOrNull(form, 'clientId');
  const client = clientId ? await getClient(clientId) : null;
  if (!client) return fail('Choose which client this is for.');
  const att = readFiles(form);
  if ('error' in att) return fail(att.error);
  let projectId = intOrNull(form, 'projectId');
  if (projectId && (await getProject(projectId))?.client_id !== client.id) projectId = null;

  const id = await createRequest({ clientId: client.id, projectId, ...parsed.data, createdBy: me.id });
  if (att.files.length) await saveAttachments(att.files, { requestId: id, commentId: null, userId: me.id, internal: false });
  await logActivity({ clientId: client.id, actorId: me.id, kind: 'request_created', summary: `Request opened: ${parsed.data.title}`, requestId: id, clientVisible: true });
  let emailed: number | null = null;
  if (form.get('notify') === 'on') {
    emailed = await mailClientAboutRequest(client.id, id, {
      subject: `[BeamX Hub] We've logged your request: ${parsed.data.title}`,
      heading: parsed.data.title,
      lines: [`${me.name} at BeamX logged this request for ${client.name}. You can follow progress and reply in Hub.`, excerpt(parsed.data.body)].filter(Boolean),
      sender: me,
      action: { label: 'View request', path: `/portal/requests/${id}` },
    });
  }
  redirect(`/team/requests/${id}${emailed === null ? '' : `?emailed=${emailed}`}`);
}

export async function teamComment(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const req = await getRequest(Number(form.get('requestId')));
  if (!req) return fail('That request no longer exists.');
  const body = v.comment.safeParse(form.get('body'));
  if (!body.success) return fail(firstError(body.error));
  const internal = form.get('internal') === 'on';
  const att = readFiles(form);
  if ('error' in att) return fail(att.error);
  const commentId = await addComment({ requestId: req.id, authorId: me.id, body: body.data, internal });
  // Files on an internal note are team-only, like the note.
  const failedFiles = att.files.length ? await saveAttachments(att.files, { requestId: req.id, commentId, userId: me.id, internal }) : 0;

  // Optionally move the request on in the same step ("Reply and mark as waiting on client", etc.).
  const next = v.requestStatus.safeParse(form.get('status'));
  if (next.success && next.data !== req.status) await changeStatus(req.id, req.client_id, req.title, next.data, me, !internal);

  let emailed = 0;
  if (!internal) {
    emailed = await mailClientAboutRequest(req.client_id, req.id, {
      subject: `[BeamX Hub] New reply on: ${req.title}`,
      heading: `${me.name} replied`,
      lines: [excerpt(body.data)],
      sender: me,
      action: { label: 'Open the conversation', path: `/portal/requests/${req.id}` },
    });
  }
  revalidatePath(`/team/requests/${req.id}`);
  const done = internal ? 'Internal note added. The client cannot see it.'
    : emailed ? 'Reply sent to the client.'
    : `Reply saved, but nobody was emailed: ${req.client_name} has no one in the portal yet. Invite someone from the client's page.`;
  return success(failedFiles ? `${done} But ${failedFiles} file${failedFiles > 1 ? 's' : ''} could not be uploaded. Try attaching again.` : done);
}

async function changeStatus(id: number, clientId: number, title: string, status: z.infer<typeof v.requestStatus>, actor: Sender & { id: number }, quiet: boolean) {
  await setRequestStatus(id, status);
  await logActivity({
    clientId, actorId: actor.id, kind: 'request_status', requestId: id, clientVisible: true,
    summary: `${title}: marked ${requestStatusLabel[status].toLowerCase()}`,
  });
  // A reply already emails the client, so only email for a bare status change.
  if (!quiet) {
    await mailClientAboutRequest(clientId, id, {
      subject: `[BeamX Hub] ${title}: ${requestStatusLabel[status]}`,
      heading: title,
      lines: [`This request is now: ${requestStatusLabel[status]}.`],
      sender: actor,
      action: { label: 'View request', path: `/portal/requests/${id}` },
    }, false);
  }
}

export async function setStatus(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const req = await getRequest(Number(form.get('requestId')));
  if (!req) return fail('That request no longer exists.');
  const status = v.requestStatus.safeParse(form.get('status'));
  if (!status.success) return fail(firstError(status.error));
  if (status.data !== req.status) await changeStatus(req.id, req.client_id, req.title, status.data, me, false);
  revalidatePath(`/team/requests/${req.id}`);
  return success('Status updated.');
}

export async function updateDetails(_prev: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const req = await getRequest(Number(form.get('requestId')));
  if (!req) return fail('That request no longer exists.');
  const priority = v.priority.safeParse(form.get('priority'));
  if (!priority.success) return fail(firstError(priority.error));
  let projectId = intOrNull(form, 'projectId');
  if (projectId && (await getProject(projectId))?.client_id !== req.client_id) projectId = null;
  await updateRequestDetails(req.id, { priority: priority.data, projectId });
  revalidatePath(`/team/requests/${req.id}`);
  return success('Saved.');
}

/** Turns (part of) a request into a task on the board. Accepts a new request automatically. */
export async function taskFromRequest(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const req = await getRequest(Number(form.get('requestId')));
  if (!req) return fail('That request no longer exists.');
  const parsed = z.object({ title: v.title, dueOn: v.dueOn }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return fail(firstError(parsed.error));
  const assigneeId = intOrNull(form, 'assigneeId');

  const taskId = await createTask({
    title: parsed.data.title, description: '', status: 'todo', priority: req.priority, assigneeIds: assigneeId ? [assigneeId] : [],
    clientId: req.client_id, requestId: req.id, projectId: req.project_id, milestoneId: null, dueOn: parsed.data.dueOn, showToClient: true, createdBy: me.id,
  });
  if (req.status === 'new') await changeStatus(req.id, req.client_id, req.title, 'accepted', me, false);
  if (assigneeId && assigneeId !== me.id) {
    await sendMail({
      to: (await userEmail(assigneeId)) ?? [],
      subject: `[BeamX Hub] Assigned to you: ${parsed.data.title}`,
      heading: parsed.data.title,
      lines: [`${me.name} assigned you a task for ${req.client_name}.`],
      action: { label: 'Open task', path: `/team/tasks/${taskId}` },
    });
  }
  revalidatePath(`/team/requests/${req.id}`);
  return success('Task added to the board.');
}
