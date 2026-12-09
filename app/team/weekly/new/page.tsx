import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { draftFromHub, mondayOf, reportFor, thisMonday, weekLabel } from '@/lib/weekly';
import { ReportForm, TEMPLATE } from '../parts';

export const metadata = { title: 'Write a weekly report' };

export default async function NewWeeklyReport({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const me = await staffPage();
  const { week: asked } = await searchParams;
  const week = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && !Number.isNaN(Date.parse(asked)) && mondayOf(asked) <= thisMonday() ? mondayOf(asked) : thisMonday();
  const existing = await reportFor(me.id, week);
  if (existing) redirect(`/team/weekly/${existing.id}/edit`);
  const draft = await draftFromHub(me.id, week);
  return (
    <div className="narrow-form">
      <PageHead title="Write your weekly report" crumbs={<Link href="/team/weekly">Weekly reports</Link>}
        sub={`${weekLabel(week)}. The whole team can read it.`} />
      <div className="card"><div className="card__body"><ReportForm week={week} body={draft || TEMPLATE} fromHub={!!draft} /></div></div>
    </div>
  );
}
