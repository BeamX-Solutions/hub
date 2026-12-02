import Link from 'next/link';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { timeTrackingOn } from '@/lib/settings';

/** Time tracking is optional (Settings). While it's off, its pages explain that instead of showing. */
export default async function TimeLayout({ children }: { children: React.ReactNode }) {
  const me = await staffPage();
  if (await timeTrackingOn()) return children;
  return (
    <div className="narrow-form">
      <PageHead title="Time tracking is off" sub="BeamX bills fixed prices, so logging hours is switched off." />
      <div className="card"><div className="card__body">
        <p className="muted" style={{ margin: 0 }}>
          {me.isAdmin
            ? <>You can switch it on in <Link href="/team/settings">Settings</Link> if you want to see how long projects take. Anything logged before is kept.</>
            : 'An admin can switch it on in Settings.'}
        </p>
      </div></div>
    </div>
  );
}
