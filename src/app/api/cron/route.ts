import crypto from 'node:crypto';
import { AppError } from '@/server/errors';
import { fail } from '@/server/api';
import { closeRoom } from '@/server/classroom';
import { deliver } from '@/server/deliver';
import { rpc } from '@/server/deps';
import { checkStuck, deleteOld, finishRecordings } from '@/server/recordings';

export const maxDuration = 300;

/** Called every few minutes (see supabase/cron.sql): reminders, forgotten classes, unfinished copies, unsent alerts, old recordings */
export async function GET(req: Request) {
  try {
    const given = Buffer.from(req.headers.get('authorization') ?? '');
    const key = await rpc<string | null>('meet_private_get', { k: 'timer' }); // made by supabase/cron.sql
    const want = Buffer.from(`Bearer ${key}`);
    if (!key || given.length !== want.length || !crypto.timingSafeEqual(given, want)) throw new AppError('signed_out');
    const t = await rpc<{ closeRooms: (string | null)[]; stuckRecordings: { id: string; provider: string | null }[] }>('meet_tick');
    for (const r of t.closeRooms) if (r) await closeRoom(r);
    await checkStuck(t.stuckRecordings);
    await deleteOld();
    const [sent, left] = await Promise.all([deliver(60_000), finishRecordings(240_000)]);
    return Response.json({ closed: t.closeRooms.length, sent, copiesLeft: left });
  } catch (e) {
    return fail(e);
  }
}
