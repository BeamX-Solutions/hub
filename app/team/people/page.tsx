import { AdminTabs } from '@/components/AdminTabs';
import { countOpenErrors } from '@/lib/errors';
import { ActionForm, SubmitButton } from '@/components/forms';
import { PageHead } from '@/components/ui';
import { UserRows } from '@/components/UserRows';
import { adminPage } from '@/lib/auth';
import { listStaff } from '@/lib/users';
import { inviteUser } from './actions';

export const metadata = { title: 'Team members' };

export default async function PeoplePage() {
  const me = await adminPage();
  const staff = await listStaff();
  return (
    <>
      <PageHead title="Admin" sub="BeamX staff who can sign in to the team side of Hub." />
      <AdminTabs openErrors={await countOpenErrors()} />
      <div className="grid2">
        <div className="card">
          <UserRows users={staff} roles={['staff', 'admin']} meId={me.id} />
        </div>
        <div className="card">
          <div className="card__head"><h2>Invite a team member</h2></div>
          <div className="card__body">
            <ActionForm action={inviteUser}>
              <div className="field">
                <label htmlFor="name">Name</label>
                <input id="name" name="name" required maxLength={80} />
              </div>
              <div className="field">
                <label htmlFor="email">Email</label>
                <input id="email" name="email" type="email" required />
              </div>
              <div className="field">
                <label htmlFor="role">Role</label>
                <select id="role" name="role" defaultValue="staff">
                  <option value="staff">Staff: requests, tasks and clients</option>
                  <option value="admin">Admin: also manages team members</option>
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
