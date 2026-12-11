import Link from 'next/link';
import { ClientPlanTimeline } from '@/components/ClientPlanTimeline';
import { Empty, PageHead } from '@/components/ui';
import { clientPage } from '@/lib/auth';
import { clientPlans } from '@/lib/milestones';

export const metadata = { title: 'Projects' };

export default async function PortalProjects() {
  const me = await clientPage();
  const plans = await clientPlans(me.clientId);
  return (
    <>
      <PageHead title="Projects" sub="The plan for what we're building with you, and how far along it is." />
      {plans.length === 0 ? (
        <div className="card">
          <Empty>No project plans to show yet. When we&apos;re building something for you, you&apos;ll see its steps and progress here. Questions? <Link href="/portal/requests/new">Send us a request</Link>.</Empty>
        </div>
      ) : plans.map((p) => {
        const done = p.milestones.filter((m) => m.completed_at).length;
        return (
          <div key={p.project_id} className="card" style={{ marginBottom: 16 }}>
            <div className="card__head">
              <h2>{p.project_name}</h2>
              <span className="small muted">{done} of {p.milestones.length} done</span>
            </div>
            <ClientPlanTimeline plan={p} />
          </div>
        );
      })}
    </>
  );
}
