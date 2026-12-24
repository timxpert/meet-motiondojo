import { memberRoute } from '@/server/api';
import { rpc } from '@/server/deps';
import { uuid } from '@/server/input';
import type { ClassFull } from '@/lib/types';

/** The instructor's side panel: who's waiting, and how the recording is doing */
export const GET = memberRoute<{ id: string }>('desk', [60, 60], async ({ params, who }) => {
  const id = uuid(params.id);
  const waiting = await rpc('meet_waiting', { actor: who, cid: id });
  const c = await rpc<ClassFull>('meet_class_get', { actor: who, ref: id });
  return { waiting, recording: c.recordings.at(-1) ?? null };
});
