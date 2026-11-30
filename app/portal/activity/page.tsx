import { Timeline } from '@/components/Timeline';
import { PageHead } from '@/components/ui';
import { clientActivity } from '@/lib/activity';
import { clientPage } from '@/lib/auth';

export const metadata = { title: 'Work log' };

export default async function WorkLog() {
  const me = await clientPage();
  const items = await clientActivity(me.clientId, { visibleOnly: true, limit: 300 });
  return (
    <>
      <PageHead title="Work log" sub={`Everything BeamX has done for ${me.clientName}, newest first.`} />
      <div className="card"><Timeline items={items} linkBase="/portal/requests" /></div>
    </>
  );
}
