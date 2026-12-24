import { AppError } from './errors';
import { deps, rpc } from './deps';
import { bool, list, mediaInput, oneOf, optional, str, uuid, type Raw } from './input';
import { sendAlerts } from './background';
import { record } from './recordings';
import type { ClassCard, Entry } from '@/lib/types';
import type { Media } from './video';

/* Everything that happens around a live room. The database decides whether
   it's allowed; then the video provider is told. */

type Who = { actor: string | null; guest: string | null };
type Knock = Omit<Entry, 'token'> & { roomId: string | null };

/** Ask to enter a class. The join token only exists once someone is really let in. */
export async function enter(who: Who, ref: string): Promise<Entry> {
  const { roomId, ...k } = await rpc<Knock>('meet_knock', { ...who, ref });
  if (k.state !== 'in' || !roomId) return { ...k, token: null };
  return { ...k, token: deps.video.joinToken(roomId, k.participant, k.kind === 'host' ? { kind: 'host' } : { kind: 'member', media: k.media }) };
}

/** Once `here` is in the room, anything else this person left there is closed: a crashed app, or a class still open on another device */
export async function leaveElsewhere(who: Who, ref: string, here: string) {
  const { roomId, peers } = await rpc<{ roomId: string; peers: string[] }>('meet_my_peers', { ...who, ref });
  await Promise.all(peers.filter((p) => p !== here).map((p) => deps.video.removePeer(roomId, p, 'elsewhere')));
}

async function start(actor: string, id: string) {
  const c = await rpc<ClassCard & { canManage: boolean }>('meet_class_get', { actor, ref: id });
  if (!c.canManage) throw new AppError('not_allowed');
  if (!(await rpc<string | null>('meet_room', { actor, cid: id }))) await rpc('meet_set_room', { cid: id, room: await deps.video.createRoom(id, c.title) });
  await rpc('meet_class_start', { actor, cid: id });
  sendAlerts();
}

/** Stops the recording, then the room. The class is already closed in the database. */
export async function closeRoom(roomId: string) {
  await deps.video.stopRecording(roomId).catch(() => {}); // nothing was recording
  await deps.video.endRoom(roomId).catch((e) => console.error('[meet] end room:', (e as AppError).detail));
}

const every: Media[] = Array.from({ length: 8 }, (_, i) => ({ mic: !!(i & 1), cam: !!(i & 2), screen: !!(i & 4) }));

/** What an instructor can do to a class, as one command each */
export async function command(actor: string, id: string, b: Raw): Promise<unknown> {
  const { video } = deps;
  const room = async () => (await rpc<string | null>('meet_room', { actor, cid: id })) ?? '';
  const peers = () => list(b.peers, 10, (v) => str(v, 80, 1));
  switch (oneOf(b.type, 'start', 'end', 'cancel', 'record', 'stop-recording', 'allow', 'decide', 'chat', 'guests', 'rename')) {
    case 'start':
      return start(actor, id);
    case 'end': {
      const c = await rpc<{ roomId: string } | null>('meet_class_end', { actor, cid: id });
      if (c) await closeRoom(c.roomId);
      return;
    }
    case 'cancel':
      await rpc('meet_class_cancel', { actor, cid: id });
      return sendAlerts();
    case 'record': {
      const shape = oneOf(b.shape, 'portrait', 'landscape');
      const rid = await rpc<string | null>('meet_recording_request', { actor, cid: id });
      if (rid) await record(rid, id, await room(), shape);
      return;
    }
    case 'stop-recording':
      return video.stopRecording((await rpc<string | null>('meet_recording_room', { actor, cid: id })) ?? '');
    case 'allow': {
      const pid = optional(b.participant, uuid);
      const patch = mediaInput(b.media);
      const media = await rpc<Media>('meet_allow', { actor, cid: id, pid, patch });
      if (pid) {
        const roomId = await room();
        for (const p of peers()) await video.changeSeat(roomId, p, { kind: 'member', media });
        return { media };
      }
      // Changing 100 people one by one is slow, so the instructor's browser moves whole groups at once
      const moves = new Map<string, string[]>();
      for (const m of every) {
        const from = video.roleOf({ kind: 'member', media: m });
        const to = video.roleOf({ kind: 'member', media: { ...m, ...patch } });
        if (from !== to) moves.set(to, [...(moves.get(to) ?? []), from]);
      }
      return { media, moves: [...moves].map(([to, from]) => ({ from, to })) };
    }
    case 'decide': {
      const decision = oneOf(b.decision, 'admitted', 'rejected', 'removed');
      const pid = optional(b.participant, uuid);
      if (decision === 'removed' && !pid) throw new AppError('bad_input');
      await rpc('meet_decide', { actor, cid: id, pid, decision });
      if (decision === 'removed') {
        const roomId = await room();
        for (const p of peers()) await video.removePeer(roomId, p, 'The instructor removed you from this class.');
      }
      return;
    }
    case 'chat': {
      const open = bool(b.open);
      await rpc('meet_chat_open', { actor, cid: id, open_: open });
      return video.broadcast(await room(), 'chat-open', { open });
    }
    case 'rename': {
      const title = str(b.title, 120, 3);
      const roomId = await rpc<string | null>('meet_class_rename', { actor, cid: id, title });
      // Saved either way; anyone the message misses sees it when they next join
      if (roomId) await video.broadcast(roomId, 'title', { title }).catch((e) => console.error('[meet] new topic:', (e as AppError).detail));
      return;
    }
    case 'guests':
      return rpc('meet_guests', { actor, cid: id, allowed: bool(b.allowed) });
  }
}

/** Saves a message, then sends it to the room. Browsers can't send chat themselves, so a paused chat stays paused. */
export async function say(who: Who, id: string, body: string, kind: 'message' | 'announcement') {
  const { roomId, ...m } = await rpc<{ roomId: string }>('meet_chat_post', { ...who, cid: id, body, kind });
  await deps.video.broadcast(roomId, 'chat', m);
  return m;
}
