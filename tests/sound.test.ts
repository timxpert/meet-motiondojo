import test from 'node:test';
import assert from 'node:assert/strict';
import { soundWatch } from '../src/video/sound';

const watch = () => {
  const did: string[] = [];
  return { did, look: soundWatch({ restartMic: () => void did.push('restart'), report: (w) => void did.push(w) }) };
};
const fine = { mic: 'working', weak: false } as const;

test('a microphone Android cut off is started again, but a short blip is left alone', () => {
  const { did, look } = watch();
  look({ ...fine, mic: 'silent' }, 0);
  look(fine, 2000);
  assert.deepEqual(did, []);
  look({ ...fine, mic: 'silent' }, 4000);
  look({ ...fine, mic: 'silent' }, 7000);
  assert.deepEqual(did, ['restart', 'microphone']);
  look({ ...fine, mic: 'silent' }, 9000); // give the restart time to work
  assert.equal(did.length, 2);
  look({ ...fine, mic: 'silent' }, 18_000); // it didn't: try again
  assert.equal(did.filter((x) => x === 'restart').length, 2);
});

test('someone who muted themselves is left muted', () => {
  const { did, look } = watch();
  for (let t = 0; t < 60_000; t += 2000) look({ mic: 'off', weak: false }, t);
  assert.deepEqual(did, []);
});

test('a weak connection is said once a minute, not every time', () => {
  const { did, look } = watch();
  for (let t = 0; t < 50_000; t += 2000) look({ ...fine, weak: true }, t);
  assert.deepEqual(did, ['connection']);
});
