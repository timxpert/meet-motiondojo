'use client';
import { useEffect, useState } from 'react';

const FORMS = {
  full: { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' },
  short: { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' },
  day: { day: 'numeric', month: 'short', year: 'numeric' },
  time: { hour: 'numeric', minute: '2-digit' },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

/** A date in the reader's own time zone. The server doesn't know it, so it starts with Lagos and corrects itself. */
export function When({ iso, as = 'full' }: { iso: string; as?: keyof typeof FORMS }) {
  const [zone, setZone] = useState('Africa/Lagos');
  useEffect(() => setZone(Intl.DateTimeFormat().resolvedOptions().timeZone), []);
  return <time dateTime={iso}>{new Intl.DateTimeFormat('en-GB', { ...FORMS[as], hour12: true, timeZone: zone }).format(new Date(iso))}</time>;
}
