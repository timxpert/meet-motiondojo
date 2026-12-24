import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { aClass, freshDb, inHours } from './helpers';
import { FakeVideo, fakeR2, fileServer } from './fakes';
import { Jar, scope } from './next/headers';
import { settle } from './next/server';

const r2 = await fakeR2();
Object.assign(process.env, {
  SUPABASE_SERVICE_ROLE_KEY: 'test-key', APP_URL: 'https://meet.test',
  R2_HOST: r2.url, R2_ACCOUNT_ID: 'a', R2_ACCESS_KEY_ID: 'k', R2_SECRET_ACCESS_KEY: 's',
});
const { db, sql, member } = freshDb('meet_server_test');
const { deps, rpc } = await import('../src/server/deps');
const { startSession, seal, unseal } = await import('../src/server/session');
const { copyRecordings, checkStuck, finishRecordings } = await import('../src/server/recordings');
const video = new FakeVideo();
deps.db = db;
deps.video = video;

const routes = {
  login: await import('../src/app/api/auth/login/route'),
  session: await import('../src/app/api/auth/session/route'),
  classes: await import('../src/app/api/classes/route'),
  one: await import('../src/app/api/classes/[id]/route'),
  enter: await import('../src/app/api/classes/[id]/enter/route'),
  chat: await import('../src/app/api/classes/[id]/chat/route'),
  share: await import('../src/app/api/classes/[id]/share/route'),
  problem: await import('../src/app/api/app-problem/route'),
  faces: await import('../src/app/api/classes/[id]/faces/route'),
  frame: await import('../src/app/api/classes/[id]/frame/route'),
  guest: await import('../src/app/api/guest/route'),
  recorder: await import('../src/app/api/recorder/route'),
  hook: await import('../src/app/api/webhooks/100ms/route'),
  attendance: await import('../src/app/api/attendance/route'),
  download: await import('../src/app/api/recordings/[id]/download/route'),
  cron: await import('../src/app/api/cron/route'),
};
type Handler = (req: Request, ctx: { params: Promise<never> }) => Promise<Response>;

/** Someone with a browser: keeps cookies between requests */
class Browser {
  jar = new Jar();
  async send(h: unknown, body?: unknown, o: { id?: string; method?: string; origin?: string | null; query?: string; raw?: Uint8Array<ArrayBuffer> } = {}) {
    const method = o.method ?? 'POST';
    const headers: Record<string, string> = o.raw ? { 'content-type': 'image/jpeg' } : { 'content-type': 'application/json' };
    if (o.origin !== null) headers.origin = o.origin ?? 'https://meet.test';
    const req = new Request('https://meet.test/api' + (o.query ?? ''), { method, headers, body: method === 'GET' ? undefined : (o.raw ?? JSON.stringify(body ?? {})) });
    const res = await scope.run(this.jar, () => (h as Handler)(req, { params: Promise.resolve({ id: o.id }) as Promise<never> }));
    await settle();
    const text = await res.text();
    return { status: res.status, location: res.headers.get('location'), json: (text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text) as any }; // eslint-disable-line
  }
  static async as(id: string) {
    const b = new Browser();
    await scope.run(b.jar, () => startSession(id));
    return b;
  }
}
const teacherId = await member({ name: 'Ada', role: 'instructor' });
const studentId = await member({ name: 'Sam', student: true, phase: 2 });
const teacher = await Browser.as(teacherId);
const student = await Browser.as(studentId);
const adminId = await member({ name: 'Grand Sensei', sensei: true });
const admin = await Browser.as(adminId);
const form = (over = {}) => ({ ...aClass(), description: '', audiencePhases: [], students: [], guestsAllowed: true, objectives: [], resources: [], ...over });
const schedule = async (over = {}) => (await teacher.send(routes.classes.POST, form(over))).json as { id: string; slug: string };
const tell = (b: Browser, id: string, body: object) => b.send(routes.one.POST, body, { id });
/** Asks to join, then the instructor lets them in */
const letIn = async (b: Browser, id: string) => {
  const { participant } = (await b.send(routes.enter.POST, {}, { id })).json;
  await tell(teacher, id, { type: 'decide', participant, decision: 'admitted' });
};
const hook = (e: object) => new Browser().send(routes.hook.POST, { id: crypto.randomUUID(), at: new Date().toISOString(), ...e }, { origin: null });

test('member ID sign-in: right pair works, wrong ones and repeated guesses do not', async () => {
  const mail = await sql(`select email from auth.users where id = '${studentId}'`);
  const id = await sql(`select student_id from enrolments where email = '${mail}'`);
  const b = new Browser();
  assert.equal((await b.send(routes.login.POST, { email: mail, memberId: 'MD-AAAA-AAAA' })).status, 401);
  assert.equal(b.jar.all.size, 0);
  assert.equal((await b.send(routes.login.POST, { email: mail.toUpperCase(), memberId: id.toLowerCase().replace(/-/g, ' ') })).status, 200);
  assert.equal((await b.send(routes.classes.POST, form())).status, 403); // signed in as a student
  for (let i = 0; i < 8; i++) await b.send(routes.login.POST, { email: 'x@y.z', memberId: 'MD-AAAA-AAAA' });
  assert.equal((await b.send(routes.login.POST, { email: 'x@y.z', memberId: 'MD-AAAA-AAAA' })).status, 429);
  await b.send(routes.session.DELETE, {}, { method: 'DELETE' });
  assert.equal((await b.send(routes.classes.POST, form())).status, 401);
});

test('requests from other sites, signed-out people and edited cookies are refused', async () => {
  assert.equal((await teacher.send(routes.classes.POST, form(), { origin: 'https://evil.test' })).status, 403);
  assert.equal((await teacher.send(routes.classes.POST, form(), { origin: null })).status, 403);
  assert.equal((await new Browser().send(routes.classes.POST, form())).status, 401);
  const b = new Browser();
  b.jar.set('meet_session', Buffer.from(JSON.stringify([teacherId, 9e9])).toString('base64url') + '.nope');
  assert.equal((await b.send(routes.classes.POST, form())).status, 401);
  b.jar.set('meet_session', seal('guest', teacherId, 60)); // a guest token is not a session
  assert.equal((await b.send(routes.classes.POST, form())).status, 401);
  assert.equal(unseal('session', seal('session', 'x', -1)), null);
});

test('bad class details are refused with a clear answer', async () => {
  for (const over of [{ title: 'x' }, { durationMin: 1.5 }, { resources: [{ title: 'a', url: 'javascript:alert(1)' }] }, { startsAt: 'soon' }, { audience: 'world' }])
    assert.equal((await teacher.send(routes.classes.POST, form(over))).status, 400);
});

test('a class from start to finish', async () => {
  const c = await schedule({ startsAt: inHours(1) });
  let s = await student.send(routes.enter.POST, {}, { id: c.slug });
  assert.deepEqual([s.json.state, s.json.token], ['waiting', null]);
  assert.equal((await tell(student, c.id, { type: 'start' })).status, 403);
  assert.equal(video.named('createRoom').length, 0); // refused before a room was made

  assert.equal((await tell(teacher, c.id, { type: 'start' })).status, 200);
  const t = await teacher.send(routes.enter.POST, {}, { id: c.slug });
  assert.match(t.json.token, /\|host$/);
  assert.equal(t.json.roomId, undefined);
  s = await student.send(routes.enter.POST, {}, { id: c.slug });
  assert.deepEqual([s.json.state, s.json.token], ['waiting', null]); // no pass until the instructor says yes
  await letIn(student, c.id);
  s = await student.send(routes.enter.POST, {}, { id: c.slug });
  assert.match(s.json.token, /\|m110$/); // mic and camera, no screen

  // Nothing is recorded by itself. An admin starts it, and asking twice makes one.
  await hook({ type: 'joined', room: 'room-' + c.id, person: t.json.participant, peer: 'pt', joinedAt: new Date().toISOString() });
  assert.equal(video.named('startRecording').length, 0);
  for (const who of [teacher, student]) for (const type of ['record', 'stop-recording']) assert.equal((await tell(who, c.id, { type, shape: 'portrait' })).status, 403);
  await Promise.all([tell(admin, c.id, { type: 'record', shape: 'landscape' }), tell(admin, c.id, { type: 'record', shape: 'landscape' })]);
  const starts = video.named('startRecording');
  assert.equal(starts.length, 1);
  assert.equal(starts[0][3], 'landscape');
  assert.equal((await tell(admin, c.id, { type: 'record' })).status, 400); // portrait or landscape has to be said

  // The recorder's key opens this class only, to watch
  const page = new URL(starts[0][2] as string);
  const key = page.searchParams.get('key');
  assert.match((await new Browser().send(routes.recorder.POST, { classId: c.id, key })).json.token, /\|recorder$/);
  const other = await schedule();
  assert.equal((await new Browser().send(routes.recorder.POST, { classId: other.id, key })).status, 401);

  // Chat goes to the room from the server
  assert.equal((await student.send(routes.chat.POST, { body: 'Good evening' }, { id: c.id })).status, 200);
  const sent = video.named('broadcast').at(-1)!;
  assert.deepEqual([sent[2], (sent[3] as { body: string }).body, 'roomId' in (sent[3] as object)], ['chat', 'Good evening', false]);
  assert.equal((await student.send(routes.chat.POST, { body: 'Hey', kind: 'announcement' }, { id: c.id })).status, 403);

  // Permissions, for everyone and for one person
  const all = await tell(teacher, c.id, { type: 'allow', media: { mic: false } });
  assert.deepEqual(all.json.moves.find((m: { to: string }) => m.to === 'm010'), { from: ['m110'], to: 'm010' });
  await tell(teacher, c.id, { type: 'allow', participant: s.json.participant, peers: ['ps'], media: { screen: true } });
  assert.deepEqual(video.named('changeSeat').at(-1), ['changeSeat', 'room-' + c.id, 'ps', 'm011']);
  assert.equal((await tell(student, c.id, { type: 'allow', media: { mic: true } })).status, 403);

  // Removed: out of the room, and not let back in, even with the old token
  await tell(teacher, c.id, { type: 'decide', participant: s.json.participant, peers: ['ps'], decision: 'removed' });
  assert.equal(video.named('removePeer').at(-1)![2], 'ps');
  assert.equal((await student.send(routes.enter.POST, {}, { id: c.id })).json.state, 'removed');
  await hook({ type: 'joined', room: 'room-' + c.id, person: s.json.participant, peer: 'ps2', joinedAt: new Date().toISOString() });
  assert.equal(video.named('removePeer').at(-1)![2], 'ps2');

  assert.equal((await tell(student, c.id, { type: 'end' })).status, 403);
  assert.equal((await tell(teacher, c.id, { type: 'end' })).status, 200);
  assert.deepEqual(video.calls.slice(-2).map((x) => x[0]), ['stopRecording', 'endRoom']);
});

test('a guest gets into one class, after the instructor lets them in', async () => {
  const c = await schedule();
  await tell(teacher, c.id, { type: 'start' });
  assert.equal((await student.send(routes.share.POST, {}, { id: c.id })).status, 403);
  const link = async () => ((await teacher.send(routes.share.POST, {}, { id: c.id })).json as { link: string }).link;
  const token = (await link()).split('/').pop()!;
  assert.equal((await link()).split('/').pop(), token); // one class, one link
  assert.equal(await sql(`select count(*) from meet_invites where token_hash = '${token}'`), '0'); // only a hash is kept
  const g = new Browser();
  assert.equal((await g.send(routes.guest.POST, { token, name: 'Tola' })).status, 200);
  const k = (await g.send(routes.enter.POST, {}, { id: c.id })).json;
  assert.deepEqual([k.state, k.token], ['waiting', null]);
  await tell(teacher, c.id, { type: 'decide', participant: k.participant, decision: 'admitted' });
  assert.equal((await g.send(routes.enter.POST, {}, { id: c.id })).json.state, 'in');
  const faces = (await g.send(routes.faces.GET, undefined, { id: c.id, method: 'GET' })).json as unknown as Record<string, { name: string }>;
  assert.equal(faces[k.participant as string].name, 'Tola');
  const other = await schedule();
  assert.equal((await g.send(routes.faces.GET, undefined, { id: other.id, method: 'GET' })).status, 404);
  await tell(teacher, c.id, { type: 'guests', allowed: false });
  assert.match(await link(), /\/room\//); // still a link for students, who sign in
  await tell(teacher, c.id, { type: 'guests', allowed: true });
  assert.equal((await g.send(routes.enter.POST, {}, { id: other.id })).status, 404);
  assert.equal((await g.send(routes.classes.POST, form())).status, 401);
});

test('coming back closes the connection a crashed app left behind, and nobody else’s', async () => {
  const c = await schedule();
  await tell(teacher, c.id, { type: 'start' });
  const enter = async (b: Browser, body = {}) => (await b.send(routes.enter.POST, body, { id: c.id })).json;
  await letIn(student, c.id);
  const [ada, sam] = [await enter(teacher), await enter(student)];
  const joined = (person: string, peer: string) => hook({ type: 'joined', room: 'room-' + c.id, person, peer, joinedAt: new Date().toISOString() });
  await joined(ada.participant, 'ada-old');
  await joined(sam.participant, 'sam-1');
  await joined(ada.participant, 'ada-new');
  const closed = () => video.named('removePeer').filter((x) => x[1] === 'room-' + c.id).map((x) => x.slice(2));
  await enter(teacher); // asking alone closes nothing
  assert.deepEqual(closed(), []);
  await enter(teacher, { here: 'ada-new' });
  assert.deepEqual(closed(), [['ada-old', 'elsewhere']]);
  await enter(student, { here: 'sam-1' });
  assert.equal(closed().length, 1);
});

test('when the phone app stops, the reason reaches the admin’s activity list', async () => {
  assert.equal((await new Browser().send(routes.problem.POST, { kind: 'app', why: 'x' })).status, 401);
  assert.equal((await teacher.send(routes.problem.POST, { kind: 'app', why: 'SecurityException at ClassService' })).status, 200);
  assert.equal(await sql(`select detail from meet_activity where action = 'Phone app stopped' and actor = '${teacherId}'`), 'SecurityException at ClassService');
});

test('a new topic reaches everyone in the class', async () => {
  const c = await schedule();
  await tell(teacher, c.id, { type: 'start' });
  assert.equal((await tell(student, c.id, { type: 'rename', title: 'Hacked' })).status, 403);
  assert.equal((await tell(teacher, c.id, { type: 'rename', title: '  ' })).status, 400);
  assert.equal((await tell(teacher, c.id, { type: 'rename', title: ' Camera rigs ' })).status, 200);
  assert.deepEqual(video.named('broadcast').at(-1)!.slice(1), ['room-' + c.id, 'title', { title: 'Camera rigs' }]);
});

const finished = async (url: string, size: number) => {
  const c = await schedule();
  await tell(teacher, c.id, { type: 'start' });
  await tell(admin, c.id, { type: 'record', shape: 'landscape' });
  const rid = await sql(`select id from meet_recordings where class_id = '${c.id}'`);
  await db.rpc('meet_event', { e: { id: crypto.randomUUID(), type: 'rec_finished', room: 'room-' + c.id, at: new Date().toISOString(), recording: ['rec' + video.n], url, seconds: 60, bytes: size } });
  return { c, rid, status: () => sql(`select status from meet_recordings where id = '${rid}'`) };
};

test('a recording is copied to R2 in pieces, stops when time runs out, and carries on', async () => {
  const file = crypto.randomBytes(40 * 1024 * 1024);
  let pieces = 0;
  const real = Date.now;
  let skew = 0;
  Date.now = () => real() + skew;
  const { c, rid, status } = await finished(await fileServer(file, { onPiece: () => { if (++pieces === 2) skew = 10_000; } }), file.length);
  assert.equal(await copyRecordings(5_000), true); // out of time after two pieces
  Date.now = real;
  assert.equal(await status(), 'processing');
  assert.equal(await copyRecordings(60_000), false);
  assert.equal(pieces, 3); // nothing was copied twice
  assert.equal(await status(), 'ready');
  assert.ok(r2.objects.get(`recordings/${c.id}/${rid}.mp4`)!.equals(file));
});

test('admins download the video or the audio; nobody else can', async () => {
  const file = readFileSync('tests/fixtures/class.mp4');
  const { rid, status } = await finished(await fileServer(file), file.length);
  const get = (b: Browser, type: string) => b.send(routes.download.GET, null, { id: rid, method: 'GET', query: `?type=${type}` });
  assert.equal((await get(admin, 'video')).status, 404); // not saved yet
  await finishRecordings(60_000);
  assert.equal(await status(), 'ready');
  for (const type of ['video', 'audio']) {
    const r = await get(admin, type);
    assert.equal(r.status, 302);
    const link = new URL(r.location!);
    const name = link.searchParams.get('response-content-disposition')!;
    assert.match(name, type === 'video' ? /^attachment; filename="Alight Motion Advanced, \d{4}-\d\d-\d\d\.mp4"/ : /^attachment; filename="Alight Motion Advanced, \d{4}-\d\d-\d\d\.m4a"/);
    const got = Buffer.from(await (await fetch(link)).arrayBuffer());
    if (type === 'video') assert.ok(got.equals(file));
    else assert.ok(got.includes(readFileSync('tests/fixtures/class.audio-packets')));
    assert.equal((await get(teacher, type)).status, 403);
    assert.equal((await get(student, type)).status, 403);
    assert.equal((await get(new Browser(), type)).status, 401);
  }
  assert.equal((await get(admin, 'exe')).status, 400);
});

test('when the sound can’t be separated, the video is still there and the admin is told', async () => {
  const file = readFileSync('tests/fixtures/class-fragmented.mp4');
  const { rid, status } = await finished(await fileServer(file), file.length);
  await finishRecordings(60_000);
  assert.equal(await status(), 'ready');
  assert.equal(await sql(`select audio_status from meet_recordings where id = '${rid}'`), 'failed');
  assert.equal((await admin.send(routes.download.GET, null, { id: rid, method: 'GET', query: '?type=video' })).status, 302);
});

test('an expired link is replaced with a fresh one', async () => {
  const file = crypto.randomBytes(1000);
  video.url = await fileServer(file);
  const { status } = await finished(await fileServer(file, { expired: true }), 1000);
  await copyRecordings(20_000);
  assert.equal(await status(), 'ready');
});

test('a recording that cannot be saved never becomes ready', async () => {
  video.url = await fileServer(Buffer.alloc(0), { expired: true });
  const { rid, status } = await finished(video.url, 5);
  await copyRecordings(20_000);
  assert.equal(await status(), 'processing'); // will be tried again later
  await sql(`update meet_recording_jobs set attempts = 11, locked_until = null where recording_id = '${rid}'`);
  await copyRecordings(20_000);
  assert.equal(await status(), 'failed');
});

test('when the recorder will not start, the class carries on and the admin can try again', async () => {
  video.failRecording = true;
  const c = await schedule();
  await tell(teacher, c.id, { type: 'start' });
  assert.equal((await tell(admin, c.id, { type: 'record', shape: 'landscape' })).status, 200);
  assert.equal(await sql(`select string_agg(status, ',') from meet_recordings where class_id = '${c.id}'`), 'failed');
  video.failRecording = false;
  await tell(admin, c.id, { type: 'record', shape: 'landscape' });
  assert.equal(await sql(`select string_agg(status, ',' order by requested_at) from meet_recordings where class_id = '${c.id}'`), 'failed,requested');
  const rid = await sql(`select id from meet_recordings where class_id = '${c.id}' and status = 'requested'`);
  video.state = { status: 'finished', seconds: 9, bytes: 9 }; // its webhook got lost
  await checkStuck([{ id: rid, provider: 'recX' }]);
  assert.equal(await sql(`select status from meet_recordings where id = '${rid}'`), 'processing');
});

test('when the video service refuses, the admin can read why', async () => {
  const c = await schedule();
  const real = video.createRoom;
  const { AppError } = await import('../src/server/errors');
  video.createRoom = async () => { throw new AppError('video_down', 'POST /templates 400: priority must be 1 to 5'); };
  const r = await tell(teacher, c.id, { type: 'start' });
  video.createRoom = real;
  assert.deepEqual([r.status, r.json.error, JSON.stringify(r.json).includes('priority')], [502, 'video_down', false]);
  assert.equal(await sql(`select detail from meet_activity where action = 'Problem' order by id desc limit 1`), 'video_down: POST /templates 400: priority must be 1 to 5');
});

test('thumbnails must be small JPEGs from the class’s instructor', async () => {
  const c = await schedule();
  const jpg = new Uint8Array([0xff, 0xd8, 1, 2, 3]);
  assert.equal((await teacher.send(routes.frame.POST, null, { id: c.id, raw: new Uint8Array([1, 2]) })).status, 400);
  assert.equal((await student.send(routes.frame.POST, null, { id: c.id, raw: jpg })).status, 403);
  assert.equal((await teacher.send(routes.frame.POST, null, { id: c.id, raw: jpg })).status, 200);
  assert.ok(r2.objects.has(`thumbnails/${c.id}.jpg`));
});

test('attendance export: right people only, and names cannot run as spreadsheet formulas', async () => {
  const c = await schedule();
  await tell(teacher, c.id, { type: 'start' });
  await sql(`update profiles set name = '=HYPERLINK("x")' where id = '${studentId}'`);
  const k = (await student.send(routes.enter.POST, {}, { id: c.id })).json;
  await hook({ type: 'joined', room: 'room-' + c.id, person: k.participant, peer: 'csv', joinedAt: new Date().toISOString() });
  const res = await teacher.send(routes.attendance.GET, null, { method: 'GET', query: '?class=' + c.id });
  assert.match(res.json, /"'=HYPERLINK\(""x""\)"/);
  assert.equal((await student.send(routes.attendance.GET, null, { method: 'GET', query: '?class=' + c.id })).status, 403);
  assert.equal((await teacher.send(routes.attendance.GET, null, { method: 'GET' })).status, 403);
});

test('alerts: each email goes out once, and a failed batch is tried again later', async () => {
  const { deliver } = await import('../src/server/deliver');
  await sql(`update meet_deliveries set sent_at = now()`);
  await schedule({ title: 'Graph <editor>' });
  await sql(`delete from meet_deliveries where channel = 'push'`);
  await sql(`update meet_deliveries set sent_at = null, attempts = 0, next_at = now() where payload ->> 'title' like '%Graph%'`);
  const real = globalThis.fetch;
  const sent: { subject: string; html: string }[] = [];
  let status = 500;
  process.env.RESEND_API_KEY = 'k';
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://api.resend.com/emails/batch');
    if (status === 200) sent.push(...JSON.parse(init.body as string));
    return new Response('{}', { status });
  }) as typeof fetch;
  await deliver(1000);
  status = 200;
  assert.equal(await deliver(1000), 0); // waits before trying again
  await sql(`update meet_deliveries set next_at = now() where sent_at is null`);
  await deliver(1000);
  await deliver(1000);
  globalThis.fetch = real;
  delete process.env.RESEND_API_KEY;
  assert.equal(sent.length, 1); // one student
  assert.match(sent[0].subject, /^New class: Graph <editor>$/);
  assert.match(sent[0].html, /Graph &lt;editor&gt;[\s\S]*https:\/\/meet\.test\/classes\/graph-editor/);
});

test('a class with a working instructor stays open even when no webhooks arrive', async () => {
  const desk = await import('../src/app/api/classes/[id]/desk/route');
  const c = await schedule();
  await tell(teacher, c.id, { type: 'start' });
  await teacher.send(routes.enter.POST, {}, { id: c.id });
  await sql(`update meet_classes set started_at = now() - interval '1 hour' where id = '${c.id}'`);
  await sql(`update meet_participants set last_seen_at = now() - interval '1 hour' where class_id = '${c.id}'`);
  await teacher.send(desk.GET, null, { id: c.id, method: 'GET' }); // their classroom asks this every 5 seconds
  await db.rpc('meet_tick');
  assert.equal(await sql(`select status from meet_classes where id = '${c.id}'`), 'live');
  await sql(`update meet_participants set last_seen_at = now() - interval '1 hour' where class_id = '${c.id}'`);
  await db.rpc('meet_tick');
  assert.equal(await sql(`select status from meet_classes where id = '${c.id}'`), 'ended');
});

test('the timer needs its secret', async () => {
  const call = (auth: string) => routes.cron.GET(new Request('https://meet.test/api/cron', { headers: { authorization: auth } }));
  assert.equal((await call('Bearer null')).status, 401); // cron.sql not run yet
  await sql(`insert into meet_private values ('timer', 'cron')`);
  assert.equal((await call('Bearer nope')).status, 401);
  await sql(`update meet_deliveries set sent_at = now()`); // no phones or inboxes in this test
  assert.equal((await call('Bearer cron')).status, 200);
});

test('a recording’s files are deleted from storage 5 days after they were saved, and the page says so', async () => {
  const run = () => routes.cron.GET(new Request('https://meet.test/api/cron', { headers: { authorization: 'Bearer cron' } }));
  const make = async (days: number) => {
    const c = await schedule();
    const [id, video_, sound] = [crypto.randomUUID(), `recordings/${c.id}/v.mp4`, `recordings/${c.id}/v.m4a`];
    for (const k of [video_, sound]) r2.objects.set(k, Buffer.from('x'));
    await sql(`insert into meet_recordings (id, class_id, status, storage_key, size_bytes, duration_s, started_at, ready_at, audio_status, audio_key, audio_bytes)
      values ('${id}', '${c.id}', 'ready', '${video_}', 1, 600, now(), now() - interval '${days} days', 'ready', '${sound}', 1)`);
    return { id, class: c.id, keys: [video_, sound] };
  };
  const old = await make(5.1);
  const recent = await make(4.9);
  const minutes = () => sql(`select meet_usage(now() - interval '1 hour', now() + interval '1 hour') ->> 'recordingMinutes'`);
  const before = await minutes();
  assert.equal((await run()).status, 200);
  assert.deepEqual([...old.keys, ...recent.keys].map((k) => r2.objects.has(k)), [false, false, true, true]);
  const get = (rid: string) => rpc<{ status: string; storageKey: string | null; audio: string; deletesAt: string }>('meet_recording_get', { actor: adminId, rid });
  const [gone, kept] = [await get(old.id), await get(recent.id)];
  assert.deepEqual([gone.status, gone.storageKey, gone.audio, gone.deletesAt], ['deleted', null, 'none', null]);
  assert.equal(kept.status, 'ready');
  assert.ok(Math.abs(+new Date(kept.deletesAt) - Date.now() - 0.1 * 86400_000) < 60_000);
  assert.equal(await minutes(), before); // what it cost to record still counts
  const list = await rpc<{ items: { id: string }[] }>('meet_recording_list', { actor: adminId, f: { all: true }, page: 1, size: 50 });
  assert.deepEqual([old, recent].map((r) => list.items.some((i) => i.id === r.id)), [false, true]);
});
