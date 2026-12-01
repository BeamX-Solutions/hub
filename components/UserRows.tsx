import { manageUser } from '@/app/team/people/actions';
import { ActionForm, ConfirmButton, SubmitButton } from './forms';
import { timeAgo } from '@/lib/format';
import { roleLabel, type UserRole } from '@/lib/labels';
import type { User } from '@/lib/users';

/** A table of people with a "Manage" panel per row. Used for team members and for client logins. */
export function UserRows({ users, roles, meId, action = manageUser }: {
  users: User[];
  roles: UserRole[];
  meId?: number;
  action?: typeof manageUser;
}) {
  if (users.length === 0) return <div className="empty">Nobody yet.</div>;
  return (
    <ul className="list">
      {users.map((u) => (
        <li key={u.id}>
          <div className="row row--between">
            <div className="grow">
              <div className="item-title">{u.name}{u.id === meId && <span className="faint small"> (you)</span>}</div>
              <div className="meta">
                <span>{u.email}</span>
                <span>{roleLabel[u.role]}</span>
                <span>{!u.active ? 'Paused' : !u.has_password ? 'Invite not accepted yet' : u.last_login_at ? `Last seen ${timeAgo(u.last_login_at)}` : 'Never signed in'}</span>
              </div>
            </div>
            {!u.active && <span className="badge badge--red">Paused</span>}
            {u.active && !u.has_password && <span className="badge badge--amber">Invited</span>}
            {u.active && u.has_password && u.kind === 'staff' && !u.totp_enabled && <span className="badge badge--amber">No 2FA yet</span>}
          </div>
          <details className="disclosure" style={{ marginTop: 6 }}>
            <summary className="small"><span className="btn btn--link">Manage</span></summary>
            <div className="stack">
              <ActionForm action={action} className="row" reset={false}>
                <input type="hidden" name="id" value={u.id} />
                <input type="hidden" name="op" value="invite" />
                <SubmitButton className="btn btn--ghost btn--sm" pending="Sending…">
                  {u.has_password ? 'Send password reset link' : 'Resend invite'}
                </SubmitButton>
              </ActionForm>
              <ActionForm action={action} className="row" reset={false}>
                <input type="hidden" name="id" value={u.id} />
                <input type="hidden" name="op" value="rename" />
                <input name="name" defaultValue={u.name} maxLength={80} aria-label="Name" style={{ maxWidth: 240 }} />
                <SubmitButton className="btn btn--ghost btn--sm">Rename</SubmitButton>
              </ActionForm>
              {roles.length > 1 && (
                <ActionForm action={action} className="row" reset={false}>
                  <input type="hidden" name="id" value={u.id} />
                  <input type="hidden" name="op" value="role" />
                  <select name="role" defaultValue={u.role} aria-label="Role" style={{ maxWidth: 240 }}>
                    {roles.map((r) => <option key={r} value={r}>{roleLabel[r]}</option>)}
                  </select>
                  <SubmitButton className="btn btn--ghost btn--sm">Change role</SubmitButton>
                </ActionForm>
              )}
              {u.kind === 'staff' && u.totp_enabled && u.id !== meId && (
                <ActionForm action={action} className="row" reset={false}>
                  <input type="hidden" name="id" value={u.id} />
                  <input type="hidden" name="op" value="reset2fa" />
                  <ConfirmButton confirm={`Turn off 2FA for ${u.name} and sign them out?`}>Reset two-step sign-in</ConfirmButton>
                </ActionForm>
              )}
              <ActionForm action={action} className="row" reset={false}>
                <input type="hidden" name="id" value={u.id} />
                <input type="hidden" name="op" value={u.active ? 'pause' : 'activate'} />
                <SubmitButton className={u.active ? 'btn btn--danger btn--sm' : 'btn btn--ghost btn--sm'}>
                  {u.active ? 'Pause access' : 'Reactivate'}
                </SubmitButton>
              </ActionForm>
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}
