import test from 'node:test';
import assert from 'node:assert/strict';
import { doorbell } from '../src/lib/bell';

test('it rings when someone asks to join, and again every 15 seconds until they’re answered', () => {
  let rings = 0;
  const waiting = doorbell(() => void rings++);
  waiting([], 0);
  assert.equal(rings, 0);
  waiting(['sam'], 1000);
  assert.equal(rings, 1);
  waiting(['sam'], 4000);
  assert.equal(rings, 1); // the same person, just asked
  waiting(['sam', 'zara'], 6000);
  assert.equal(rings, 2); // someone new
  waiting(['sam', 'zara'], 21_000);
  assert.equal(rings, 3);
  waiting([], 24_000);
  waiting([], 60_000);
  assert.equal(rings, 3); // answered: quiet
  waiting(['sam'], 61_000);
  assert.equal(rings, 4); // asking again
});
