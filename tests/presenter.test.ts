import test from 'node:test';
import assert from 'node:assert/strict';
import { withPhoneScreens } from '../src/video/presenter';
import type { Peer } from '../src/video/types';

const peer = (over: Partial<Peer>): Peer => ({ id: 'x', person: 'p', name: 'Ada', host: false, me: false, mic: false, cam: null, screen: null, hand: false, speaking: false, ...over });

test('a screen sent from the phone app shows as its owner’s, not as another person', () => {
  const all = withPhoneScreens([peer({ id: 'a', person: 'ada', host: true, me: true }), peer({ id: 's', person: 'sam' }), peer({ id: 'b', person: 'screen:ada', screen: 'track' })]);
  assert.deepEqual(all.map((p) => [p.id, p.screen]), [['a', 'track'], ['s', null]]);
});

test('it stays up while its owner reconnects, under their id so their name still shows', () => {
  assert.deepEqual(withPhoneScreens([peer({ id: 'b', person: 'screen:ada', screen: 'track' })]).map((p) => [p.person, p.screen]), [['ada', 'track']]);
  assert.deepEqual(withPhoneScreens([peer({ id: 'b', person: 'screen:ada' })]), []); // still starting: nothing to show
});
