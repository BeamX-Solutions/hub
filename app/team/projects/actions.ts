'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { logActivity } from '@/lib/activity';
import { requireStaff } from '@/lib/auth';
import { getProject } from '@/lib/clients';
import { fail, success, type FormState } from '@/lib/forms';
import {
  createMilestone, deleteMilestone, getMilestone, moveMilestone, setMilestoneDone, updateMilestone, type MilestoneFields,
} from '@/lib/milestones';
import { firstError, v } from '@/lib/validation';

// A project's plan: its milestones. Every action is for staff only.

const milestoneSchema = z.object({
  name: z.string().trim().min(1, 'Name the milestone, e.g. Design.').max(80, 'Keep the name under 80 characters.'),
  description: z.string().trim().max(1000, 'Keep the description under 1,000 characters.').optional().transform((s) => s ?? ''),
  dueOn: v.dueOn,
});

function readMilestone(form: FormData): MilestoneFields | string {
  const parsed = milestoneSchema.safeParse(Object.fromEntries(form));
  return parsed.success ? parsed.data : firstError(parsed.error);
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

/** "Mark done" and "Reopen". Finishing a milestone goes in the client's team-only activity. */
export async function setMilestoneDoneAction(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const found = await milestoneFrom(form);
  if (!found) return fail('That milestone no longer exists.');
  const { m, project } = found;
  const done = form.get('done') === '1';
  if (!(await setMilestoneDone(m.id, done, me.id))) return {};
  await logActivity({
    clientId: project.client_id, actorId: me.id, kind: done ? 'milestone_done' : 'milestone_reopened',
    summary: `${project.name}: milestone ${done ? 'done' : 'reopened'}: ${m.name}`,
  });
  refresh(project.id, project.client_id);
  const open = m.tasks_total - m.tasks_done;
  return success(done
    ? `${m.name} is done.${open ? ` ${open} of its tasks ${open === 1 ? 'is' : 'are'} still open.` : ''}`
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
