import { redirect } from 'next/navigation';
import { ActionForm, SubmitButton } from '@/components/forms';
import { PageHead } from '@/components/ui';
import { clientPage } from '@/lib/auth';
import { listClientUsers } from '@/lib/users';
import { inviteColleague, manageColleague } from '../actions';

export const metadata = { title: 'Your team' };

export default async function PortalTeam() {
  const me = await clientPage();
  if (me.role !== 'client_admin') redirect('/portal');
  const users = await listClientUsers(me.clientId);

  return (
    <>
      <PageHead title="Your team" sub={`People at ${me.clientName} who can use this portal.`} />
      <div className="grid2">
        <div className="card">
          <div className="card__head"><h2>Colleagues</h2></div>
          <ul className="list">
            {users.map((u) => (
              <li key={u.id} className="row row--between">
                <div className="grow">
                  <div className="item-title">{u.name}{u.id === me.id && <span className="faint small"> (you)</span>}</div>
                  <div className="meta"><span>{u.email}</span></div>
                </div>
                {!u.active ? <span className="badge badge--red">No access</span>
                  : !u.has_password ? <span className="badge badge--amber">Invited</span>
                  : u.role === 'client_admin' ? <span className="badge badge--green">Admin</span>
                  : <span className="badge badge--grey">Member</span>}
                {u.id !== me.id && (
                  <div className="row">
                    {u.active && !u.has_password && (
                      <ActionForm action={manageColleague} className="row" reset={false}>
                        <input type="hidden" name="id" value={u.id} />
                        <input type="hidden" name="op" value="invite" />
                        <SubmitButton className="btn btn--ghost btn--sm">Resend invite</SubmitButton>
                      </ActionForm>
                    )}
                    <ActionForm action={manageColleague} className="row" reset={false}>
                      <input type="hidden" name="id" value={u.id} />
                      <input type="hidden" name="op" value={u.active ? 'pause' : 'activate'} />
                      <SubmitButton className={u.active ? 'btn btn--danger btn--sm' : 'btn btn--ghost btn--sm'}
                        confirm={u.active ? `Remove ${u.name.split(' ')[0]}'s access to Hub?` : undefined}>{u.active ? 'Remove access' : 'Restore access'}</SubmitButton>
                    </ActionForm>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
        <div className="card">
          <div className="card__head"><h2>Invite a colleague</h2></div>
          <div className="card__body">
            <ActionForm action={inviteColleague}>
              <div className="field"><label htmlFor="name">Name</label><input id="name" name="name" required maxLength={80} /></div>
              <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" required /></div>
              <div className="field">
                <label htmlFor="role">Access</label>
                <select id="role" name="role" defaultValue="client_member">
                  <option value="client_member">Member: requests and work log</option>
                  <option value="client_admin">Admin: can also invite colleagues</option>
                </select>
              </div>
              <div><SubmitButton pending="Inviting…">Send invite</SubmitButton></div>
            </ActionForm>
          </div>
        </div>
      </div>
    </>
  );
}
