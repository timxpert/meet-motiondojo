import { AppError } from '@/server/errors';
import { memberRoute } from '@/server/api';
import { deps, rpc } from '@/server/deps';
import { uuid } from '@/server/input';

/** A still of the shared screen from the instructor's browser, used as the recording's thumbnail */
export const POST = memberRoute<{ id: string }>('frame', [6, 60], async ({ req, params, who }) => {
  const id = uuid(params.id);
  const jpg = new Uint8Array(await req.arrayBuffer());
  if (jpg.length > 400_000 || jpg[0] !== 0xff || jpg[1] !== 0xd8) throw new AppError('bad_input', 'not a small JPEG');
  const key = `thumbnails/${id}.jpg`;
  await rpc('meet_set_thumbnail', { actor: who, cid: id, key });
  await deps.storage.put(key, jpg, 'image/jpeg');
});
