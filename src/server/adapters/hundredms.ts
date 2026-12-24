import crypto from 'node:crypto';
import { AppError } from '../errors';
import { appUrl, need, secretFor } from '../env';
import type { Media, RecordingState, Seat, VideoProvider } from '../video';

/* 100ms, over its REST API (https://www.100ms.live/docs/server-side/v2). */

const API = () => process.env.HMS_API_URL || 'https://api.100ms.live/v2';
export const WEBHOOK_HEADER = 'x-meet-webhook';

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
function jwt(claims: Record<string, unknown>, ttl: number) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ access_key: need('HMS_ACCESS_KEY'), version: 2, jti: crypto.randomUUID(), iat: now - 30, nbf: now - 30, exp: now + ttl, ...claims })}`;
  return `${body}.${crypto.createHmac('sha256', need('HMS_APP_SECRET')).update(body).digest('base64url')}`;
}

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API() + path, {
      method,
      headers: { Authorization: `Bearer ${jwt({ type: 'management' }, 600)}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError('video_down', `${path}: ${(e as Error).message}`);
  }
  const text = await res.text();
  if (!res.ok) throw new AppError(res.status === 401 || res.status === 403 ? 'video_keys' : 'video_down', `${method} ${path} ${res.status}: ${text.slice(0, 300)}`);
  return (text ? JSON.parse(text) : {}) as T;
}

/* 100ms gives permissions to roles, not people. So there's one student role per
   combination: student-mic-cam, student-mic, student-watch... */
const KEYS = ['mic', 'cam', 'screen'] as const;
export const memberRole = (m: Media) => 'student-' + (KEYS.filter((k) => m[k]).join('-') || 'watch');
export const allMemberMedia: Media[] = Array.from({ length: 8 }, (_, i) => ({ mic: !!(i & 1), cam: !!(i & 2), screen: !!(i & 4) }));
const roleOf = (s: Seat) => (s.kind === 'member' ? memberRole(s.media) : s.kind);

/** One camera picture. A camera is sent in several sizes at once, biggest first, and each viewer gets the one that fits their tile and connection. */
type Size = { width: number; height: number; kbps: number; fps: number };
/** recorder: the most the recorder may receive, in kbps. It's in a data centre, so it can have everyone at full size. */
type Quality = { host: Size[]; student: Size[]; recorder: number };
const HD: Size[] = [{ width: 1280, height: 720, kbps: 1700, fps: 25 }, { width: 640, height: 360, kbps: 450, fps: 25 }, { width: 320, height: 180, kbps: 150, fps: 15 }];
const SHARP: Quality = { host: HD, student: HD, recorder: 10_000 };
/** Lower, but the live service is known to accept it */
const PROVEN: Quality = {
  host: [HD[0], { ...HD[1], kbps: 500 }, HD[2]],
  student: [{ width: 640, height: 360, kbps: 600, fps: 24 }, HD[2]],
  recorder: 3200,
};
const camera = ([{ width, height, kbps, fps }]: Size[]) => ({ bitRate: kbps, codec: 'vp8', frameRate: fps, width, height });
const layers = (sizes: Size[]) => sizes.map((s, i) => ({ rid: 'fhq'[i], scaleResolutionDownBy: sizes[0].width / s.width, maxBitrate: s.kbps, maxFramerate: s.fps }));

/** The 100ms template Meet needs: its roles and video quality */
export function template(name: string, q = SHARP) {
  const members = allMemberMedia.map(memberRole);
  const everyone = ['host', ...members];
  const publish = (m: Media, host: boolean) => ({
    allowed: [m.mic && 'audio', m.cam && 'video', m.screen && 'screen'].filter(Boolean),
    audio: { bitRate: 32, codec: 'opus' },
    video: camera(host ? q.host : q.student),
    // 10 is the most 100ms accepts for a screen, whatever its docs say. A higher bitRate looks the same once the picture
    // is still, and arrives later on a phone connection: 0.45 s at 1500, 0.24 s at 1000.
    screen: { bitRate: 1000, codec: 'vp8', frameRate: 10, width: 1920, height: 1080 },
    ...((host || q.student.length > 1) && { simulcast: { video: { layers: layers(host ? q.host : q.student) } } }),
  });
  const subscribe = (kbps: number) => ({
    subscribeToRoles: everyone,
    maxSubsBitRate: kbps,
    subscribeDegradation: { packetLossThreshold: 25, degradeGracePeriodSeconds: 1, recoverGracePeriodSeconds: 4 },
  });
  // 100ms allows the last three unless told not to
  const none = { endRoom: false, removeOthers: false, mute: false, unmute: false, changeRole: false, sendRoomState: false, pollRead: false, pollWrite: false, browserRecording: false, rtmpStreaming: false, hlsStreaming: false };
  const role = (n: string, m: Media, host: boolean, priority: number) => ({
    name: n,
    publishParams: publish(m, host),
    subscribeParams: subscribe(n === 'recorder' ? q.recorder : 3200),
    // Ending the class and removing people go through our server, so the browser never needs those permissions
    permissions: host ? { ...none, mute: true, changeRole: true } : none,
    priority, // 1 to 5, 1 matters most
    maxPeerCount: 0,
  });
  return {
    name,
    roles: {
      host: role('host', { mic: true, cam: true, screen: true }, true, 1),
      ...Object.fromEntries(allMemberMedia.map((m) => [memberRole(m), role(memberRole(m), m, false, 5)])),
      recorder: role('recorder', { mic: false, cam: false, screen: false }, false, 5),
    },
  };
}

/** The same roles and permissions, leaving quality to 100ms's defaults */
export function plainTemplate(name: string) {
  const { roles } = template(name);
  return { name, roles: Object.fromEntries(Object.entries(roles).map(([n, r]) => [n, { name: n, publishParams: { allowed: r.publishParams.allowed }, subscribeParams: { subscribeToRoles: r.subscribeParams.subscribeToRoles }, permissions: r.permissions }])) };
}

/** Where the template's id is remembered between starts */
export type Notes = { get(key: string): Promise<string | null>; keep(key: string, value: string): Promise<string> };

/** Makes the template in 100ms the first time a class starts, and remembers its
 *  id. A change to template(), or a different 100ms account, makes a new one. */
async function templateId(notes: Notes): Promise<string> {
  const mark = crypto.createHash('sha256').update(need('HMS_ACCESS_KEY') + JSON.stringify(template(''))).digest('hex').slice(0, 12);
  const key = `100ms-template-${mark}`;
  const known = await notes.get(key);
  if (known) return known;
  // Names must be unique, and an earlier try may have stopped before its id was saved
  const name = () => `motion-dojo-meet-${mark}-${crypto.randomBytes(2).toString('hex')}`;
  const make = (t: object) => call<{ id: string }>('POST', '/templates', t);
  const refused = (e: unknown) => {
    if (!(e instanceof AppError && / 400: /.test(e.detail ?? ''))) throw e;
    return e.detail!;
  };
  // 100ms's limits differ from its docs. A refused quality setting mustn't stop a class.
  const made = await make(template(name())).catch(async (e) => {
    await notes.keep(`100ms-refused-${mark}`, refused(e));
    return make(template(name(), PROVEN)).catch((again) => {
      refused(again);
      return make(plainTemplate(name()));
    });
  });
  return notes.keep(key, made.id);
}

type Asset = { id: string; type: string; status: string; duration: number; size: number };
type Job = { id: string; status: string; recording_assets: Asset[] | null };
const job = (id: string) => call<Job>('GET', `/recordings/${encodeURIComponent(id)}`);
const film = (j: Job) => j.recording_assets?.find((a) => a.type === 'room-composite' && a.status === 'completed');

export const hundredms = (notes: Notes): VideoProvider => ({
  roleOf,

  async createRoom(classId, title) {
    const ask = {
      name: `meet-${classId}`,
      description: title,
      template_id: await templateId(notes),
      region: process.env.HMS_REGION || 'auto',
      size: 300,
      max_duration_seconds: 43200,
      webhook: { url: `${appUrl()}/api/webhooks/100ms`, headers: { [WEBHOOK_HEADER]: secretFor('100ms-webhook') } },
    };
    const make = () => call<{ id: string }>('POST', '/rooms', ask);
    // Asking again with the same name returns the same room, so two starts can't make two rooms.
    // At the very same moment, though, 100ms refuses one of them.
    return (await make().catch((e: AppError) => {
      if (!/duplicate/.test(e.detail ?? '')) throw e;
      return make();
    })).id;
  },

  joinToken: (roomId, person, seat) => jwt({ type: 'app', room_id: roomId, user_id: person, role: roleOf(seat) }, seat.kind === 'recorder' ? 13 * 3600 : 3600),

  async changeSeat(roomId, peerId, seat) {
    await call('POST', `/active-rooms/${roomId}/peers/${encodeURIComponent(peerId)}`, { role: roleOf(seat) });
  },
  async removePeer(roomId, peerId, reason) {
    await call('POST', `/active-rooms/${roomId}/remove-peers`, { peer_id: peerId, reason });
  },
  async broadcast(roomId, type, data) {
    await call('POST', `/active-rooms/${roomId}/send-message`, { type, message: JSON.stringify(data) });
  },
  async endRoom(roomId) {
    // lock: tokens already handed out stop working too
    await call('POST', `/active-rooms/${roomId}/end-room`, { reason: 'Class has ended', lock: true });
  },
  async startRecording(roomId, pageUrl, shape) {
    // A phone's screen is tall and narrow, so an upright recording needs every line 100ms allows
    const resolution = shape === 'portrait' ? { width: 1080, height: 1920 } : { width: 1280, height: 720 };
    return (await call<{ id: string }>('POST', `/recordings/room/${roomId}/start`, { meeting_url: pageUrl, resolution })).id;
  },
  async stopRecording(roomId) {
    await call('POST', `/recordings/room/${roomId}/stop`).catch((e: AppError) => {
      if (!/ 404: .*beam not found/.test(e.detail ?? '')) throw e; // already stopped, which is what was asked for
    });
  },

  async recordingState(id): Promise<RecordingState> {
    const j = await job(id);
    const f = film(j);
    if (f) return { status: 'finished', seconds: f.duration, bytes: f.size };
    return { status: j.status === 'failed' || j.status === 'completed' ? 'failed' : 'busy' };
  },
  async recordingUrl(id) {
    const f = film(await job(id));
    if (!f) throw new AppError('video_down', `recording ${id} has no finished file`);
    return (await call<{ url: string }>('GET', `/recording-assets/${f.id}/presigned-url?presign_duration=21600`)).url;
  },

  readWebhook(headers, body) {
    // 100ms doesn't sign webhooks. It sends back a secret header we set on the room.
    const given = Buffer.from(headers.get(WEBHOOK_HEADER) ?? '');
    const want = Buffer.from(secretFor('100ms-webhook'));
    if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) throw new AppError('signed_out', 'bad webhook secret');
    const e = JSON.parse(body) as { id: string; type: string; timestamp: string; data: Record<string, unknown> };
    const d = e.data ?? {};
    const s = (k: string) => (d[k] === undefined || d[k] === null || d[k] === '' ? null : String(d[k]));
    const base = { id: e.id, room: s('room_id') ?? '', at: e.timestamp };
    const recording = ['recording_id', 'beam_id', 'job_id'].map(s).filter((x): x is string => x !== null);
    switch (e.type) {
      case 'peer.join.success':
        return { ...base, type: 'joined', person: s('user_id') ?? '', peer: s('peer_id') ?? '', joinedAt: s('joined_at') ?? e.timestamp };
      case 'peer.leave.success':
        return { ...base, at: s('left_at') ?? e.timestamp, type: 'left', person: s('user_id') ?? '', peer: s('peer_id') ?? '', joinedAt: s('joined_at') ?? e.timestamp };
      case 'session.close.success':
        return { ...base, at: s('session_stopped_at') ?? e.timestamp, type: 'closed' };
      case 'beam.started.success':
        return { ...base, type: 'rec_started', recording };
      case 'beam.recording.success':
        return { ...base, type: 'rec_finished', recording, url: s('recording_presigned_url'), seconds: Math.round(Number(d.duration) || 0), bytes: Number(d.size) || null, began: s('started_at'), stopped: s('stopped_at') };
      case 'beam.failure':
        return { ...base, type: 'rec_failed', recording, reason: s('error_message') ?? 'The recorder stopped.' };
      default:
        return null;
    }
  },
});
