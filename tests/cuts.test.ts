import test from 'node:test';
import assert from 'node:assert/strict';
import { cutWatch, type Cut } from '../src/lib/cuts';

const watch = () => {
  const told: Cut[] = [];
  const w = cutWatch((c) => void told.push(c));
  let now = 1_000_000;
  return { told, w, pass(seconds: number, connected = true) { for (let i = 0; i < seconds; i++) w.tick(connected, (now += 1000)); }, sleep: (seconds: number) => void (now += seconds * 1000) };
};

test('a phone that froze the page while another app was open is told apart from a lost connection', () => {
  const c = watch();
  c.pass(5);
  c.w.behind(true);
  c.pass(3);
  c.sleep(139);
  c.w.behind(false);
  c.pass(4, false);
  c.pass(20);
  assert.equal(c.told.length, 1);
  assert.ok(c.told[0].behind && c.told[0].frozen >= 139 && c.told[0].seconds >= 139);
});

test('a connection that went while the page kept running', () => {
  const c = watch();
  c.pass(5);
  c.w.behind(true);
  c.pass(30, false);
  c.pass(5);
  c.pass(3, false); // still the same trouble
  c.w.behind(false);
  c.pass(20);
  assert.equal(c.told.length, 1);
  assert.deepEqual({ frozen: c.told[0].frozen, behind: c.told[0].behind }, { frozen: 0, behind: true });
  assert.ok(c.told[0].seconds >= 30);
});

test('blips and a normal class say nothing', () => {
  const c = watch();
  c.pass(60);
  c.pass(2, false);
  c.pass(60);
  assert.deepEqual(c.told, []);
});
