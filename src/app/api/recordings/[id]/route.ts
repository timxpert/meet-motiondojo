import { memberRoute } from '@/server/api';
import { deps, rpc } from '@/server/deps';
import { later } from '@/server/background';
import { uuid } from '@/server/input';
import { finishRecordings } from '@/server/recordings';

type P = { id: string };
export const maxDuration = 300;

/** Try again: saving the video, or making the audio */
export const POST = memberRoute<P>('recording', [60, 600], async ({ params, who }) => {
  await rpc('meet_recording_retry', { actor: who, rid: uuid(params.id) });
  later('copy', () => finishRecordings(240_000));
});
export const DELETE = memberRoute<P>('recording', [60, 600], async ({ params, who }) => {
  const keys = await rpc<string[]>('meet_recording_delete', { actor: who, rid: uuid(params.id) });
  later('delete files', async () => {
    for (const k of keys) await deps.storage.remove(k);
  });
});
