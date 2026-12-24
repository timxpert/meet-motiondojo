import { CirclePlay } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { clock, duration, phaseName } from '@/lib/format';
import type { ClassCard, RecordingCard } from '@/lib/types';
import { buttonVariants } from './ui/button';
import { When } from './when';

const STATUS = { scheduled: 'Scheduled', live: 'Live now', ended: 'Ended', cancelled: 'Cancelled' } as const;
export const ClassStatus = ({ c }: { c: ClassCard }) => <span className={cn('inline-flex items-center gap-1.5 text-sm font-semibold', c.status === 'live' ? 'text-ink' : c.status === 'cancelled' ? 'text-danger' : 'text-muted')}>{STATUS[c.status]}</span>;

/** One class as a row: when on the left, what in the middle, what to do on the right */
export function ClassRow({ c, extra }: { c: ClassCard; extra?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-5 gap-y-3 py-4">
      <span className="w-full text-sm text-muted sm:w-40"><When iso={c.startsAt} as="short" /><span className="ml-2 sm:ml-0 sm:block">{duration(c.durationMin * 60)}</span></span>
      <span className="min-w-0 flex-1 basis-48"><Link href={`/classes/${c.slug}`} className={cn('font-semibold hover:underline', c.status === 'cancelled' && 'line-through')}>{c.title}</Link><span className="block truncate text-sm text-muted">{c.instructor?.name ?? 'No instructor'}{c.phase && `, ${phaseName(c.phase)}`}</span></span>
      {extra ?? (c.status === 'live' ? <Link href={`/room/${c.slug}`} className={buttonVariants({ size: 'sm' })}>Join class</Link> : c.status === 'scheduled' ? null : <ClassStatus c={c} />)}
    </li>
  );
}
export const ClassList = ({ items }: { items: ClassCard[] }) => <ul className="divide-y divide-line">{items.map((c) => <ClassRow key={c.id} c={c} />)}</ul>;

const STATE: Partial<Record<RecordingCard['status'], string>> = { requested: 'Starting', recording: 'Recording now', processing: 'Saving', failed: 'Failed' };
export function RecordingTile({ r }: { r: RecordingCard }) {
  const label = STATE[r.status];
  return (
    <li className="flex flex-col">
      <Link href={`/recordings/${r.id}`} className="group relative block aspect-video overflow-hidden rounded-[14px] bg-ink" aria-label={`Watch ${r.class.title}`}>
        {r.thumbnail
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={r.thumbnail} alt="" loading="lazy" className="size-full object-cover" />
: <CirclePlay className="absolute inset-0 m-auto size-9 text-on-dark-muted" aria-hidden />}
        {r.durationS !== null && <span className="absolute right-2 bottom-2 rounded-md bg-ink/85 px-1.5 py-0.5 text-[13px] text-on-dark">{clock(r.durationS)}</span>}
      </Link>
      <span className="mt-2.5 line-clamp-2 font-semibold">{r.class.title}</span>
      <span className="text-sm text-muted">{r.class.instructor?.name}, <When iso={r.class.startsAt} as="day" /></span>
      {label && <span className="text-sm font-semibold text-ink">{label}</span>}
      <Link href={`/recordings/${r.id}`} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'mt-3 self-start')}>{r.status === 'ready' ? 'Watch' : 'Details'}</Link>
    </li>
  );
}
export const RecordingGrid = ({ items }: { items: RecordingCard[] }) => <ul className="grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">{items.map((r) => <RecordingTile key={r.id} r={r} />)}</ul>;

/** Links to other pages of a list, keeping its filters */
export function Pager({ total, size, page, path, query = {} }: { total: number; size: number; page: number; path: string; query?: Record<string, string | undefined> }) {
  const pages = Math.ceil(total / size);
  if (pages <= 1) return null;
  const to = (p: number) => `${path}?${new URLSearchParams([...Object.entries(query).filter((e): e is [string, string] => Boolean(e[1])), ['page', String(p)]])}`;
  return (
    <nav aria-label="Pages" className="mt-6 flex items-center justify-between gap-3 text-sm text-muted">
      {page > 1 ? <Link href={to(page - 1)} className={buttonVariants({ variant: 'outline', size: 'sm' })}>Previous</Link> : <span />}
      <span>Page {page} of {pages}</span>
      {page < pages ? <Link href={to(page + 1)} className={buttonVariants({ variant: 'outline', size: 'sm' })}>Next</Link> : <span />}
    </nav>
  );
}
