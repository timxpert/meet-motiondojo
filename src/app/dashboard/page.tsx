import Link from 'next/link';
import { ClassList } from '@/components/class-list';
import { JoinBox, StartNow } from '@/components/class-actions';
import { NextClass } from '@/components/next-class';
import { Shell } from '@/components/shell';
import { PageHead, Panel } from '@/components/ui/bits';
import { buttonVariants } from '@/components/ui/button';
import type { ClassCard, Dashboard } from '@/lib/types';
import { load } from '@/server/page';
import { member } from '@/server/session';

export const metadata = { title: 'Dashboard' };
const Classes = ({ title, href, items }: { title: string; href: string; items: ClassCard[] }) => items.length > 0 && (
  <Panel><div className="mb-1 flex items-center justify-between"><h2>{title}</h2><Link href={href} className="text-sm font-semibold underline">See all</Link></div><ClassList items={items} /></Panel>
);

export default async function DashboardPage() {
  const me = await member('/dashboard');
  const d = await load<Dashboard>('meet_dashboard', { actor: me.id });
  return (
    <Shell me={me}>
      <PageHead title={`Welcome, ${me.name.split(' ')[0]}`} />
      <div className="mb-8 flex flex-wrap gap-3">
        {me.role !== 'student' && <><StartNow name={me.name.split(' ')[0]} /><Link href="/classes/schedule" className={buttonVariants({ variant: 'outline', size: 'lg' })}>Schedule</Link></>}
        <JoinBox />
      </div>
      <div className="space-y-5">
        {d.upcoming.length ? <NextClass c={d.upcoming[0]} now={Date.now()} /> : <p className="text-muted">No classes coming up.</p>}
        <Classes title="Upcoming" href="/classes" items={d.upcoming.slice(1)} />
        <Classes title="Previous" href="/classes?view=past" items={d.past} />
      </div>
    </Shell>
  );
}
