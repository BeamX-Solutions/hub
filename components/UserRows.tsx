import { manageUser } from '@/app/team/people/actions';
import { ActionForm, ConfirmButton, SubmitButton } from './forms';
import { Avatar } from './ui';
import { timeAgo } from '@/lib/format';
import { roleLabel, type UserRole } from '@/lib/labels';
import type { User } from '@/lib/users';

/**
 * People with a "Manage" panel per row. Used for team members and for a client's portal users.
 * For client users, pausing is labelled "Remove access" (it can be undone with "Restore access").
 */
export function UserRows({ users, roles, meId, action = manageUser }: {
  users: User[];
  roles: UserRole[];
  meId?: number;
  action?: typeof manageUser;
}) {
  if (users.length === 0) return <div className="empty">Nobody yet.</div>;
  const op = (u: User, name: string, extra: React.ReactNode, button: React.ReactNode) => (
    <ActionForm action={action} className="row" reset={false}>
      <input type="hidden" name="id" value={u.id} />
      <input type="hidden" name="op" value={name} />
      {extra}
      {button}
    </ActionForm>
  );
  return (
    <ul className="list people">
      {users.map((u) => {
        const client = u.kind === 'client';
        const status = !u.active ? 'Paused' : !u.has_password ? "Hasn't signed in yet" : u.last_login_at ? `Last seen ${timeAgo(u.last_login_at)}` : 'Never signed in';
        return (
          <li key={u.id}>
            <details className="person">
              <summary className="person__row">
                <Avatar name={u.name} size="md" />
                <div className="grow">
                  <div className="item-title">{u.name}{u.id === meId && <span className="faint small"> (you)</span>}</div>
                  <div className="meta"><span>{roleLabel[u.role]}</span><span>{client ? u.email : status}</span></div>
                </div>
                {!u.active && <span className="badge badge--red">{client ? 'No access' : 'Paused'}</span>}
                {u.active && !u.has_password && <span className="badge badge--amber">Invited</span>}
                {u.active && u.has_password && u.kind === 'staff' && !u.totp_enabled && <span className="badge badge--amber">No 2FA yet</span>}
                <span className="btn btn--ghost btn--sm person__manage">Manage</span>
              </summary>
              <div className="person__actions">
                {!client && <div className="small faint" style={{ flexBasis: '100%' }}>{u.email}</div>}
                {op(u, 'invite', null, <SubmitButton className="btn btn--ghost btn--sm" pending="Sending…">{u.has_password ? 'Send password reset' : 'Resend invite'}</SubmitButton>)}
                {op(u, 'rename', <input name="name" defaultValue={u.name} maxLength={80} aria-label="Name" className="input-sm" />, <SubmitButton className="btn btn--ghost btn--sm">Rename</SubmitButton>)}
                {roles.length > 1 && op(u, 'role',
                  <select name="role" defaultValue={u.role} aria-label="Role" className="input-sm">{roles.map((r) => <option key={r} value={r}>{roleLabel[r]}</option>)}</select>,
                  <SubmitButton className="btn btn--ghost btn--sm" confirm={`Change ${u.name.split(' ')[0]}'s role and sign them out?`}>Change role</SubmitButton>)}
                {u.kind === 'staff' && u.totp_enabled && u.id !== meId && op(u, 'reset2fa', null,
                  <ConfirmButton confirm={`Turn off 2FA for ${u.name.split(' ')[0]} and sign them out?`}>Reset two-step sign-in</ConfirmButton>)}
                {!u.has_password
                  ? op(u, 'cancel', null, <ConfirmButton confirm={`Cancel ${u.name.split(' ')[0]}'s invite?`}>Cancel invite</ConfirmButton>)
                  : u.active
                    ? u.id !== meId && op(u, 'pause', null, <ConfirmButton confirm={client ? `Remove ${u.name.split(' ')[0]}'s access?` : `Pause ${u.name.split(' ')[0]}?`}>{client ? 'Remove access' : 'Pause'}</ConfirmButton>)
                    : op(u, 'activate', null, <SubmitButton className="btn btn--ghost btn--sm">{client ? 'Restore access' : 'Reactivate'}</SubmitButton>)}
              </div>
            </details>
          </li>
        );
      })}
    </ul>
  );
}
