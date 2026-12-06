import { PublicStatusLink } from '@/components/PublicStatusLink';
import { StatusBoard } from '@/components/StatusBoard';
import { Empty, PageHead } from '@/components/ui';
import { clientPage } from '@/lib/auth';
import { siteUrl } from '@/lib/config';
import { statusBoard, statusToken } from '@/lib/status';
import { setOwnPublicStatus } from './actions';

export const metadata = { title: 'Status' };

export default async function PortalStatus() {
  const me = await clientPage();
  const [data, token] = await Promise.all([statusBoard(me.clientId), statusToken(me.clientId)]);

  return (
    <>
      <PageHead title="Status" sub="We check your sites every 5 minutes and are alerted straight away if one goes down." />
      {data.sites.length === 0 ? (
        <div className="card"><Empty>We aren&rsquo;t monitoring any of your sites yet. Ask us if you&rsquo;d like us to.</Empty></div>
      ) : (
        <StatusBoard data={data} showAddress />
      )}
      {data.sites.length > 0 && me.role === 'client_admin' && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="card__head"><h2>Public status page</h2></div>
          <div className="card__body">
            <PublicStatusLink url={token ? `${siteUrl}/status/${token}` : null} action={setOwnPublicStatus} audience="client" />
          </div>
        </div>
      )}
    </>
  );
}
