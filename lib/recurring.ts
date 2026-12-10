import 'server-only';
import { db } from './db';
import { sendMail } from './email';
import { fmtDayYear, todayISO } from './format';
import type { Priority } from './labels';

// Recurring tasks (task_schedules). The daily cron calls createDueTasks(); saving a schedule calls it for that
// schedule too, so a task due soon appears straight away. Not server actions: callers check the session first.

export const FREQUENCIES = ['weekly', 'fortnightly', 'monthly', 'quarterly', 'yearly'] as const;
export type Frequency = (typeof FREQUENCIES)[number];
export const frequencyLabel: Record<Frequency, string> = {
  weekly: 'Every week', fortnightly: 'Every 2 weeks', monthly: 'Every month', quarterly: 'Every 3 months', yearly: 'Every year',
};
export const LEAD_OPTIONS = [0, 1, 3, 7, 14, 30] as const;
export const leadLabel = (n: number) => (n === 0 ? 'On the due date' : `${n} day${n === 1 ? '' : 's'} before`);

export type Schedule = {
  id: number; title: string; description: string; priority: Priority; assignee_id: number | null; assignee_name: string | null;
  client_id: number | null; client_name: string | null; show_to_client: boolean; frequency: Frequency; anchor_day: number;
  next_due: Date; lead_days: number; paused_at: Date | null; last_created_on: Date | null; created_at: Date;
};

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export const dayStr = (d: Date | string) => (typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10));
const minusDays = (day: string, n: number) => { const [y, m, d] = day.split('-').map(Number); return iso(Date.UTC(y, m - 1, d - n)); };

/** The due date after `day`. Months keep to anchor_day, or the month's last day when it is shorter. */
export function nextDate(day: string, freq: Frequency, anchor: number): string {
  const [y, m, d] = day.split('-').map(Number);
  if (freq === 'weekly') return iso(Date.UTC(y, m - 1, d + 7));
  if (freq === 'fortnightly') return iso(Date.UTC(y, m - 1, d + 14));
  const months = freq === 'monthly' ? 1 : freq === 'quarterly' ? 3 : 12;
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return iso(Date.UTC(y, m - 1 + months, Math.min(anchor, last)));
}

const SELECT = `select s.*, u.name as assignee_name, c.name as client_name
  from task_schedules s left join users u on u.id = s.assignee_id left join clients c on c.id = s.client_id`;

export async function listSchedules(f: { clientId?: number } = {}): Promise<Schedule[]> {
  const sql = db();
  return sql<Schedule[]>`${sql.unsafe(SELECT)} ${f.clientId ? sql`where s.client_id = ${f.clientId}` : sql``}
    order by s.paused_at is not null, s.next_due, lower(s.title)`;
}

export async function getSchedule(id: number): Promise<Schedule | null> {
  const sql = db();
  const [row] = await sql<Schedule[]>`${sql.unsafe(SELECT)} where s.id = ${id}`;
  return row ?? null;
}

export async function tasksFromSchedule(id: number, limit = 12) {
  return db()<{ id: number; title: string; status: string; due_on: Date | null; completed_at: Date | null }[]>`
    select id, title, status, due_on, completed_at from tasks where schedule_id = ${id} order by due_on desc nulls last, id desc limit ${limit}`;
}

export type ScheduleInput = {
  title: string; description: string; priority: Priority; assigneeId: number | null; clientId: number | null; showToClient: boolean;
  frequency: Frequency; nextDue: string; leadDays: number;
};

export async function createSchedule(s: ScheduleInput, userId: number): Promise<number> {
  const [row] = await db()`
    insert into task_schedules (title, description, priority, assignee_id, client_id, show_to_client, frequency, anchor_day, next_due, lead_days, created_by)
    values (${s.title}, ${s.description}, ${s.priority}, ${s.assigneeId}, ${s.clientId}, ${s.showToClient}, ${s.frequency},
            ${Number(s.nextDue.slice(8, 10))}, ${s.nextDue}, ${s.leadDays}, ${userId}) returning id`;
  return row.id;
}

export async function updateSchedule(id: number, s: ScheduleInput) {
  await db()`
    update task_schedules set title = ${s.title}, description = ${s.description}, priority = ${s.priority}, assignee_id = ${s.assigneeId},
      client_id = ${s.clientId}, show_to_client = ${s.showToClient}, frequency = ${s.frequency}, anchor_day = ${Number(s.nextDue.slice(8, 10))},
      next_due = ${s.nextDue}, lead_days = ${s.leadDays}, updated_at = now()
    where id = ${id}`;
}

export async function setSchedulePaused(id: number, paused: boolean) {
  await db()`update task_schedules set paused_at = ${paused ? new Date() : null}, updated_at = now() where id = ${id}`;
}

export async function deleteSchedule(id: number) {
  await db()`delete from task_schedules where id = ${id}`; // tasks it made stay, with schedule_id cleared
}

/**
 * Creates the task for every active schedule whose next due date is within its lead time, then moves next_due on
 * past today. Safe to run any number of times a day: one task per schedule and due date.
 */
export async function createDueTasks(onlyId?: number): Promise<{ created: string[] }> {
  const today = todayISO();
  const sql = db();
  const due = await sql<{ id: number }[]>`select id from task_schedules
    where paused_at is null and next_due - lead_days <= ${today}::date ${onlyId ? sql`and id = ${onlyId}` : sql``}`;
  const created: string[] = [];
  for (const { id } of due) {
    const made = await sql.begin(async (tx) => {
      const [s] = await tx<Schedule[]>`select * from task_schedules where id = ${id} and paused_at is null for update`;
      if (!s || minusDays(dayStr(s.next_due), s.lead_days) > today) return null;
      const dueOn = dayStr(s.next_due);
      const [task] = await tx`
        insert into tasks (title, description, status, priority, assignee_id, client_id, due_on, show_to_client, schedule_id)
        values (${s.title}, ${s.description}, 'todo', ${s.priority}, ${s.assignee_id}, ${s.client_id}, ${dueOn}, ${s.show_to_client}, ${s.id})
        on conflict (schedule_id, due_on) where schedule_id is not null do nothing returning id`;
      if (task && s.assignee_id) await tx`insert into task_assignees (task_id, user_id) values (${task.id}, ${s.assignee_id}) on conflict do nothing`;
      let next = dueOn;
      do next = nextDate(next, s.frequency, s.anchor_day); while (minusDays(next, s.lead_days) <= today);
      await tx`update task_schedules set next_due = ${next}, last_created_on = ${today}, updated_at = now() where id = ${s.id}`;
      return task ? { taskId: task.id as number, s, dueOn } : null;
    });
    if (!made) continue;
    created.push(made.s.title);
    if (made.s.assignee_id) {
      const [u] = await sql`select email from users where id = ${made.s.assignee_id} and active and password_hash is not null`;
      if (u) {
        await sendMail({
          to: u.email,
          subject: `[BeamX Hub] Recurring task: ${made.s.title}`,
          heading: made.s.title,
          lines: [`Your recurring task (${frequencyLabel[made.s.frequency].toLowerCase()}) is on the board, due ${fmtDayYear(made.dueOn)}.`],
          action: { label: 'Open the task', path: `/team/tasks/${made.taskId}` },
        });
      }
    }
  }
  return { created };
}
