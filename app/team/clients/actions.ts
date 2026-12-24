'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { describeChanges, logActivity } from '@/lib/activity';
import { endPreview, requireAdmin, requireStaff, startPreview } from '@/lib/auth';
import { createClient, createProject, deleteClient, getClient, getProject, moveProject, updateClient, updateProject } from '@/lib/clients';
import { fail, intOrNull, success, type FormState } from '@/lib/forms';
import { readLogo, removeLogo, setLogo } from '@/lib/logos';
import { applyTemplate, describeAdded } from '@/lib/plan-templates';
import { getRequest } from '@/lib/requests';
import { setPublicStatus } from '@/lib/status';
import { removeObjects } from '@/lib/storage';
import { firstError, v } from '@/lib/validation';

const clientSchema = z.object({
  name: v.name,
  contact_name: v.optionalText(80),
  contact_email: z.union([z.literal('').transform(() => null), v.email], { message: 'Enter a valid contact email, or leave it blank.' }),
  phone: v.optionalText(40),
  website: v.optionalUrl,
  notes: v.optionalText(5000),
});

export async function createClientAction(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const parsed = clientSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fail(firstError(parsed.error));
  const logo = await readLogo(form);
  if (logo && 'error' in logo) return fail(logo.error);
  const id = await createClient(parsed.data);
  await logActivity({ clientId: id, actorId: me.id, kind: 'client_created', summary: `${parsed.data.name} added to Hub` });
  if (logo) {
    try { await setLogo(id, logo); } catch (e) { console.error('logo upload failed', e); redirect(`/team/clients/${id}/edit?logo=failed`); }
  }
  redirect(`/team/clients/${id}`);
}

const CLIENT_FIELDS = { name: 'Name', contact_name: 'Contact name', contact_email: 'Contact email', phone: 'Phone', website: 'Website', status: 'Status', notes: 'Notes' };
const PROJECT_FIELDS = { name: 'Name', url: 'Address', hosting: 'Hosting', repo_url: 'Code repository', status: 'Status', notes: 'Notes' };

export async function updateClientAction(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const client = await getClient(Number(form.get('id')));
  if (!client) return fail('That client no longer exists.');
  const parsed = clientSchema.extend({ status: z.enum(['active', 'paused', 'archived']) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return fail(firstError(parsed.error));
  const logo = await readLogo(form);
  if (logo && 'error' in logo) return fail(logo.error);
  await updateClient(client.id, parsed.data);
  let logoNote = '';
  if (logo) {
    try { await setLogo(client.id, logo); } catch (e) { console.error('logo upload failed', e); logoNote = ' The logo could not be uploaded, so try it again.'; }
  } else if (form.get('removeLogo') === 'on') {
    await removeLogo(client.id);
  }
  // Team-only record of who changed what (notes are named, not quoted).
  const changes = describeChanges(client, parsed.data, CLIENT_FIELDS, ['notes']);
  if (logo && !logoNote) changes.fields.push('logo');
  else if (!logo && form.get('removeLogo') === 'on') changes.fields.push('logo removed');
  if (changes.fields.length) {
    await logActivity({ clientId: client.id, actorId: me.id, kind: 'client_edited', summary: `Client details changed: ${changes.fields.join(', ')}`, detail: changes.detail || null });
  }
  revalidatePath(`/team/clients/${client.id}`, 'layout');
  revalidatePath('/team/clients');
  return logoNote ? fail(`Details saved.${logoNote}`) : success(parsed.data.status === 'archived' && client.status !== 'archived'
    ? 'Saved. This client is archived, so their users can no longer sign in.'
    : 'Saved.');
}

/**
 * Deletes a client for good. Admins only, only once the client is archived, and only after typing its name.
 * Refused while it has sent, paid or void invoices (lib/clients.ts deleteClient).
 */
export async function deleteClientAction(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireAdmin();
  const client = await getClient(Number(form.get('id')));
  if (!client) return fail('That client no longer exists.');
  if (client.status !== 'archived') return fail('Archive the client first (Status → Archived, then Save). Then you can delete it.');
  if (String(form.get('confirm') ?? '').trim() !== client.name) return fail(`Type the client's name exactly as shown (${client.name}) to confirm.`);
  const result = await deleteClient(client.id);
  if ('error' in result) return fail(result.error);
  await removeObjects(result.files).catch((e) => console.error('files of a deleted client not removed', e));
  await logActivity({ clientId: null, actorId: me.id, kind: 'client_deleted', summary: `${client.name} deleted from Hub` });
  revalidatePath('/team/clients');
  redirect('/team/clients?deleted=1');
}

/** Turns a client's public status page on (with a new link) or off. */
export async function setClientPublicStatus(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const client = await getClient(Number(form.get('clientId')));
  if (!client) return fail('That client no longer exists.');
  const on = form.get('op') === 'on';
  await setPublicStatus(client.id, on);
  await logActivity({ clientId: client.id, actorId: me.id, kind: 'client_edited', summary: on ? 'Public status page turned on (new link)' : 'Public status page turned off' });
  revalidatePath(`/team/clients/${client.id}`);
  revalidatePath('/portal/status');
  return success(on ? 'Public status page is on. Share the link with the client.' : 'Public status page is off. The old link no longer works.');
}

const projectSchema = z.object({
  name: v.name,
  url: v.optionalUrl,
  hosting: v.optionalText(120),
  repo_url: v.optionalUrl,
  notes: v.optionalText(5000),
});

/**
 * Adds a project: admins only. From a client's page it is that client's; from the Projects page the client is chosen,
 * and none (an empty clientId) makes it one of BeamX's own. From the Projects page it opens the new project.
 */
export async function createProjectAction(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireAdmin();
  const clientId = intOrNull(form, 'clientId');
  const client = clientId ? await getClient(clientId) : null;
  if (clientId && !client) return fail('That client no longer exists.');
  const parsed = projectSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fail(firstError(parsed.error));
  const start = v.dueOn.safeParse(form.get('startOn') ?? '');
  if (!start.success) return fail('Pick a valid start date.');
  const id = await createProject(client?.id ?? null, parsed.data);
  // Optionally start its plan from a template.
  const templateId = intOrNull(form, 'templateId');
  const added = templateId ? await applyTemplate(id, templateId, start.data, me.id) : null;
  revalidatePath('/team/projects');
  if (client) revalidatePath(`/team/clients/${client.id}`);
  if (form.get('open') === '1') redirect(`/team/projects/${id}`);
  return success(`${parsed.data.name} added.${added ? ` ${describeAdded(added)}` : ''}`);
}

/**
 * Saves a project's details: admins only. From the project page it can also move the project to another client or to
 * BeamX's own (clientId sent, empty for BeamX); the client page's form doesn't send one, so the client stays.
 */
export async function updateProjectAction(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireAdmin();
  const project = await getProject(Number(form.get('id')));
  if (!project) return fail('That project no longer exists.');
  const parsed = projectSchema.extend({ status: z.enum(['active', 'archived']) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return fail(firstError(parsed.error));
  const newClientId = form.has('clientId') ? intOrNull(form, 'clientId') : project.client_id;
  const newClient = newClientId ? await getClient(newClientId) : null;
  if (newClientId && !newClient) return fail('That client no longer exists.');

  await updateProject(project.id, parsed.data);
  const changes = describeChanges(project, parsed.data, PROJECT_FIELDS, ['notes']);
  if (changes.fields.length) {
    await logActivity({ clientId: project.client_id, actorId: me.id, kind: 'project_edited', summary: `Project ${project.name} changed: ${changes.fields.join(', ')}`, detail: changes.detail });
  }
  let moved = '';
  if (newClientId !== project.client_id) {
    const oldName = project.client_id ? (await getClient(project.client_id))?.name ?? 'a former client' : "BeamX's own";
    const newName = newClient?.name ?? "BeamX's own";
    const out = await moveProject(project.id, newClientId);
    const summary = `Project ${parsed.data.name} moved from ${oldName} to ${newName}`;
    for (const clientId of new Set([project.client_id, newClientId])) {
      await logActivity({ clientId, actorId: me.id, kind: 'project_edited', summary });
    }
    moved = ` It now belongs to ${newName}${out.tasks ? `, with ${out.tasks} task${out.tasks === 1 ? '' : 's'}` : ''}.`
      + (out.unlinked ? ` ${out.unlinked} linked item${out.unlinked === 1 ? '' : 's'} (such as requests or Vault logins) stayed with ${oldName} and left the project.` : '');
    revalidatePath('/team/tasks');
    revalidatePath('/portal/projects');
  }
  for (const clientId of new Set([project.client_id, newClientId])) if (clientId) revalidatePath(`/team/clients/${clientId}`);
  revalidatePath(`/team/projects/${project.id}`);
  revalidatePath('/team/projects');
  return success(`Project saved.${moved}`);
}

/** Records work that did not come through a task (e.g. "Renewed SSL", "Monthly backup checked"). */
export async function logWork(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const client = await getClient(Number(form.get('clientId')));
  if (!client) return fail('That client no longer exists.');
  const summary = z.string().trim().min(3, 'Describe what was done.').max(300, 'Keep it under 300 characters.').safeParse(form.get('summary'));
  if (!summary.success) return fail(firstError(summary.error));
  const visible = form.get('visible') === 'on';
  const note = String(form.get('detail') ?? '').trim().slice(0, 300) || null;
  await logActivity({ clientId: client.id, actorId: me.id, kind: 'work_logged', summary: summary.data, detail: note, clientVisible: visible });
  revalidatePath(`/team/clients/${client.id}`);
  return success(visible ? 'Logged. The client can see it in their work log.' : 'Logged for the team only.');
}

// ---- "View as client": a read-only look at the portal as this client's team sees it ----

/** Opens the portal as the client sees it, on its overview or on one of its requests. */
export async function viewAsClient(form: FormData) {
  const me = await requireStaff();
  const client = await getClient(Number(form.get('clientId')));
  if (!client) redirect('/team/clients');
  const requestId = intOrNull(form, 'requestId');
  const req = requestId ? await getRequest(requestId) : null;
  await startPreview(me.id, client.id);
  redirect(req && req.client_id === client.id ? `/portal/requests/${req.id}` : '/portal');
}

/** Leaves the preview and goes back to the client (or the request) on the team side. */
export async function exitClientView(form: FormData) {
  await requireStaff();
  await endPreview();
  const back = String(form.get('back') ?? '');
  redirect(/^\/team\/(clients|requests)\/\d+$/.test(back) ? back : '/team/clients');
}
