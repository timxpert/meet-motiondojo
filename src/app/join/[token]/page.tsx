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
  if (!i) return <Door title="This link has expired" lead="Ask the instructor for a new one." />;
  const actor = await userId();
  if (actor && (await rpc<boolean>('meet_may_attend', { actor, ref: i.slug }))) redirect(`/room/${i.slug}`);
  return (
    <Door title={i.title} above={i.instructor && <Avatar name={i.instructor} src={i.photo} className="mb-5 size-16 bg-stage-line text-xl text-on-dark" />}
      lead={<>{i.instructor && <span className="block text-on-dark">{i.instructor}</span>}{i.live ? 'Live now' : <When iso={i.startsAt} />}</>}>
      <JoinWays token={token} signedIn={Boolean(actor)} />
    </Door>
  );
}
