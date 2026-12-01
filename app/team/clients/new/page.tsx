import Link from 'next/link';
import { ActionForm, SubmitButton } from '@/components/forms';
import { PageHead } from '@/components/ui';
import { createClientAction } from '../actions';
import { ClientFields } from '../ClientFields';

export const metadata = { title: 'Add client' };

export default function NewClientPage() {
  return (
    <div className="narrow-form">
      <PageHead title="Add a client" crumbs={<Link href="/team/clients">Clients</Link>}
        sub="Next you can add their projects and invite them to the portal." />
      <div className="card" style={{ maxWidth: 720 }}>
        <div className="card__body">
          <ActionForm action={createClientAction} reset={false}>
            <ClientFields />
            <div><SubmitButton pending="Saving…">Add client</SubmitButton></div>
          </ActionForm>
        </div>
      </div>
    </div>
  );
}
