import { memberRoute } from '@/server/api';
import { rpc } from '@/server/deps';
import { appUrl } from '@/server/env';
import { uuid } from '@/server/input';
import { AppError } from '@/server/errors';
import type { ClassCard } from '@/lib/types';
import { hash, joiningToken } from '@/server/session';

/** The class's one joining link. Students go straight in; anyone else types a name and asks. */
export const POST = memberRoute<{ id: string }>('share', [60, 600], async ({ params, who }) => {
  const id = uuid(params.id);
  const token = joiningToken(id);
  try {
    await rpc('meet_share', { actor: who, cid: id, hash: hash(token) });
  } catch (e) {
    if (!(e instanceof AppError && e.code === 'guests_off')) throw e;
    // Guests are off, so the link is for students only: they sign in and go in
    const c = await rpc<ClassCard>('meet_class_get', { actor: who, ref: id });
    return { link: `${appUrl()}/room/${c.slug}` };
  }
  return { link: `${appUrl()}/join/${token}` };
});
