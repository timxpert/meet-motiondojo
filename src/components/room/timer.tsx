'use client';
import { useEffect, useState } from 'react';
import { clock } from '@/lib/format';

/** How long this person has been in the class. `since` is when it would have begun, had they never left. */
export function Timer({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <span role="timer" aria-label="Your time in class" className="text-sm text-on-dark-muted tabular-nums">{clock(Math.max(0, (now - since) / 1000))}</span>;
}
