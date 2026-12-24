import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraSizes } from '../src/video/uplink';
import { showAgainAfter } from '../src/lib/phone-app';

const three = [{ rid: 'f', active: true }, { rid: 'h', active: true }, { rid: 'q', active: true }];

test('while a screen is shared the camera’s largest picture rests, and comes back after', () => {
  const during = cameraSizes(three, true)!;
  assert.deepEqual(during.map((s) => [s.rid, s.active]), [['f', false], ['h', true], ['q', true]]);
  assert.equal(cameraSizes(during, true), null); // already done
  assert.deepEqual(cameraSizes(during, false), three);
  assert.equal(cameraSizes(three, false), null);
});

test('a camera sent in one size is left alone', () => {
  assert.equal(cameraSizes([{ active: true }], true), null);
  assert.equal(cameraSizes([], true), null);
});

test('the last picture of a movement is shown again within a fifth of a second, not a second later', () => {
  assert.ok(showAgainAfter(0) <= 200 && showAgainAfter(1) <= 200);
  assert.equal(showAgainAfter(10), 1000); // then only often enough for people who join
});
