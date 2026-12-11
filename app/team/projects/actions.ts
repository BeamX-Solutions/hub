'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { logActivity } from '@/lib/activity';
import { requireStaff } from '@/lib/auth';
import { sendMail } from '@/lib/email';
import { fmtDayYear } from '@/lib/format';
import { clientEmails } from '@/lib/notify';
import { getProject } from '@/lib/clients';
import { fail, intOrNull, success, type FormState } from '@/lib/forms';
import {
  createMilestone, deleteMilestone, getMilestone, listMilestones, moveMilestone, setMilestoneDone, updateMilestone, type MilestoneFields,
} from '@/lib/milestones';
import { applyTemplate, deleteTemplate, describeAdded, getTemplate, renameTemplate, saveTemplate } from '@/lib/plan-templates';
import { firstError, v } from '@/lib/validation';

// A project's plan: its milestones. Every action is for staff only.

const milestoneSchema = z.object({
  name: z.string().trim().min(1, 'Name the milestone, e.g. Design.').max(80, 'Keep the name under 80 characters.'),
  description: z.string().trim().max(1000, 'Keep the description under 1,000 characters.').optional().transform((s) => s ?? ''),
  dueOn: v.dueOn,
});

function readMilestone(form: FormData): MilestoneFields | string {
  const parsed = milestoneSchema.safeParse(Object.fromEntries(form));
  return parsed.success ? { ...parsed.data, showToClient: form.get('showToClient') === 'on' } : firstError(parsed.error);
}

/** The milestone named in the form, if it is on a project that still exists. */
async function milestoneFrom(form: FormData) {
  const m = await getMilestone(Number(form.get('id')));
  const project = m && (await getProject(m.project_id));
  return m && project ? { m, project } : null;
}

const refresh = (projectId: number, clientId: number) => {
  revalidatePath(`/team/projects/${projectId}`);
  revalidatePath(`/team/clients/${clientId}`);
};

export async function createMilestoneAction(_prev: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const project = await getProject(Number(form.get('projectId')));
  if (!project) return fail('That project no longer exists.');
  const f = readMilestone(form);
  if (typeof f === 'string') return fail(f);
  await createMilestone(project.id, f);
  refresh(project.id, project.client_id);
  return success(`${f.name} added to the plan.`);
}

export async function updateMilestoneAction(_prev: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const found = await milestoneFrom(form);
  if (!found) return fail('That milestone no longer exists.');
  const f = readMilestone(form);
  if (typeof f === 'string') return fail(f);
  await updateMilestone(found.m.id, f);
  refresh(found.project.id, found.project.client_id);
  return success('Milestone saved.');
}

/** The up and down arrows beside each milestone. */
export async function moveMilestoneAction(_prev: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const found = await milestoneFrom(form);
  if (!found) return fail('That milestone no longer exists.');
  await moveMilestone(found.m.id, form.get('dir') === 'up' ? 'up' : 'down');
  refresh(found.project.id, found.project.client_id);
  return {};
}

/**
 * "Mark done" and "Reopen". Finishing a milestone the client can see goes in their work log, and with "Email the
 * client" ticked their portal users hear about it (and what's next). Everything else is team-only activity.
 */
export async function setMilestoneDoneAction(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const found = await milestoneFrom(form);
  if (!found) return fail('That milestone no longer exists.');
  const { m, project } = found;
  const done = form.get('done') === '1';
  if (!(await setMilestoneDone(m.id, done, me.id))) return {};
  const forClient = done && m.show_to_client;
  await logActivity({
    clientId: project.client_id, actorId: me.id, kind: done ? 'milestone_done' : 'milestone_reopened',
    summary: done ? `${project.name}: ${m.name} finished` : `${project.name}: ${m.name} reopened`,
    clientVisible: forClient,
  });
  refresh(project.id, project.client_id);
  revalidatePath('/portal/projects');

  let emailed = '';
  if (forClient && form.get('notify') === 'on') {
    const to = await clientEmails(project.client_id);
    const next = (await listMilestones(project.id)).find((x) => x.show_to_client && !x.completed_at);
    await sendMail({
      to,
      subject: `[BeamX Hub] ${project.name}: ${m.name} is done`,
      heading: `${m.name} is done`,
      lines: [
        `We've finished ${m.name} on ${project.name}.`,
        next ? `Next up: ${next.name}${next.due_on ? `, which we're aiming to finish by ${fmtDayYear(next.due_on)}` : ''}.` : `That was the last step in the plan.`,
      ],
      action: { label: 'See the plan', path: '/portal/projects' },
    });
    emailed = to.length ? ` Emailed ${to.length === 1 ? to[0] : `${to.length} people at the client`}.` : ' Nobody at the client has a portal account, so nobody was emailed.';
  }
  const open = m.tasks_total - m.tasks_done;
  return success(done
    ? `${m.name} is done.${forClient ? ' It is in the client\'s work log.' : ''}${emailed}${open ? ` ${open} of its tasks ${open === 1 ? 'is' : 'are'} still open.` : ''}`
    : `${m.name} is open again.`);
}

/** Deletes a milestone. Its tasks stay on the project. */
export async function deleteMilestoneAction(_prev: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const found = await milestoneFrom(form);
  if (!found) return fail('That milestone no longer exists.');
  await deleteMilestone(found.m.id);
  refresh(found.project.id, found.project.client_id);
  return success(`${found.m.name} removed from the plan.${found.m.tasks_total ? ' Its tasks are still on the project.' : ''}`);
}

// ---- Plan templates ----

const templateName = z.string().trim().min(1, 'Name the template, e.g. Website build.').max(80, 'Keep the name under 80 characters.');

/** Saves this project's plan as a new template, or over an existing one. */
export async function saveTemplateAction(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const project = await getProject(Number(form.get('projectId')));
  if (!project) return fail('That project no longer exists.');
  const replaceId = intOrNull(form, 'replaceId');
  const old = replaceId ? await getTemplate(replaceId) : null;
  if (replaceId && !old) return fail('That template no longer exists.');
  // Replacing keeps the old name unless a new one is typed.
  const name = templateName.safeParse(String(form.get('name') ?? '').trim() || old?.name || '');
  if (!name.success) return fail(firstError(name.error));
  const id = await saveTemplate(project.id, name.data, me.id, replaceId);
  if (!id) return fail('That template no longer exists.');
  revalidatePath('/team/projects/templates');
  revalidatePath(`/team/projects/${project.id}`);
  return success(old ? `Template "${name.data}" replaced with this plan.` : `Saved as the template "${name.data}".`);
}

/** Adds a template's milestones and tasks to this project's plan. */
export async function applyTemplateAction(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const project = await getProject(Number(form.get('projectId')));
  if (!project) return fail('That project no longer exists.');
  const start = v.dueOn.safeParse(form.get('startOn') ?? '');
  if (!start.success) return fail('Pick a valid start date.');
  const added = await applyTemplate(project.id, Number(form.get('templateId')), start.data, me.id);
  if (!added) return fail('Choose a template.');
  refresh(project.id, project.client_id);
  revalidatePath('/team/tasks');
  return success(describeAdded(added));
}

export async function renameTemplateAction(_prev: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const t = await getTemplate(Number(form.get('id')));
  if (!t) return fail('That template no longer exists.');
  const name = templateName.safeParse(form.get('name'));
  if (!name.success) return fail(firstError(name.error));
  await renameTemplate(t.id, name.data);
  revalidatePath('/team/projects/templates');
  return success('Template renamed.');
}

/** Deletes a template. Projects started from it keep their plans. */
export async function deleteTemplateAction(_prev: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const t = await getTemplate(Number(form.get('id')));
  if (!t) return fail('That template no longer exists.');
  await deleteTemplate(t.id);
  revalidatePath('/team/projects/templates');
  return success(`Template "${t.name}" deleted. Projects started from it keep their plans.`);
}
