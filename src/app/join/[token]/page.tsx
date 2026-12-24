import { redirect } from 'next/navigation';
import { Door } from '@/components/door';
import { JoinWays } from '@/components/login-form';
import { Avatar } from '@/components/ui/bits';
import { When } from '@/components/when';
import { AppError } from '@/server/errors';
import { rpc } from '@/server/deps';
import { hash, userId } from '@/server/session';

export const metadata = { title: 'Join class', referrer: 'no-referrer' as const };
export default async function Join({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const i = await rpc<{ title: string; slug: string; startsAt: string; live: boolean; instructor: string | null; photo: string | null }>('meet_invite_peek', { hash: hash(token) }).catch((e) => {
    if (e instanceof AppError && e.code === 'bad_invite') return null;
    throw e;
  });
  if (!i) return <Door title="This link has expired" lead={<p className="mt-2 text-center text-muted">Ask the instructor for a new one.</p>} />;
  const actor = await userId();
  if (actor && (await rpc<boolean>('meet_may_attend', { actor, ref: i.slug }))) redirect(`/room/${i.slug}`);
  return (
    <Door title={i.title} lead={
      <div className="mt-3 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm text-muted">
        {i.instructor && <span className="flex items-center gap-2"><Avatar name={i.instructor} src={i.photo} className="size-6 text-[10px]" />{i.instructor}</span>}
        {i.live ? <span className="rounded-full bg-violet px-2 py-0.5 text-xs font-semibold text-white">Live</span> : <span className="basis-full text-center"><When iso={i.startsAt} /></span>}
      </div>}>
      <JoinWays token={token} signedIn={Boolean(actor)} />
    </Door>
  );
}
