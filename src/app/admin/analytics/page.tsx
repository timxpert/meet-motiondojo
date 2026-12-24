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
        {over && <p role="status" className="rounded-control bg-danger-tint px-4 py-3 text-[#8f1537]">{a.usage.minutes >= a.usage.budget ? 'This month’s video minutes are used up.' : 'You’ve used over 80% of this month’s video minutes.'} Change the limit in Settings.</p>}
        <Figures items={[
          ['Video minutes this month', usageLine(a.usage)], ['Estimated cost this month', usd(cost(a.usage, a.usage))], ['Recorded', duration(a.recorded.seconds)], ['Storage used', bytes(a.recorded.bytes)],
          ['Registered users', a.people.users.toLocaleString('en')], ['Students', a.people.students.toLocaleString('en')], ['Instructors', String(a.people.instructors)], ['Classes held', String(a.classes.conducted)],
        ]} />
        <Panel><h2 className="mb-5">Video minutes per month</h2><MonthBars months={a.months} budget={a.usage.budget} /></Panel>
        <Panel className="overflow-x-auto"><table className="w-full"><thead><tr className="border-b border-line text-left text-sm text-muted">{['Month', 'Classes', 'Video minutes', 'Recording minutes', 'Estimated cost'].map((h) => <th key={h} className="py-2.5 pr-4 font-semibold whitespace-nowrap">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-line">{[...a.months].reverse().map((m) => <tr key={m.month}><td className="py-3 pr-4">{m.month}</td><td className="pr-4">{m.classes}</td><td className="pr-4">{m.minutes.toLocaleString('en')}</td><td className="pr-4">{m.recordingMinutes.toLocaleString('en')}</td><td>{usd(cost(m, a.usage))}</td></tr>)}</tbody></table>
          <p className="mt-4 max-w-[70ch] text-sm text-muted">At 100ms list prices ({usd(a.usage.minuteRate * 1000)} per 1,000 video minutes), before free minutes. The 100ms dashboard has the real amount.</p></Panel>
        <Panel><h2 className="mb-1">Recent activity</h2><Activity items={a.activity} /></Panel>
      </div>
    </Shell>
  );
}
