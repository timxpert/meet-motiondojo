import { notFound, redirect } from 'next/navigation';
import { Classroom } from '@/components/room/classroom';
import type { ClassFull, Entry } from '@/lib/types';
import { enter } from '@/server/classroom';
import { rpc } from '@/server/deps';
import { AppError } from '@/server/errors';
import { query, type Search } from '@/server/page';
import { whoIsHere } from '@/server/session';

export const metadata = { title: 'Classroom' };
/** roomId is the class's address name, such as alight-motion-advanced. The video room's own id never leaves the server. */
export default async function Room({ params, searchParams }: { params: Promise<{ roomId: string }>; searchParams: Search }) {
  const { roomId: slug } = await params;
  let entry: Entry;
  let guests = true;
  try {
    const who = await whoIsHere();
    entry = { ...(await enter(who, slug)), token: null }; // the browser asks for its own when it joins
    if (entry.kind === 'host') guests = (await rpc<ClassFull>('meet_class_get', { actor: who.actor, ref: slug })).guestsAllowed ?? true;
  } catch (e) {
    if (e instanceof AppError && (e.code === 'signed_out' || e.code === 'no_access')) redirect(`/login?next=${encodeURIComponent(`/room/${slug}`)}`);
    if (e instanceof AppError && ['not_found', 'bad_invite'].includes(e.code)) notFound();
    throw e;
  }
  return (
    <>
      <link rel="preconnect" href="https://prod-init.100ms.live" crossOrigin="anonymous" />{/* the first address joining talks to */}
      <Classroom slug={entry.class.slug} initial={entry} guestsAllowed={guests} startNow={(await query(searchParams)).get('start') === '1'} />
    </>
  );
}
