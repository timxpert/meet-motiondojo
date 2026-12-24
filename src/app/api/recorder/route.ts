import { AppError } from '@/server/errors';
import { openRoute } from '@/server/api';
import { deps, rpc } from '@/server/deps';
import { str, uuid } from '@/server/input';
import type { Faces } from '@/lib/types';
import { unseal } from '@/server/session';

/** Lets the provider's recorder into the one class its key was made for, to watch only */
export const POST = openRoute('recorder', [60, 60], async ({ body }) => {
  const id = uuid(body.classId);
  if (unseal('recorder', str(body.key, 500)) !== id) throw new AppError('signed_out');
  const c = await rpc<{ roomId: string | null; title: string; faces: Faces }>('meet_recorder_room', { cid: id });
  if (!c.roomId) throw new AppError('not_live');
  return { title: c.title, faces: c.faces, token: deps.video.joinToken(c.roomId, 'recorder', { kind: 'recorder' }) };
});
