import test from 'node:test';
import assert from 'node:assert/strict';
import { serve } from './fakes';

/* The 100ms adapter against the requests, answers and webhook bodies in
   100ms's own documentation (github.com/100mslive/100ms-docs, December 2026). */
const seen: { method: string; path: string; auth: string; body: any }[] = []; // eslint-disable-line
const answers: Record<string, unknown> = {
  'POST /templates': { id: 'made-template' },
  'POST /rooms': { id: '631b2654f771854d9bf633df', enabled: true },
  'POST /recordings/room/R/start': { id: '642531cf94091a5af841456d', status: 'starting' },
  'POST /recordings/room/R/stop': { limit: 1, data: [] },
  'GET /recordings/J': { id: 'J', status: 'completed', recording_assets: [{ id: 'CHAT', type: 'chat', status: 'completed', duration: 0, size: 74 }, { id: 'FILM', type: 'room-composite', status: 'completed', duration: 55, size: 26361961 }] },
  'GET /recordings/EMPTY': { id: 'EMPTY', status: 'completed', recording_assets: null },
  'GET /recording-assets/FILM/presigned-url?presign_duration=21600': { id: 'FILM', path: '', url: 'https://files/film.mp4', expiry: 21600 },
};
process.env.HMS_API_URL = await serve((req, body, res) => {
  seen.push({ method: req.method!, path: req.url!, auth: req.headers.authorization ?? '', body: body.length ? JSON.parse(body.toString()) : null });
  const a = answers[`${req.method} ${req.url}`] ?? (req.url!.startsWith('/active-rooms') ? { message: 'ok' } : null);
  res.writeHead(a ? 200 : 404).end(JSON.stringify(a ?? { code: 404, message: 'not found' }));
});
Object.assign(process.env, { HMS_ACCESS_KEY: 'key', HMS_APP_SECRET: 'secret', SUPABASE_SERVICE_ROLE_KEY: 'service-key', APP_URL: 'https://meet.test' });
const { hundredms, template, WEBHOOK_HEADER } = await import('../src/server/adapters/hundredms');
const { secretFor } = await import('../src/server/env');
const kept = new Map<string, string>(); // the real notes are tested in database.test.ts
const v = hundredms({ get: async (k) => kept.get(k) ?? null, keep: async (k, x) => (kept.has(k) || kept.set(k, x), kept.get(k)!) });
const secret = secretFor('100ms-webhook');
const claims = (t: string) => JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString());

test('rooms are made with our template and a webhook that carries the secret', async () => {
  assert.equal(await v.createRoom('abc', 'Keyframes'), '631b2654f771854d9bf633df');
  const r = seen.at(-1)!;
  assert.deepEqual([r.body.name, r.body.template_id, r.body.webhook], ['meet-abc', 'made-template', { url: 'https://meet.test/api/webhooks/100ms', headers: { [WEBHOOK_HEADER]: secret } }]);
  assert.equal(claims(r.auth.replace('Bearer ', '')).type, 'management');
});

test('the 100ms template is made once, by itself', async () => {
  await v.createRoom('def', 'Easing');
  await v.createRoom('ghi', 'Typography');
  const made = seen.filter((x) => x.path === '/templates');
  assert.equal(made.length, 1);
  assert.ok(made[0].body.roles.host && made[0].body.roles.recorder && made[0].body.roles['student-mic-cam']);
});

test('join tokens carry the role the server chose', () => {
  const c = claims(v.joinToken('R', 'person', { kind: 'member', media: { mic: true, cam: false, screen: false } }));
  assert.deepEqual([c.type, c.version, c.access_key, c.room_id, c.user_id, c.role], ['app', 2, 'key', 'R', 'person', 'student-mic']);
  assert.ok(c.exp - Date.now() / 1000 <= 3600);
});

test('the template: every role we hand out exists, and only the host can mute or change roles', () => {
  const t = template('x').roles as unknown as Record<string, { publishParams: { allowed: string[] }; permissions: Record<string, boolean>; subscribeParams: { subscribeToRoles: string[] } }>;
  for (const mic of [true, false]) for (const cam of [true, false]) for (const screen of [true, false]) {
    const role = t[v.roleOf({ kind: 'member', media: { mic, cam, screen } })];
    assert.deepEqual(role.publishParams.allowed, [mic && 'audio', cam && 'video', screen && 'screen'].filter(Boolean));
    assert.ok(Object.values(role.permissions).every((p) => p === false));
  }
  assert.deepEqual(t.recorder.publishParams.allowed, []);
  assert.ok(t.recorder.subscribeParams.subscribeToRoles.includes('host') && !t.host.subscribeParams.subscribeToRoles.includes('recorder'));
  assert.deepEqual([t.host.permissions.mute, t.host.permissions.changeRole, t.host.permissions.endRoom], [true, true, false]);
});

test('every template value is inside the limits 100ms documents', () => {
  // docs/server-side/v2/api-reference/policy/create-template-via-api
  type Track = { bitRate: number; frameRate: number; width: number; height: number };
  type Layer = { rid: string; scaleResolutionDownBy: number; maxBitrate: number; maxFramerate: number };
  type R = { priority: number; permissions: Record<string, boolean>; publishParams: { audio: { bitRate: number }; video: Track; screen: Track; simulcast?: { video: { layers: Layer[] } } } };
  const roles = template('x').roles as unknown as Record<string, R>;
  const within = (n: number, a: number, b: number, what: string) => assert.ok(Number.isInteger(n) && n >= a && n <= b, `${what} is ${n}, allowed ${a} to ${b}`);
  for (const [name, r] of Object.entries(roles)) {
    const { audio, video, screen, simulcast } = r.publishParams;
    within(r.priority, 1, 5, `${name} priority`);
    within(audio.bitRate, 16, 128, `${name} audio bitRate`);
    within(video.bitRate, 30, 2000, `${name} video bitRate`);
    within(video.frameRate, 1, 30, `${name} video frameRate`);
    within(video.width, 50, 1920, `${name} video width`);
    within(video.height, 50, 1080, `${name} video height`);
    within(screen.bitRate, 500, 100000, `${name} screen bitRate`);
    within(screen.frameRate, 1, 10, `${name} screen frameRate`); // the docs say 30; the live service refuses more than 10
    within(screen.width, 480, 1920, `${name} screen width`);
    within(screen.height, 270, 1080, `${name} screen height`);
    if (simulcast) assert.ok(simulcast.video.layers.length >= 1 && simulcast.video.layers.length <= 3); // layers are required when simulcast is given
    // These three are ON unless we say otherwise, which would let students record the class
    for (const p of ['browserRecording', 'rtmpStreaming', 'hlsStreaming']) assert.equal(r.permissions[p], false, `${name} ${p}`);
  }
});

test('faces are sent sharp: 720p for the teacher and for students', () => {
  type Layer = { scaleResolutionDownBy: number; maxBitrate: number };
  const roles = template('x').roles as unknown as Record<string, { publishParams: { video: { bitRate: number; height: number }; simulcast: { video: { layers: Layer[] } } } }>;
  const { host, 'student-mic-cam': student } = roles;
  assert.ok(host.publishParams.video.height >= 720 && host.publishParams.video.bitRate >= 1500);
  assert.ok(student.publishParams.video.height >= 720 && student.publishParams.video.bitRate >= 1500);
  // With layers, the browser follows the layer's rate and ignores the track's
  for (const { publishParams: p } of [host, student]) assert.equal(p.simulcast.video.layers[0].maxBitrate, p.video.bitRate);
});

test('two people starting a class at once get one room: 100ms refuses the second, so it’s asked again', async () => {
  const good = process.env.HMS_API_URL;
  let rooms = 0;
  process.env.HMS_API_URL = await serve((q, _b, res) => {
    const clash = q.url === '/rooms' && ++rooms === 1;
    res.writeHead(clash ? 400 : 200).end(JSON.stringify(clash ? { code: 400, message: 'Invalid body param', details: ['duplicate entry'] } : { id: 'the-room' }));
  });
  assert.equal(await v.createRoom('c', 'Class'), 'the-room');
  assert.equal(rooms, 2);
  process.env.HMS_API_URL = good;
});

test('if 100ms refuses the sharp settings, the ones it took before are used', async () => {
  const good = process.env.HMS_API_URL;
  process.env.HMS_API_URL = await serve((q, b, res) => {
    const refuse = q.url === '/templates' && JSON.parse(b.toString()).roles['student-mic-cam'].publishParams.video?.height > 360;
    res.writeHead(refuse ? 400 : 200).end(JSON.stringify(refuse ? { message: 'bitRate too high' } : { id: 'fine' }));
  });
  const notes = new Map<string, string>();
  assert.equal(await hundredms({ get: async (k) => notes.get(k) ?? null, keep: async (k, x) => (notes.set(k, x), x) }).createRoom('c', 'Class'), 'fine');
  process.env.HMS_API_URL = good;
});

test('if 100ms refuses our quality settings, the class still starts with its defaults', async () => {
  const good = process.env.HMS_API_URL;
  const tried: any[] = []; // eslint-disable-line
  process.env.HMS_API_URL = await serve((q, b, res) => {
    const body = JSON.parse(b.toString());
    if (q.url !== '/templates') return void res.writeHead(200).end(JSON.stringify({ id: 'room' }));
    tried.push(body);
    const picky = Boolean(body.roles.host.publishParams.screen);
    res.writeHead(picky ? 400 : 200).end(JSON.stringify(picky ? { code: 400, message: 'Invalid body param' } : { id: 'plain' }));
  });
  const notes = new Map<string, string>();
  const p = hundredms({ get: async (k) => notes.get(k) ?? null, keep: async (k, x) => (notes.set(k, x), x) });
  assert.equal(await p.createRoom('c', 'Class'), 'room');
  assert.equal(tried.length, 3);
  assert.deepEqual(tried[2].roles['student-mic'].publishParams, { allowed: ['audio'] });
  assert.equal(tried[2].roles['student-mic'].permissions.browserRecording, false);
  assert.equal(tried[2].roles.host.permissions.mute, true);
  assert.ok([...notes.values()].some((x) => x.includes('Invalid body param'))); // what was refused is kept, to fix later
  process.env.HMS_API_URL = good;
});

test('refused keys are told apart from an outage', async () => {
  const good = process.env.HMS_API_URL;
  process.env.HMS_API_URL = await serve((_q, _b, res) => void res.writeHead(401).end(JSON.stringify({ code: 401, message: 'Token validation error' })));
  await assert.rejects(v.endRoom('R'), { code: 'video_keys' });
  process.env.HMS_API_URL = good;
  await assert.rejects(v.recordingState('NOPE'), { code: 'video_down' });
});

test('ending a room locks it; recording uses our page', async () => {
  await v.endRoom('R');
  assert.deepEqual([seen.at(-1)!.path, seen.at(-1)!.body.lock], ['/active-rooms/R/end-room', true]);
  assert.equal(await v.startRecording('R', 'https://meet.test/recorder/1?key=k', 'landscape'), '642531cf94091a5af841456d');
  assert.equal(seen.at(-1)!.body.meeting_url, 'https://meet.test/recorder/1?key=k');
  assert.deepEqual(seen.at(-1)!.body.resolution, { width: 1280, height: 720 });
  await v.startRecording('R', 'https://meet.test/recorder/1?key=k', 'portrait');
  assert.deepEqual(seen.at(-1)!.body.resolution, { width: 1080, height: 1920 }); // the tallest 100ms takes
});

test('stopping a recording that has already stopped is not a problem; a real failure still is', async () => {
  const good = process.env.HMS_API_URL;
  const answer = async (status: number, message: string) => {
    process.env.HMS_API_URL = await serve((_q, _b, res) => void res.writeHead(status).end(JSON.stringify({ code: status, message })));
  };
  await answer(404, 'beam not found'); // what 100ms says to a second tap on Stop
  await v.stopRecording('R');
  await answer(404, 'room not found');
  await assert.rejects(v.stopRecording('R'), { code: 'video_down' });
  await answer(500, 'oops');
  await assert.rejects(v.stopRecording('R'), { code: 'video_down' });
  process.env.HMS_API_URL = good;
});

test('a finished recording is the video file, not the chat log', async () => {
  assert.deepEqual(await v.recordingState('J'), { status: 'finished', seconds: 55, bytes: 26361961 });
  assert.equal(await v.recordingUrl('J'), 'https://files/film.mp4');
  assert.deepEqual(await v.recordingState('EMPTY'), { status: 'failed' });
});

const hook = (type: string, data: object, given = secret) =>
  v.readWebhook(new Headers({ [WEBHOOK_HEADER]: given }), JSON.stringify({ version: '2.0', id: 'E', account_id: 'a', timestamp: '2021-11-30T12:59:57Z', type, data }));

test('webhooks without the secret are refused', () => {
  assert.throws(() => hook('peer.join.success', {}, 'wrong'), { code: 'signed_out' });
  assert.throws(() => v.readWebhook(new Headers(), '{}'), { code: 'signed_out' });
});

test('webhooks are read as documented', () => {
  assert.deepEqual(hook('peer.leave.success', { duration: 40, joined_at: '2021-11-30T12:58:49.97291247Z', left_at: '2021-11-30T12:58:58.500451704Z', peer_id: 'P', role: 'student-mic', room_id: 'R', user_id: 'U' }),
    { id: 'E', room: 'R', at: '2021-11-30T12:58:58.500451704Z', type: 'left', person: 'U', peer: 'P', joinedAt: '2021-11-30T12:58:49.97291247Z' });
  assert.deepEqual(hook('beam.recording.success', { beam_id: 'B', duration: 79, recording_id: 'J', recording_path: 's3://b/a.mp4', recording_presigned_url: 'https://f', room_id: 'R', started_at: 's', stopped_at: 't', size: 10024 }),
    { id: 'E', room: 'R', at: '2021-11-30T12:59:57Z', type: 'rec_finished', recording: ['J', 'B'], url: 'https://f', seconds: 79, bytes: 10024, began: 's', stopped: 't' });
  assert.equal((hook('beam.failure', { beam_id: 'B', job_id: 'X', error_message: 'Failed to upload recordings.', room_id: 'R' }) as { reason: string }).reason, 'Failed to upload recordings.');
  assert.equal(hook('hls.started.success', { room_id: 'R' }), null);
});
