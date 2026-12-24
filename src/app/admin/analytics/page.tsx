import { Activity, cost, Figures, MonthBars, usageLine } from '@/components/figures';
import { Shell } from '@/components/shell';
import { adminTabs, Tabs } from '@/components/tabs';
import { PageHead, Panel } from '@/components/ui/bits';
import { bytes, duration } from '@/lib/format';
import type { Analytics } from '@/lib/types';
import { load } from '@/server/page';
import { member } from '@/server/session';

export const metadata = { title: 'Analytics' };
const usd = (n: number) => `$${n.toFixed(2)}`;
export default async function AnalyticsPage() {
  const me = await member('/admin/analytics', 'admin');
  const a = await load<Analytics>('meet_analytics', { actor: me.id });
  const over = a.usage.budget > 0 && a.usage.minutes >= a.usage.budget * 0.8;
  return (
    <Shell me={me}>
      <PageHead title="Admin" /><Tabs items={adminTabs('/admin/analytics')} />
      <div className="space-y-8">
        {over && <p role="status" className="rounded-control bg-danger-tint px-4 py-3 text-[#8f1537]">{a.usage.minutes >= a.usage.budget ? 'This month’s video minutes are used up.' : 'You’ve used over 80% of this month’s video minutes.'}</p>}
        <Figures items={[
          ['Video minutes', usageLine(a.usage)], ['Estimated cost', usd(cost(a.usage, a.usage))], ['Recorded', duration(a.recorded.seconds)], ['Storage used', bytes(a.recorded.bytes)],
['Students', a.people.students.toLocaleString('en')], ['Instructors', String(a.people.instructors)], ['Classes held', String(a.classes.conducted)], ['Registered users', a.people.users.toLocaleString('en')],
        ]} />
        <Panel><h2 className="mb-5">Video minutes</h2><MonthBars months={a.months} budget={a.usage.budget} /></Panel>
        <Panel><h2 className="mb-1">Activity</h2><Activity items={a.activity} /></Panel>
      </div>
    </Shell>
  );
}
