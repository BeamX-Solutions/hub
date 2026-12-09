import Link from 'next/link';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { ImportForm } from './ImportForm';

export const metadata = { title: 'Import logins' };

export default async function ImportLoginsPage() {
  await staffPage();
  return (
    <>
      <PageHead title="Import logins" crumbs={<Link href="/team/vault">Vault</Link>}
        sub="Add many logins at once from an Excel sheet or CSV file. Check the file first: nothing is saved until you add." />
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card__body small muted stack">
          <p style={{ margin: 0 }}>
            Hub reads the heading row to work out the columns, in any order and on any sheet: <strong>Name</strong> (or Service, Platform),{' '}
            <strong>Client</strong>, <strong>Website</strong> (or URL, Link), <strong>Username</strong> (or Email, Login), <strong>Password</strong>,{' '}
            <strong>2FA key</strong>, <strong>Category</strong> and <strong>Notes</strong>. Any other column is kept in the login&rsquo;s notes.
          </p>
          <p style={{ margin: 0 }}>
            With no Client column, a sheet named after a client counts as theirs, and a login whose address matches a client&rsquo;s project goes to them.
            Everything else is saved as BeamX&rsquo;s own. Rows already in the vault are skipped, so importing the same file twice is safe.
          </p>
          <p style={{ margin: 0 }}>Passwords are encrypted as they are saved. The file itself isn&rsquo;t kept.</p>
        </div>
      </div>
      <ImportForm />
    </>
  );
}
