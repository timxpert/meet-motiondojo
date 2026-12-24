import { Door } from '@/components/door';
import { GuestForm } from '@/components/login-form';
import { When } from '@/components/when';
import { AppError } from '@/server/errors';
import { rpc } from '@/server/deps';
import { hash } from '@/server/session';

export const metadata = { title: 'Guest invitation', referrer: 'no-referrer' as const };
export default async function Guest({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const i = await rpc<{ title: string; startsAt: string; instructor: string | null }>('meet_invite_peek', { hash: hash(token) }).catch((e) => {
    if (e instanceof AppError && e.code === 'bad_invite') return null;
    throw e;
  });
  if (!i) return <Door title="This guest link doesn’t work" lead="It has expired, was turned off, or was already used. Ask the instructor for a new one."><span /></Door>;
  return <Door title={i.title} lead={<><When iso={i.startsAt} />{i.instructor && <> with {i.instructor}</>}. You’re invited as a guest, and the instructor will let you in.</>}><GuestForm token={token} /></Door>;
}
