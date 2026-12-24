import Link from 'next/link';
import { StartInstant } from '@/components/class-actions';
import { ClassList, RecordingGrid } from '@/components/class-list';
import { NextClass } from '@/components/next-class';
import { Shell } from '@/components/shell';
import { Activity, Figures, usageLine } from '@/components/figures';
import { Empty, PageHead, Panel } from '@/components/ui/bits';
import { buttonVariants } from '@/components/ui/button';
import { bytes, duration, plural } from '@/lib/format';
import type { Dashboard } from '@/lib/types';
import { load, withPictures } from '@/server/page';
import { member } from '@/server/session';

export const metadata = { title: 'Dashboard' };
const More = ({ href, children }: { href: string; children: string }) => <Link href={href} className="text-sm font-semibold text-ink underline">{children}</Link>;

export default async function DashboardPage() {
  const me = await member('/dashboard');
  const d = await load<Dashboard>('meet_dashboard', { actor: me.id });
  const staff = me.role !== 'student';
  const first = me.name.split(' ')[0];
  return (
    <Shell me={me}>
      <PageHead title={`Welcome, ${first}`}>{staff && <><Link href="/classes/schedule" className={buttonVariants({ variant: 'outline' })}>Schedule a class</Link><StartInstant /></>}</PageHead>
      <div className="space-y-10">
        {d.upcoming.length ? <NextClass c={d.upcoming[0]} now={Date.now()} /> : <Empty title="No classes coming up">{staff ? 'Students are told when you schedule one.' : 'You’ll be told when one is scheduled.'}</Empty>}
        {d.people && d.classes && d.recorded && d.usage && (
          <Figures items={[
            ['Registered users', d.people.users.toLocaleString('en')], ['Students', d.people.students.toLocaleString('en')], ['Instructors', String(d.people.instructors)], ['Upcoming classes', String(d.classes.upcoming)],
            ['Classes held', String(d.classes.conducted)], ['Recorded', duration(d.recorded.seconds)], ['Storage used', bytes(d.recorded.bytes)], ['Video minutes this month', usageLine(d.usage)],
          ]} />
        )}
        {d.stats && <Figures items={[['Classes held', String(d.stats.classes)], ['Students taught', String(d.stats.students)], ['Total attendances', String(d.stats.attendances)], ['Average time in class', duration(d.stats.avgSeconds)]]} />}
        {d.upcoming.length > 1 && <Panel><div className="mb-1 flex items-center justify-between"><h2>Upcoming classes</h2><More href="/classes">See all</More></div><ClassList items={d.upcoming.slice(1)} /></Panel>}
        {d.recordings && <section><div className="mb-4 flex items-center justify-between"><h2>Recent recordings</h2><More href="/recordings">See all</More></div>{d.recordings.length ? <RecordingGrid items={withPictures(d.recordings)} /> : <Empty title="No recordings yet">They appear here after class.</Empty>}</section>}
        <div className={`grid items-start gap-5 ${me.role === 'instructor' ? '' : 'lg:grid-cols-2'}`}>
          {d.past.length > 0 && <Panel><div className="mb-1 flex items-center justify-between"><h2>Previous classes</h2><More href="/classes?view=past">See all</More></div><ClassList items={d.past} /></Panel>}
          {d.attendance && d.attendance.length > 0 && <Panel><div className="mb-1 flex items-center justify-between"><h2>Your attendance</h2><More href="/attendance">See all</More></div><ul className="divide-y divide-line">{d.attendance.slice(0, 5).map((a) => <li key={a.class.id} className="flex justify-between gap-4 py-3"><span className="min-w-0 truncate">{a.class.title}</span><span className="shrink-0 text-muted">{duration(a.seconds ?? 0)}</span></li>)}</ul></Panel>}
          {d.activity && <Panel><h2 className="mb-1">Recent activity</h2><Activity items={d.activity} /></Panel>}
        </div>
        {d.recorded && d.recorded.failed > 0 && <p><Link href="/admin/recordings" className="font-semibold text-danger underline">{plural(d.recorded.failed, 'recording')} failed</Link></p>}
      </div>
    </Shell>
  );
}
