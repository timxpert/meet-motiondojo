import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { takeAudio } from '../src/server/audio';

/* class.audio-packets is the sound of class.mp4 as ffmpeg extracts it, so the
   expected bytes don't come from our own code. */
const packets = readFileSync('tests/fixtures/class.audio-packets');
const from = (name: string) => {
  const file = readFileSync(`tests/fixtures/${name}`);
  return takeAudio(async (a, b) => new Uint8Array(file.subarray(a, b)), file.length);
};

test('the sound comes out byte for byte, wherever the file keeps its index', async () => {
  for (const name of ['class.mp4', 'class-faststart.mp4']) {
    const out = Buffer.from(await from(name));
    assert.equal(out.toString('latin1', 4, 12), 'ftypM4A ');
    assert.ok(out.subarray(-packets.length).equals(packets), name);
    assert.ok(!out.includes('avc1'), 'no video left');
  }
});

test('a file with no sound, or laid out in a way we can’t read, says so', async () => {
  await assert.rejects(from('class-fragmented.mp4'), /fragmented/);
  await assert.rejects(takeAudio(async () => new Uint8Array(16), 16), /not an MP4/);
});
