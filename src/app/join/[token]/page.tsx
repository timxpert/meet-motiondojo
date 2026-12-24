import { redirect } from 'next/navigation';
import { Door } from '@/components/door';
import { JoinWays } from '@/components/login-form';
import { When } from '@/components/when';
import { AppError } from '@/server/errors';
import { rpc } from '@/server/deps';
import { hash, userId } from '@/server/session';

export const metadata = { title: 'Join class', referrer: 'no-referrer' as const };
export default async function Join({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const i = await rpc<{ title: string; slug: string; startsAt: string; instructor: string | null }>('meet_invite_peek', { hash: hash(token) }).catch((e) => {
    if (e instanceof AppError && e.code === 'bad_invite') return null;
    throw e;
  });
  if (!i) return <Door title="This link has expired" lead="Ask the instructor for a new one." />;
  const actor = await userId();
  if (actor && (await rpc<boolean>('meet_may_attend', { actor, ref: i.slug }))) redirect(`/room/${i.slug}`);
  return (
    <Door title={i.title} lead={<><When iso={i.startsAt} />{i.instructor && ` with ${i.instructor}`}</>}>
      <JoinWays token={token} signedIn={Boolean(actor)} />
    </Door>
  );
}
