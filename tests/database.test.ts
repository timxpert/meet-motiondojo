import test from 'node:test';
import assert from 'node:assert/strict';
import { aClass, code, freshDb, inHours } from './helpers';

const { rpc, as, sql, member } = freshDb('meet_db_test');
type Card = { id: string; slug: string; status: string; title: string };
type Knock = { state: string; roomId: string | null; participant: string; media: Record<string, boolean>; kind: string };

const sensei = await member({ name: 'Grand Sensei', sensei: true });
const ada = await member({ name: 'Ada', student: true, role: 'instructor' });
const ben = await member({ name: 'Ben', role: 'instructor' });
const s1 = await member({ name: 'Phase One', student: true, phase: 1 });
const s2 = await member({ name: 'Phase Two', student: true, phase: 2 });
const visitor = await member({ name: 'Visitor' });

const schedule = (actor: string, over = {}) => rpc<Card>('meet_class_save', { actor, cid: null, d: aClass(over) });
const live = async (actor: string, over = {}) => {
  const c = await schedule(actor, over);
  await rpc('meet_set_room', { cid: c.id, room: 'room-' + c.id });
  await rpc('meet_class_start', { actor, cid: c.id });
  return c;
};
const knock = (actor: string | null, ref: string, guest: string | null = null) => rpc<Knock>('meet_knock', { actor, guest, ref });
/** Asks to join, and the instructor says yes */
const letIn = async (actor: string, ref: string) => {
  const { participant } = await knock(actor, ref);
  await sql(`update meet_participants set admission = 'admitted' where id = '${participant}'`);
  return knock(actor, ref);
};
let n = 0;
const event = (c: Card, type: string, over = {}) => rpc<Record<string, unknown>>('meet_event', { e: { id: 'e' + ++n, type, room: 'room-' + c.id, at: new Date().toISOString(), ...over } });

test('browsers cannot call any meet_ function or read any meet_ table', async () => {
  const open = await sql(`select count(*) from pg_proc where proname like 'meet\\_%' and (has_function_privilege('anon', oid, 'execute') or has_function_privilege('authenticated', oid, 'execute'))`);
  assert.equal(open, '0');
  const tables = await sql(`select count(*) from information_schema.role_table_grants where table_name like 'meet\\_%' and grantee in ('anon', 'authenticated')`);
  assert.equal(tables, '0');
  assert.equal(await sql(`select count(*) from pg_class where relname like 'meet\\_%' and relkind = 'r' and not relrowsecurity`), '0');
  assert.notEqual(await code(as('authenticated')('meet_me', { actor: sensei })), 'ok');
});

test('roles come from Connect: sensei is admin, appointed people teach, visitors and banned students are kept out', async () => {
  const role = async (id: string) => (await rpc<{ role: string }>('meet_me', { actor: id })).role;
  assert.equal(await role(sensei), 'admin');
  assert.equal(await role(ada), 'instructor');
  assert.equal(await role(s1), 'student');
  assert.equal(await code(rpc('meet_me', { actor: visitor })), 'no_access');
  const bad = await member({ name: 'Banned', student: true });
  await sql(`update profiles set banned_at = now() where id = '${bad}'`);
  assert.equal(await code(rpc('meet_me', { actor: bad })), 'no_access');
});

test('only an admin appoints instructors', async () => {
  assert.equal(await code(rpc('meet_set_role', { actor: ada, uid: s1, role: 'instructor' })), 'not_allowed');
  assert.equal(await code(rpc('meet_set_role', { actor: s1, uid: s1, role: 'admin' })), 'not_allowed');
  const x = await member({ name: 'New Teacher', student: true });
  await rpc('meet_set_role', { actor: sensei, uid: x, role: 'instructor' });
  assert.equal((await rpc<{ role: string }>('meet_me', { actor: x })).role, 'instructor');
  await rpc('meet_set_role', { actor: sensei, uid: x, role: 'student' });
  assert.equal((await rpc<{ role: string }>('meet_me', { actor: x })).role, 'student');
});

test('students cannot schedule, and an instructor can only change their own classes', async () => {
  assert.equal(await code(schedule(s1)), 'not_allowed');
  const c = await schedule(ada);
  assert.equal(c.slug, 'alight-motion-advanced');
  assert.notEqual((await schedule(ada)).slug, c.slug);
  assert.equal(await code(rpc('meet_class_save', { actor: ben, cid: c.id, d: aClass() })), 'not_allowed');
  assert.equal(await code(rpc('meet_class_cancel', { actor: s1, cid: c.id })), 'not_allowed');
  assert.equal(await code(rpc('meet_class_save', { actor: sensei, cid: c.id, d: aClass({ title: 'Renamed' }) })), 'ok');
  assert.equal(await code(schedule(ada, { startsAt: inHours(-3) })), 'in_the_past');
  assert.equal(await code(schedule(ada, { durationMin: 5 })), 'bad_input');
});

test('the topic can change at any time, by whoever runs the class, and the link stays the same', async () => {
  const c = await live(ada, { title: 'Dojo’s Meet' });
  const rename = (actor: string, title: string) => rpc<string | null>('meet_class_rename', { actor, cid: c.id, title });
  assert.equal(await code(rename(s1, 'Mine now')), 'not_allowed');
  assert.equal(await code(rename(ben, 'Mine now')), 'not_allowed');
  assert.equal(await code(rename(ada, 'x')), 'bad_input');
  assert.ok(await rename(ada, 'Null objects')); // the room to tell
  assert.equal((await rpc<{ class: Card }>('meet_knock', { actor: s1, guest: null, ref: c.slug })).class.title, 'Null objects');
  await rpc('meet_class_end', { actor: ada, cid: c.id });
  assert.equal(await rename(sensei, 'Null objects, part 1'), null); // over: nobody to tell
  assert.equal(await sql(`select title from meet_classes where id = '${c.id}'`), 'Null objects, part 1');
});

test('a class for phase 2 is invisible to phase 1, in lists, pages and rooms', async () => {
  const c = await live(ada, { title: 'Phase two only', audience: 'phases', audiencePhases: [2] });
  const titles = async (a: string) => (await rpc<{ items: Card[] }>('meet_class_list', { actor: a, scope: 'upcoming', mine: false, page: 1, size: 50 })).items.map((i) => i.title);
  assert.ok((await titles(s2)).includes('Phase two only'));
  assert.ok(!(await titles(s1)).includes('Phase two only'));
  assert.equal(await code(rpc('meet_class_get', { actor: s1, ref: c.slug })), 'not_found');
  assert.equal(await code(knock(s1, c.slug)), 'not_found');
  assert.equal((await knock(s2, c.slug)).state, 'waiting');
});

test('a class for picked students opens only to them', async () => {
  const c = await live(ada, { audience: 'selected', students: [s1] });
  assert.equal((await knock(s1, c.id)).state, 'waiting');
  assert.equal(await code(knock(s2, c.id)), 'not_found');
  assert.equal(await code(schedule(ada, { audience: 'selected' })), 'pick_students');
});

test('students wait until the instructor starts; the room id only exists once they are in', async () => {
  const c = await schedule(ada);
  const before = await knock(s1, c.slug);
  assert.deepEqual([before.state, before.roomId], ['waiting', null]);
  assert.equal(await code(rpc('meet_class_start', { actor: s1, cid: c.id })), 'not_allowed');
  await rpc('meet_set_room', { cid: c.id, room: 'r1' });
  const starts = await Promise.all([1, 2, 3].map(() => rpc<{ first: boolean }>('meet_class_start', { actor: ada, cid: c.id })));
  assert.equal(starts.filter((s) => s.first).length, 1);
  const asking = await knock(s1, c.slug);
  assert.deepEqual([asking.state, asking.roomId], ['waiting', null]); // started, but nobody has said yes
  const inside = await letIn(s1, c.slug);
  assert.deepEqual([inside.state, inside.roomId], ['in', 'r1']);
  assert.ok(!JSON.stringify(await rpc('meet_class_get', { actor: s1, ref: c.id })).includes('r1"'));
});

test('nobody but the instructor walks in: let in, turn away, remove; a removed student stays out', async () => {
  const c = await live(ada);
  const k = await knock(s1, c.id);
  assert.equal(k.state, 'waiting');
  assert.equal(await code(rpc('meet_decide', { actor: s1, cid: c.id, pid: k.participant, decision: 'admitted' })), 'not_allowed');
  assert.equal((await rpc<unknown[]>('meet_waiting', { actor: ada, cid: c.id })).length, 1);
  await rpc('meet_decide', { actor: ada, cid: c.id, pid: k.participant, decision: 'admitted' });
  assert.equal((await knock(s1, c.id)).state, 'in'); // and coming back later doesn't ask again
  assert.equal((await rpc<unknown[]>('meet_waiting', { actor: ada, cid: c.id })).length, 0);
  await rpc('meet_decide', { actor: ada, cid: c.id, pid: k.participant, decision: 'removed' });
  assert.equal((await knock(s1, c.id)).state, 'removed');
  assert.equal((await event(c, 'joined', { person: k.participant, peer: 'sneaky', joinedAt: new Date().toISOString() })).removePeer, 'sneaky');
});

test('the joining link: guests ask, the instructor lets them in, and it opens one class only', async () => {
  const c = await live(ada);
  const other = await live(ada);
  const share = (actor: string, hash = 'h1') => rpc('meet_share', { actor, cid: c.id, hash });
  assert.equal(await code(share(s1)), 'not_allowed');
  assert.equal(await code(share(ada)), 'ok');
  assert.equal(await code(share(ada)), 'ok'); // the same link again
  await sql(`update profiles set avatar_url = 'https://x/ada.jpg' where id = '${ada}'`);
  const seen = await rpc<Record<string, unknown>>('meet_invite_peek', { hash: 'h1' });
  assert.deepEqual([seen.live, seen.photo], [true, 'https://x/ada.jpg']); // whose class it is, and that it's on
  await sql(`update profiles set avatar_url = null where id = '${ada}'`);
  const g = await rpc<{ participant: string }>('meet_invite_accept', { hash: 'h1', guest_name: 'Tola' });
  assert.equal((await knock(null, c.id, g.participant)).state, 'waiting');
  assert.equal(await code(knock(null, other.id, g.participant)), 'not_found');
  await rpc('meet_decide', { actor: ada, cid: c.id, pid: g.participant, decision: 'admitted' });
  assert.equal((await knock(null, c.id, g.participant)).state, 'in');
  await rpc('meet_guests', { actor: ada, cid: c.id, allowed: false });
  assert.equal(await code(knock(null, c.id, g.participant)), 'bad_invite');
  assert.equal(await code(rpc('meet_invite_accept', { hash: 'h1', guest_name: 'Late' })), 'bad_invite');
  await sql(`update meet_classes set guests_allowed = true where id = '${c.id}'`);
  await sql(`update meet_invites set expires_at = now() - interval '1 minute' where class_id = '${c.id}'`);
  assert.equal(await code(rpc('meet_invite_accept', { hash: 'h1', guest_name: 'Late' })), 'bad_invite');
});

test('a student outside the audience can still come as a guest, but only when let in', async () => {
  const c = await live(ada, { audience: 'phases', audiencePhases: [2] });
  assert.equal(await rpc('meet_may_attend', { actor: s1, ref: c.slug }), false);
  assert.equal(await rpc('meet_may_attend', { actor: s2, ref: c.slug }), true);
  await rpc('meet_share', { actor: ada, cid: c.id, hash: 'h9' });
  const g = await rpc<{ participant: string }>('meet_invite_accept', { hash: 'h9', guest_name: 'Phase One' });
  const k = await knock(s1, c.id, g.participant);
  assert.deepEqual([k.state, k.kind], ['waiting', 'guest']);
});

test('an instant class alerts nobody', async () => {
  const c = await live(ada, { title: 'Quick one', instant: true, startsAt: new Date().toISOString() });
  assert.equal(await sql(`select count(*) from meet_notifications where title like '%Quick one%'`), '0');
  assert.equal((await knock(s1, c.slug)).state, 'waiting'); // but it still asks who may come in
});

test('mic, camera and screen permissions: for everyone, then for one person, then everyone again', async () => {
  const c = await live(ada);
  const k = await knock(s1, c.id);
  assert.deepEqual(k.media, { mic: true, cam: true, screen: false });
  await rpc('meet_allow', { actor: ada, cid: c.id, pid: null, patch: { mic: false } });
  assert.equal((await knock(s1, c.id)).media.mic, false);
  await rpc('meet_allow', { actor: ada, cid: c.id, pid: k.participant, patch: { mic: true, screen: true } });
  assert.deepEqual((await knock(s1, c.id)).media, { mic: true, cam: true, screen: true });
  assert.equal((await knock(s2, c.id)).media.mic, false);
  await rpc('meet_allow', { actor: ada, cid: c.id, pid: null, patch: { mic: false } });
  assert.equal((await knock(s1, c.id)).media.mic, false);
  assert.equal(await code(rpc('meet_allow', { actor: s1, cid: c.id, pid: null, patch: { mic: true } })), 'not_allowed');
});

test('chat stays in the class, and the instructor can pause it', async () => {
  const c = await live(ada);
  await knock(ada, c.id);
  const say = (a: string, body: string, kind = 'message') => rpc('meet_chat_post', { actor: a, guest: null, cid: c.id, body, kind });
  assert.equal(await code(say(s1, 'hi')), 'not_found'); // never entered
  await knock(s1, c.id);
  assert.equal(await code(say(s1, 'hi')), 'not_in_class'); // still outside
  await letIn(s1, c.id);
  assert.equal(await code(say(s1, 'hi')), 'ok');
  assert.equal(await code(say(s1, 'Listen up', 'announcement')), 'not_allowed');
  assert.equal(await code(say(ada, 'Welcome', 'announcement')), 'ok');
  await rpc('meet_chat_open', { actor: ada, cid: c.id, open_: false });
  assert.equal(await code(say(s1, 'still here?')), 'chat_closed');
  assert.equal(await code(say(ada, 'Back soon')), 'ok');
  assert.equal(await code(rpc('meet_chat_list', { actor: s2, guest: null, cid: c.id })), 'not_found');
  assert.equal((await rpc<unknown[]>('meet_chat_list', { actor: s1, guest: null, cid: c.id })).length, 3);
});

test('people in a class show the name and photo they have in Connect right now', async () => {
  const c = await live(ada);
  await knock(ada, c.id);
  const k = await knock(s1, c.id);
  type Faces = Record<string, { name: string; photo: string | null }>;
  const faces = (actor: string) => rpc<Faces>('meet_faces', { actor, guest: null, cid: c.id });
  const before = await sql(`select name from profiles where id = '${s1}'`);
  await sql(`update profiles set name = 'New Name', avatar_url = 'https://x.test/new.jpg' where id = '${s1}'`);
  assert.equal((await rpc<{ photo: string }[]>('meet_waiting', { actor: ada, cid: c.id }))[0].photo, 'https://x.test/new.jpg');
  assert.equal(await code(faces(s1)), 'not_in_class'); // still waiting outside
  assert.equal((await faces(ada))[k.participant], undefined);
  await rpc('meet_decide', { actor: ada, cid: c.id, pid: k.participant, decision: 'admitted' });
  assert.deepEqual((await faces(ada))[k.participant], { name: 'New Name', photo: 'https://x.test/new.jpg' });
  assert.equal(((await knock(s1, c.id)) as unknown as { photo: string }).photo, 'https://x.test/new.jpg');
  assert.equal(await code(faces(s2)), 'not_found'); // never came
  assert.deepEqual((await rpc<{ faces: Faces }>('meet_recorder_room', { cid: c.id })).faces[k.participant], { name: 'New Name', photo: 'https://x.test/new.jpg' });
  await sql(`update profiles set name = '${before}', avatar_url = null where id = '${s1}'`);
});

test('attendance counts real connections only, merges overlaps and survives webhooks out of order', async () => {
  const c = await live(ada);
  const k = await knock(s1, c.id);
  await knock(s2, c.id); // opened the page, never connected
  const t = (m: number) => new Date(Date.UTC(2027, 0, 1, 10, m)).toISOString();
  const at = (type: string, peer: string, from: number, to?: number) => event(c, type, { person: k.participant, peer, joinedAt: t(from), at: t(to ?? from) });
  await at('left', 'p1', 0, 10); // leave arrives before its join
  await at('joined', 'p1', 0);
  await at('joined', 'p2', 20);
  await at('left', 'p2', 20, 50);
  await at('joined', 'p3', 30); // second tab, inside p2
  await at('left', 'p3', 30, 40);
  const rep = await rpc<{ rows: { name: string; seconds: number; reconnects: number }[]; expected: number }>('meet_attendance_report', { actor: ada, cid: c.id });
  assert.equal(rep.rows.length, 1);
  assert.deepEqual([rep.rows[0].name, rep.rows[0].seconds, rep.rows[0].reconnects], ['Phase One', 40 * 60, 2]);
  assert.equal(await code(rpc('meet_attendance_report', { actor: ben, cid: c.id })), 'not_allowed');
  assert.equal(await code(rpc('meet_attendance_export', { actor: ada, from_: null, to_: null })), 'not_allowed');
  assert.equal((await rpc<{ total: number }>('meet_attendance_list', { actor: s2, page: 1 })).total, 0);
});

test('the same webhook twice changes nothing the second time', async () => {
  const c = await live(ada);
  const e = { id: 'same', type: 'closed', room: 'room-' + c.id, at: new Date().toISOString() };
  await rpc('meet_event', { e });
  assert.deepEqual(await rpc('meet_event', { e }), { repeat: true });
});

test('recording: one at a time, and nothing is ready until the saved file is confirmed', async () => {
  const c = await live(ada);
  const ids = (await Promise.all([1, 2, 3].map(() => rpc<string | null>('meet_recording_request', { actor: sensei, cid: c.id })))).filter(Boolean);
  assert.equal(ids.length, 1);
  const id = ids[0]!;
  assert.equal(await code(rpc('meet_recording_request', { actor: ada, cid: c.id })), 'not_allowed'); // teaches the class, but isn't an admin
  assert.equal(await code(rpc('meet_recording_request', { actor: s1, cid: c.id })), 'not_allowed');
  const status = async () => (await rpc<{ status: string }>('meet_recording_get', { actor: sensei, rid: id })).status;
  assert.equal(await status(), 'requested');
  await event(c, 'rec_started', { recording: ['b1'] });
  assert.equal(await status(), 'recording');
  assert.equal((await event(c, 'rec_finished', { recording: ['b1'], url: 'https://x/f.mp4', seconds: 60, bytes: 100 })).copy, true);
  assert.equal(await status(), 'processing');
  const job = await rpc<{ id: string }>('meet_copy_claim', { seconds: 60 });
  assert.equal(job.id, id);
  assert.equal(await rpc('meet_copy_claim', { seconds: 60 }), null); // locked
  await rpc('meet_copy_done', { rid: id, key: 'recordings/x.mp4', bytes: 100 });
  assert.equal(await status(), 'ready');
});

test('recordings are for admins only: not students, not the instructor who taught the class', async () => {
  const c = await live(ada, { title: 'Private recording' });
  const id = (await rpc<string | null>('meet_recording_request', { actor: sensei, cid: c.id }))!;
  await event(c, 'rec_finished', { recording: ['pr'], url: 'u', seconds: 60, bytes: 100 });
  await rpc('meet_copy_done', { rid: id, key: 'recordings/pr.mp4', bytes: 100 });
  for (const a of [s1, ada]) {
    assert.equal(await code(rpc('meet_recording_get', { actor: a, rid: id })), 'not_allowed');
    assert.equal(await code(rpc('meet_recording_list', { actor: a, f: {}, page: 1, size: 10 })), 'not_allowed');
    assert.equal(await code(rpc('meet_recording_delete', { actor: a, rid: id })), 'not_allowed');
    assert.equal(await code(rpc('meet_recording_retry', { actor: a, rid: id })), 'not_allowed');
  }
  assert.deepEqual((await rpc<{ recordings: unknown[] }>('meet_class_get', { actor: s1, ref: c.id })).recordings, []);
  assert.equal(await code(rpc('meet_recording_get', { actor: sensei, rid: id })), 'ok');
  const told = async (a: string) => (await rpc<{ title: string }[]>('meet_notifications_list', { actor: a, before: null })).some((n) => n.title.includes('Private recording') && n.title.startsWith('Recording ready'));
  assert.deepEqual([await told(sensei), await told(s1), await told(ada)], [true, false, false]);
});

test('nothing is recorded until an admin asks, and people are told only while it runs', async () => {
  const c = await live(ada);
  const k = await knock(ada, c.id);
  assert.deepEqual(await event(c, 'joined', { person: k.participant, peer: 'rh1', joinedAt: new Date().toISOString() }), {});
  const see = async (a: string) => (await knock(a, c.id)) as unknown as { recording: boolean; canRecord: boolean };
  assert.deepEqual([(await see(ada)).canRecord, (await see(sensei)).canRecord, (await see(s1)).canRecord], [false, true, false]);
  assert.equal((await see(s1)).recording, false);
  const recorded = async () => (await rpc<{ recorded: boolean }>('meet_class_get', { actor: s1, ref: c.id })).recorded;
  assert.equal(await recorded(), false);
  await rpc('meet_recording_request', { actor: sensei, cid: c.id });
  await event(c, 'rec_started', { recording: ['z'] });
  assert.equal((await see(s1)).recording, true);
  await event(c, 'rec_failed', { recording: ['z'], reason: 'Browser crashed' });
  assert.equal((await see(s1)).recording, false);
  assert.ok(await rpc('meet_recording_request', { actor: sensei, cid: c.id })); // and again, whenever they like
  await event(c, 'rec_finished', { recording: ['y'], url: 'u', seconds: 5, bytes: 5 });
  assert.equal(await recorded(), true);
});

test('coming back to a class carries on from the time already spent', async () => {
  const c = await live(ada);
  const k = await knock(s1, c.id);
  const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  assert.equal((k as unknown as { spentS: number }).spentS, 0);
  await event(c, 'joined', { person: k.participant, peer: 'back1', joinedAt: ago(30) });
  await event(c, 'left', { person: k.participant, peer: 'back1', joinedAt: ago(30), at: ago(10) });
  assert.equal(((await knock(s1, c.id)) as unknown as { spentS: number }).spentS, 1200);
});

test('ending a class closes attendance, guest links and the door', async () => {
  const c = await live(ada);
  const k = await knock(s1, c.id);
  await event(c, 'joined', { person: k.participant, peer: 'q1', joinedAt: new Date(Date.now() - 60e3).toISOString() });
  assert.equal(await code(rpc('meet_class_end', { actor: s1, cid: c.id })), 'not_allowed');
  await rpc('meet_class_end', { actor: ada, cid: c.id });
  assert.equal((await knock(s1, c.id)).state, 'over');
  const rep = await rpc<{ rows: { leftAt: string | null }[] }>('meet_attendance_report', { actor: ada, cid: c.id });
  assert.ok(rep.rows[0].leftAt);
});

test('notifications: scheduled, moved and cancelled reach only the class’s students', async () => {
  const mine = async (a: string, t: string) => (await rpc<{ title: string }[]>('meet_notifications_list', { actor: a, before: null })).filter((x) => x.title.endsWith(t)).map((x) => x.title.split(':')[0]).reverse();
  const c = await schedule(ada, { title: 'Null objects', audience: 'phases', audiencePhases: [2] });
  await rpc('meet_class_save', { actor: ada, cid: c.id, d: aClass({ title: 'Null objects', audience: 'phases', audiencePhases: [2], startsAt: inHours(30) }) });
  await rpc('meet_class_cancel', { actor: ada, cid: c.id });
  assert.deepEqual(await mine(s2, 'Null objects'), ['New class', 'Moved', 'Cancelled']);
  assert.deepEqual(await mine(s1, 'Null objects'), []);
});

test('the timer sends one reminder, and closes a class everyone left', async () => {
  const soon = await schedule(ada, { title: 'Soon', startsAt: inHours(0.3) });
  const c = await live(ada, { title: 'Forgotten' });
  await sql(`update meet_classes set started_at = now() - interval '2 hours' where id = '${c.id}'`);
  const r = await rpc<{ closeRooms: string[] }>('meet_tick');
  assert.ok(r.closeRooms.includes('room-' + c.id));
  await rpc('meet_tick');
  assert.equal(await sql(`select count(*) from meet_notifications where user_id = '${s1}' and kind = 'reminder' and url like '%${soon.slug}'`), '1');
});

test('limits: requests per minute, seats in a room, and the monthly budget', async () => {
  const hits = [];
  for (let i = 0; i < 4; i++) hits.push(await rpc<boolean>('meet_hit', { k: 'x', max_: 3, secs: 3600 }));
  assert.deepEqual(hits, [true, true, true, false]);
  assert.equal(await code(rpc('meet_settings_save', { actor: ada, d: { max_participants: 5 } })), 'not_allowed');
  await rpc('meet_settings_save', { actor: sensei, d: { max_participants: 2 } });
  const c = await live(ada);
  for (const [i, s] of [s2, await member({ name: 'Third', student: true })].entries())
    await event(c, 'joined', { person: (await letIn(s, c.id)).participant, peer: 'full' + i, joinedAt: new Date().toISOString() });
  assert.equal((await letIn(s1, c.id)).state, 'full');
  assert.equal((await knock(ada, c.id)).state, 'in');
  await rpc('meet_settings_save', { actor: sensei, d: { max_participants: 130, monthly_minutes: 0, block_over_budget: true } });
  assert.equal(await code(live(ada)), 'over_budget');
  await rpc('meet_settings_save', { actor: sensei, d: { monthly_minutes: 40000, block_over_budget: false } });
});

test('dashboards and figures load for each role', async () => {
  for (const a of [sensei, ada, s1]) assert.ok(Array.isArray((await rpc<{ upcoming: unknown[] }>('meet_dashboard', { actor: a })).upcoming));
  assert.equal(await code(rpc('meet_analytics', { actor: ada })), 'not_allowed');
  assert.equal((await rpc<{ months: unknown[] }>('meet_analytics', { actor: sensei })).months.length, 6);
  const people = await rpc<{ items: { role: string }[] }>('meet_people', { actor: ada, q: '', want: '', page: 1 });
  assert.ok(people.items.every((p) => p.role === 'student'));
});

test('the server’s own notes: the first value wins, and browsers cannot read them', async () => {
  assert.equal(await rpc('meet_private_get', { k: 'x' }), null);
  assert.equal(await rpc('meet_private_keep', { k: 'x', v: 'one' }), 'one');
  assert.equal(await rpc('meet_private_keep', { k: 'x', v: 'two' }), 'one');
  assert.notEqual(await code(as('anon')('meet_private_get', { k: 'x' })), 'ok');
  assert.match(await sql(`set role anon; select value from meet_private`).catch((e) => String(e.stderr)), /permission denied/);
});
