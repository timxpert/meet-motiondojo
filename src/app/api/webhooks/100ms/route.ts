import { fail } from '@/server/api';
import { later } from '@/server/background';
import { deps, rpc } from '@/server/deps';
import { autoRecord, finishRecordings } from '@/server/recordings';

export const maxDuration = 300; // long enough to copy a recording after answering

type Next = { removePeer?: string; room?: string; record?: string; copy?: boolean };

export async function POST(req: Request) {
  try {
    const event = deps.video.readWebhook(req.headers, await req.text());
    if (!event) return Response.json({ ignored: true });
    const next = await rpc<Next>('meet_event', { e: event });
    if (next.removePeer) later('remove', () => deps.video.removePeer(next.room!, next.removePeer!, 'You’re not in this class.'));
    if (next.record) later('recording', () => autoRecord(next.record!, event.room));
    if (next.copy) later('copy', () => finishRecordings(240_000));
    return Response.json({ ok: true });
  } catch (e) {
    return fail(e); // not a 200, so 100ms sends it again
  }
}
