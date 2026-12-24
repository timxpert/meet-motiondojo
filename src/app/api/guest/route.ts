import { openRoute } from '@/server/api';
import { rpc } from '@/server/deps';
import { str } from '@/server/input';
import { hash, startGuest } from '@/server/session';

export const POST = openRoute('guest', [200, 600], async ({ body }) => {
  const g = await rpc<{ participant: string; slug: string; expiresAt: string }>('meet_invite_accept', { hash: hash(str(body.token, 100, 10)), guest_name: str(body.name, 60, 1) });
  await startGuest(g.participant, new Date(g.expiresAt));
  return { slug: g.slug };
});
