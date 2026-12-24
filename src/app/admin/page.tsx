import Link from 'next/link';
import { Activity, Figures, usageLine } from '@/components/figures';
import { Shell } from '@/components/shell';
import { adminTabs, Tabs } from '@/components/tabs';
import { PageHead, Panel } from '@/components/ui/bits';
import { bytes, duration, plural } from '@/lib/format';
import type { Analytics } from '@/lib/types';
import { load } from '@/server/page';
import { member } from '@/server/session';

export const metadata = { title: 'Admin' };
export default async function Admin() {
  const me = await member('/admin', 'admin');
  const a = await load<Analytics>('meet_analytics', { actor: me.id });
  return (
    <Shell me={me}>
      <PageHead title="Admin" /><Tabs items={adminTabs('/admin')} />
      <div className="space-y-8">
        {a.recorded.failed > 0 && <p className="rounded-control bg-danger-tint px-4 py-3 text-[#8f1537]">{plural(a.recorded.failed, 'recording')} failed. <Link href="/admin/recordings?show=all" className="font-semibold underline">Look at them</Link></p>}
        <Figures items={[['Registered users', a.people.users.toLocaleString('en')], ['Students', a.people.students.toLocaleString('en')], ['Instructors', String(a.people.instructors)], ['Live now', String(a.classes.live)], ['Upcoming classes', String(a.classes.upcoming)], ['Classes held', String(a.classes.conducted)], ['Recorded', duration(a.recorded.seconds)], ['Storage used', bytes(a.recorded.bytes)]]} />
        <p>Video minutes this month: <span className="font-semibold">{usageLine(a.usage)}</span></p>
        <Panel><h2 className="mb-1">Recent activity</h2><Activity items={a.activity} /></Panel>
      </div>
    </Shell>
  );
}
