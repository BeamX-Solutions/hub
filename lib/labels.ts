// Shared names for statuses and priorities, so the client and team sides say the same thing.

export const REQUEST_STATUSES = ['new', 'accepted', 'in_progress', 'awaiting_client', 'done', 'declined'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export const requestStatusLabel: Record<RequestStatus, string> = {
  new: 'New',
  accepted: 'Accepted',
  in_progress: 'In progress',
  awaiting_client: 'Waiting on you',
  done: 'Done',
  declined: 'Declined',
};
/** The team sees "Awaiting client" where the client sees "Waiting on you". */
export const requestStatusLabelTeam: Record<RequestStatus, string> = { ...requestStatusLabel, awaiting_client: 'Awaiting client' };
export const OPEN_REQUEST_STATUSES: RequestStatus[] = ['new', 'accepted', 'in_progress', 'awaiting_client'];

export const TASK_STATUSES = ['backlog', 'todo', 'in_progress', 'review', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const taskStatusLabel: Record<TaskStatus, string> = {
  backlog: 'Backlog',
  todo: 'To do',
  in_progress: 'In progress',
  review: 'Review',
  done: 'Done',
};

export const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const priorityLabel: Record<Priority, string> = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };

export const ROLES = ['admin', 'staff', 'client_admin', 'client_member'] as const;
export type UserRole = (typeof ROLES)[number];
export const roleLabel: Record<UserRole, string> = {
  admin: 'Admin',
  staff: 'Staff',
  client_admin: 'Client admin',
  client_member: 'Client member',
};
