import type { Analytics, Usage } from '@/lib/types';
import { When } from './when';

export const usageLine = (u: { minutes: number; budget: number }) => (u.budget ? `${u.minutes.toLocaleString('en')} of ${u.budget.toLocaleString('en')}` : u.minutes.toLocaleString('en'));
/** List price, before the provider's free minutes. An estimate, not a bill. */
export const cost = (u: Usage, r: { minuteRate: number; recordingRate: number }) => u.minutes * r.minuteRate + u.recordingMinutes * r.recordingRate;

/** Numbers in one ruled strip, not a row of cards */
export const Figures = ({ items }: { items: [string, string][] }) => (
  <dl className="grid grid-cols-2 gap-x-6 gap-y-6 border-y border-line py-6 lg:grid-cols-4">{items.map(([k, v]) => <div key={k}><dt className="text-sm text-muted">{k}</dt><dd className="mt-0.5 font-display text-2xl font-semibold tabular-nums">{v}</dd></div>)}</dl>
);

export const Activity = ({ items }: { items: Analytics['activity'] }) => items.length ? (
  <ul className="divide-y divide-line">{items.map((a, i) => <li key={i} className="py-3"><span className="block"><span className="font-medium">{a.action}</span>{a.detail && `: ${a.detail}`}</span><span className="block text-sm text-muted">{a.who ?? 'Meet'}, <When iso={a.at} as="short" /></span></li>)}</ul>
) : <p className="py-3 text-muted">Nothing yet.</p>;

/** Video minutes per month. One series, so the title says what it is and there's no legend. */
export function MonthBars({ months, budget }: { months: Analytics['months']; budget: number }) {
  const top = Math.max(budget, ...months.map((m) => m.minutes), 1);
  const name = (m: string) => new Date(m + '-15T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
  return (
    <figure>
      <div className="relative flex h-52 items-end gap-3 border-b border-[#8a8a8a]" role="img" aria-label={`Video minutes per month: ${months.map((m) => `${name(m.month)} ${m.minutes}`).join(', ')}`}>
        {budget > 0 && <div className="absolute inset-x-0 border-t border-dashed border-danger" style={{ bottom: `${(budget / top) * 88}%` }}><span className="absolute right-0 bottom-0.5 bg-soft pl-1.5 text-[13px] text-danger">Monthly limit {budget.toLocaleString('en')}</span></div>}
        {months.map((m) => <div key={m.month} className="flex h-full flex-1 flex-col items-center justify-end" title={`${name(m.month)}: ${m.minutes.toLocaleString('en')} minutes`}><span className="mb-1 text-[13px] text-muted">{m.minutes.toLocaleString('en')}</span><div className="w-full max-w-14 rounded-t bg-ink" style={{ height: `${(m.minutes / top) * 88}%` }} /></div>)}
      </div>
      <div className="mt-2 flex gap-3" aria-hidden>{months.map((m) => <span key={m.month} className="flex-1 text-center text-sm text-muted">{name(m.month)}</span>)}</div>
    </figure>
  );
}
