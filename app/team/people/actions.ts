'use server';
import { revalidatePath } from 'next/cache';
import { requireStaff, type Session } from '@/lib/auth';
import { getClient } from '@/lib/clients';
import { sendMail } from '@/lib/email';
import { sendInvite } from '@/lib/invites';
import { resetTwoFactor } from '@/lib/twofactor';
import { fail, intOrNull, success, type FormState } from '@/lib/forms';
import { ROLES, roleLabel, type UserRole } from '@/lib/labels';
import {
  cancelInvite, countActiveAdmins, createUser, getUser, getUserByEmail, renameUser, setActive, setRole, type User,
} from '@/lib/users';
import { firstError, v } from '@/lib/validation';

/** Staff can manage client logins; only admins can manage team members. */
function canManage(me: Session, target: { kind: 'staff' | 'client' }) {
  return target.kind === 'client' || me.isAdmin;
}

/** Invites a team member (admins) or a client user (any staff). */
export async function inviteUser(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const name = v.name.safeParse(form.get('name'));
  if (!name.success) return fail(firstError(name.error));
  const email = v.email.safeParse(form.get('email'));
  if (!email.success) return fail(firstError(email.error));
  const role = String(form.get('role')) as UserRole;
  if (!ROLES.includes(role)) return fail('Choose a role.');

  const kind = role === 'admin' || role === 'staff' ? 'staff' : 'client';
  const clientId = kind === 'client' ? intOrNull(form, 'clientId') : null;
  if (!canManage(me, { kind })) return fail('Only admins can add team members.');
  if (kind === 'client' && !(clientId && (await getClient(clientId)))) return fail('That client no longer exists.');
  if (await getUserByEmail(email.data)) return fail(`${email.data} already has a Hub account.`);

  let user: User;
  try {
    user = await createUser({ email: email.data, name: name.data, kind, role, clientId });
  } catch (e) {
    console.error('create user failed', e);
    return fail('Could not save. Please try again.');
  }
  const link = await sendInvite(user, me.name);
  revalidatePath(kind === 'staff' ? '/team/people' : `/team/clients/${clientId}`);
  return success(`Invite sent to ${user.email}. You can also share this link with them directly (it works once):`, { link });
}

/** Every change on a user row; the "op" field says which. */
export async function manageUser(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const target = await getUser(Number(form.get('id')));
  if (!target) return fail('That person no longer exists. Refresh the page.');
  if (!canManage(me, target)) return fail('Only admins can change team members.');
  const self = target.id === me.id;
  const op = String(form.get('op'));
  const path = target.kind === 'staff' ? '/team/people' : `/team/clients/${target.client_id}`;
  const done = (msg: string, extra = {}) => { revalidatePath(path); return success(msg, extra); };

  // Never leave Hub without an active admin, and never lock yourself out.
  const losingAdmin = target.role === 'admin' && target.active && (op === 'pause' || (op === 'role' && form.get('role') !== 'admin'));
  if (self && (op === 'pause' || losingAdmin)) return fail('You cannot do that to your own account. Ask another admin.');
  if (losingAdmin && (await countActiveAdmins()) <= 1) return fail('Hub needs at least one active admin.');

  switch (op) {
    case 'invite': {
      const link = await sendInvite(target, me.name, target.has_password ? 'reset' : 'invite');
      return done(`${target.has_password ? 'Password reset' : 'Invite'} link sent to ${target.email}. You can also share it directly:`, { link });
    }
    case 'rename': {
      const r = v.name.safeParse(form.get('name'));
      if (!r.success) return fail(firstError(r.error));
      await renameUser(target.id, r.data);
      return done(`Renamed to ${r.data}.`);
    }
    case 'role': {
      const role = String(form.get('role')) as UserRole;
      const allowed: UserRole[] = target.kind === 'staff' ? ['admin', 'staff'] : ['client_admin', 'client_member'];
      if (!allowed.includes(role)) return fail('Choose a role.');
      if (role === target.role) return fail(`${target.name} is already ${roleLabel[role].toLowerCase()}.`);
      await setRole(target.id, role);
      return done(`${target.name} is now ${roleLabel[role].toLowerCase()}. They have been signed out to pick up the change.`);
    }
    case 'reset2fa': {
      if (target.kind !== 'staff') return fail('Two-step sign-in is only for team members.');
      if (self) return fail('Ask another admin to reset your two-step sign-in, or use a recovery code.');
      await resetTwoFactor(target.id);
      await sendMail({
        to: target.email,
        subject: 'Your Hub two-step sign-in was reset',
        heading: `Hi ${target.name.split(' ')[0]},`,
        lines: [
          `${me.name} reset two-step sign-in on your Hub account, and you have been signed out.`,
          'Next time you sign in, you will be asked to set it up again with your authenticator app.',
          `If you did not ask for this, tell ${me.name} straight away.`,
        ],
        action: { label: 'Sign in', path: '/login' },
      });
      return done(`Two-step sign-in reset for ${target.name}. They have been signed out and will set it up again when they next sign in.`);
    }
    case 'pause':
      await setActive(target.id, false);
      return done(`${target.name} can no longer sign in and has been signed out. Reactivate them any time.`);
    case 'activate':
      await setActive(target.id, true);
      return done(`${target.name} can sign in again.`);
    case 'cancel':
      if (target.has_password) return fail(`${target.name} has already accepted. Use ${target.kind === 'staff' ? 'Pause' : 'Remove access'} instead.`);
      if (!(await cancelInvite(target.id))) return fail('Could not cancel that invite. Refresh and try again.');
      return done(`Invite for ${target.email} cancelled. The link no longer works.`);
    default:
      return fail('Unknown change.');
  }
}
