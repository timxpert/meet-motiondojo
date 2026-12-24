import { memberRoute } from '@/server/api';
import { deps, rpc } from '@/server/deps';
import { oneOf, uuid } from '@/server/input';

/** ?type=video or audio. Admins only. The file comes straight from R2, by a link that works for 6 hours. */
export const GET = memberRoute<{ id: string }>('download', [60, 600], async ({ req, params, who }) => {
  const type = oneOf(new URL(req.url).searchParams.get('type'), 'video', 'audio');
  const f = await rpc<{ key: string; title: string; day: string }>('meet_recording_file', { actor: who, rid: uuid(params.id), kind: type });
  const name = `${f.title}, ${f.day}.${type === 'video' ? 'mp4' : 'm4a'}`;
  return new Response(null, { status: 302, headers: { Location: deps.storage.link(f.key, 6 * 3600, name), 'Cache-Control': 'no-store' } });
});
