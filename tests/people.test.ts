import test from 'node:test';
import assert from 'node:assert/strict';
import { onePerPerson } from '../src/video/people';
import type { Peer } from '../src/video/types';

const peer = (over: Partial<Peer>): Peer => ({ id: 'x', person: 'p', since: 0, name: 'Ada', host: false, me: false, mic: false, cam: null, screen: null, hand: false, speaking: false, ...over });
const ids = (p: Peer[]) => onePerPerson(p).map((x) => x.id);

test('someone who comes back after a crash shows once, as their newest connection', () => {
  assert.deepEqual(ids([peer({ id: 'old', person: 'ada', since: 1 }), peer({ id: 'sam', person: 'sam', since: 2 }), peer({ id: 'new', person: 'ada', since: 3 })]), ['new', 'sam']);
  assert.deepEqual(ids([peer({ id: 'new', person: 'ada', since: 3 }), peer({ id: 'old', person: 'ada', since: 1 })]), ['new']);
});

test('on their own phone they always see this connection, whatever the clocks say', () => {
  assert.deepEqual(ids([peer({ id: 'here', person: 'ada', me: true, since: 1 }), peer({ id: 'other', person: 'ada', since: 9 })]), ['here']);
});

test('people the server hasn’t named yet are never merged', () => {
  assert.deepEqual(ids([peer({ id: 'a', person: '' }), peer({ id: 'b', person: '' })]), ['a', 'b']);
});
