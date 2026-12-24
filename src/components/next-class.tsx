'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { ClassCard } from '@/lib/types';
import { buttonVariants } from './ui/button';
import { Invite } from './invite';
import { When } from './when';

function countdown(ms: number) {
  const m = Math.max(0, Math.floor(ms / 60_000));
  const d = Math.floor(m / 1440);
  const h = Math.floor(m / 60) % 24;
  if (d) return `${d} d ${h} h`;
  if (h) return `${h} h ${m % 60} min`;
  return m ? `${m} min` : '1 min';
}

/** The next class, how long until it starts, and the way in */
export function NextClass({ c, now: start, canInvite }: { c: ClassCard; now: number; canInvite: boolean }) {
  const [now, setNow] = useState(start);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  const wait = +new Date(c.startsAt) - now;
  // The waiting room opens 15 minutes before
  const open = c.status === 'live' || wait < 15 * 60_000;
  return (
    <section className="on-dark overflow-hidden rounded-panel bg-ink text-on-dark" aria-label="Next class">
      <div className="flex flex-wrap items-end justify-between gap-6 p-6 sm:p-8">
        <div className="min-w-0 flex-1 basis-72">
          <p className="mb-2 text-white" role="timer">{c.status === 'live' ? 'Live now' : wait <= 0 ? 'Starting' : `Starts in ${countdown(wait)}`}</p>
          <h2 className="mb-2 text-2xl">{c.title}</h2>
          <p className="text-on-dark-muted"><When iso={c.startsAt} as="short" /></p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {canInvite && <Invite id={c.id} title={c.title} variant="dark" size="lg" />}
          {!open && <Link href={`/classes/${c.slug}`} className={buttonVariants({ variant: 'light', size: 'lg' })}>Open</Link>}
          {open && <Link href={`/room/${c.slug}`} className={buttonVariants({ variant: 'light', size: 'lg' })}>{c.status === 'live' ? 'Join' : 'Open'}</Link>}
        </div>
      </div>
    </section>
  );
}
