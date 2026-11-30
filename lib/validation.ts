import { z } from 'zod';
import { PRIORITIES, REQUEST_STATUSES, TASK_STATUSES } from './labels';

/** Empty strings from forms become null. */
const optional = (max: number, msg: string) =>
  z.string().trim().max(max, msg).transform((s) => (s === '' ? null : s)).nullable().catch(null);

export const v = {
  title: z.string().trim().min(3, 'Give it a short title (at least 3 characters).').max(160, 'Keep the title under 160 characters.'),
  body: z.string().trim().max(20000, 'That is too long. Keep it under 20,000 characters.').optional().transform((s) => s ?? ''),
  comment: z.string().trim().min(1, 'Write a message first.').max(20000, 'That message is too long.'),
  priority: z.enum(PRIORITIES, { message: 'Choose a priority.' }),
  requestStatus: z.enum(REQUEST_STATUSES, { message: 'Choose a status.' }),
  taskStatus: z.enum(TASK_STATUSES, { message: 'Choose a status.' }),
  name: z.string().trim().min(1, 'Enter a name.').max(80, 'Keep the name under 80 characters.'),
  email: z.email('Enter a valid email address.').trim().toLowerCase().max(200),
  dueOn: z.string().trim().regex(/^(\d{4}-\d{2}-\d{2})?$/, 'Pick a valid date.').transform((s) => (s === '' ? null : s)),
  optionalText: (max = 2000) => optional(max, `Keep it under ${max} characters.`),
  optionalUrl: z.string().trim().max(500).transform((s) => (s === '' ? null : /^https?:\/\//i.test(s) ? s : `https://${s}`)).nullable().catch(null),
};

/** First validation message from a failed parse. */
export const firstError = (e: z.ZodError) => e.issues[0]?.message ?? 'Please check the form.';
