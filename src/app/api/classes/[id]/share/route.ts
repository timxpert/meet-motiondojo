import { memberRoute } from '@/server/api';
import { rpc } from '@/server/deps';
import { appUrl } from '@/server/env';
import { uuid } from '@/server/input';
import { hash, joiningToken } from '@/server/session';

/** The class's one joining link. Students go straight in; anyone else types a name and asks. */
export const POST = memberRoute<{ id: string }>('share', [60, 600], async ({ params, who }) => {
  const id = uuid(params.id);
  const token = joiningToken(id);
  await rpc('meet_share', { actor: who, cid: id, hash: hash(token) });
  return { link: `${appUrl()}/join/${token}` };
});
