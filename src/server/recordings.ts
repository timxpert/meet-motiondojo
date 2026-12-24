import { AppError } from './errors';
import { appUrl } from './env';
import { deps, rpc } from './deps';
import { seal } from './session';
import { takeAudio } from './audio';
import type { Shape } from './video';

/* A recording's life: requested -> recording -> processing -> ready (or failed) -> deleted, 5 days later.
   The provider keeps finished files for about 15 days; "ready" means our own
   copy is in R2 and its size was checked. */

/** Asks the provider to record. `rid` was reserved in the database first, so two requests can't start two. */
export async function record(rid: string, classId: string, roomId: string, shape: Shape) {
  try {
    // The provider's recorder is a browser. It opens our own page, so recordings look like Motion Dojo.
    const page = `${appUrl()}/recorder/${classId}?key=${seal('recorder', classId, 900)}`;
    await rpc('meet_recording_accepted', { rid, provider: await deps.video.startRecording(roomId, page, shape) });
  } catch (e) {
    console.error('[meet] recording:', (e as AppError).detail || (e as Error).message);
    await rpc('meet_log', { actor: null, action: 'Problem', detail: `recording: ${(e as AppError).detail || (e as Error).message}` });
    await rpc('meet_recording_fail', { rid, reason: 'The recorder couldn’t start.' });
  }
}
type Job = { id: string; classId: string; url: string | null; provider: string | null; bytes: number | null; uploadId: string | null; parts: string[] };
const PART = 16 * 1024 * 1024;
const LOCK = 120; // seconds; renewed after every piece

async function range(url: string, from: number, to: number) {
  return fetch(url, { headers: { Range: `bytes=${from}-${to}` }, signal: AbortSignal.timeout(60_000) });
}

/** Copies one recording into R2, 16 MB at a time. Returns false if time ran out; the next run carries on from the last piece. */
async function copy(j: Job, end: number): Promise<boolean> {
  const { storage, video } = deps;
  const key = `recordings/${j.classId}/${j.id}.mp4`;
  let url = j.url;
  const fresh = async () => {
    if (!j.provider) throw new AppError('unknown', 'no link and no provider id');
    return (url = await video.recordingUrl(j.provider));
  };
  let probe = await range(url ?? (await fresh()), 0, 0);
  if (!probe.ok) probe = await range(await fresh(), 0, 0); // the first link expired
  if (!probe.ok) throw new AppError('unknown', `source answered ${probe.status}`);
  const total = Number(probe.headers.get('content-range')?.split('/')[1]);
  await probe.arrayBuffer();
  if (!total) throw new AppError('unknown', 'the source file is empty or can’t be read in pieces');

  const etags = [...j.parts];
  const uploadId = j.uploadId ?? (await storage.startUpload(key, 'video/mp4'));
  if (!j.uploadId) await rpc('meet_copy_progress', { rid: j.id, upload: uploadId, parts: etags, bytes: total, seconds: LOCK });
  for (let n = etags.length; n * PART < total; n++) {
    if (Date.now() > end) return false;
    const from = n * PART;
    const to = Math.min(from + PART, total) - 1;
    const res = await range(url!, from, to);
    const piece = new Uint8Array(await res.arrayBuffer());
    if (res.status !== 206 || piece.length !== to - from + 1) throw new AppError('unknown', `piece ${n + 1} came back wrong (${res.status}, ${piece.length} bytes)`);
    etags.push(await storage.uploadPart(key, uploadId, n + 1, piece));
    await rpc('meet_copy_progress', { rid: j.id, upload: uploadId, parts: etags, bytes: total, seconds: LOCK });
  }
  // A crash between finishing the upload and saving that fact would leave the file already there
  if ((await storage.size(key)) !== total) await storage.finishUpload(key, uploadId, etags);
  const saved = await storage.size(key);
  if (saved !== total) throw new AppError('unknown', `saved ${saved} of ${total} bytes`);
  await rpc('meet_copy_done', { rid: j.id, key, bytes: total });
  return true;
}

/** Works through finished recordings until there are none left or time runs out. Returns whether any are left. */
export async function copyRecordings(budgetMs: number): Promise<boolean> {
  const end = Date.now() + budgetMs;
  while (Date.now() < end) {
    const j = await rpc<Job | null>('meet_copy_claim', { seconds: LOCK });
    if (!j) return false;
    try {
      const done = await copy(j, end);
      if (!done) await rpc('meet_copy_release', { rid: j.id, reason: null });
    } catch (e) {
      const reason = (e as AppError).detail || (e as Error).message;
      console.error(`[meet] copying recording ${j.id}:`, reason);
      await rpc('meet_copy_release', { rid: j.id, reason });
    }
  }
  return true;
}

/** Makes the audio version of each saved recording. The video doesn't wait for it. */
async function makeAudio(budgetMs: number): Promise<boolean> {
  const { storage } = deps;
  const end = Date.now() + budgetMs;
  let left = false;
  while (Date.now() < end) {
    const j = await rpc<{ id: string; classId: string; key: string; bytes: number } | null>('meet_audio_claim', { seconds: Math.ceil(budgetMs / 1000) + 60 });
    if (!j) return left;
    try {
      const url = storage.link(j.key, 3600);
      const read = async (from: number, to: number) => {
        const res = await range(url, from, to - 1);
        const got = new Uint8Array(await res.arrayBuffer());
        if (res.status !== 206 || got.length !== to - from) throw new AppError('unknown', `storage answered ${res.status} with ${got.length} of ${to - from} bytes`);
        return got;
      };
      const sound = await takeAudio(read, j.bytes, end);
      const key = `recordings/${j.classId}/${j.id}.m4a`;
      await storage.put(key, sound, 'audio/mp4');
      await rpc('meet_audio_done', { rid: j.id, key, bytes: sound.length });
    } catch (e) {
      console.error(`[meet] audio for recording ${j.id}:`, (e as AppError).detail || (e as Error).message);
      // The network may work next time; a file laid out in a way we can't read won't change
      if (/fragmented|no sound|not an MP4|damaged|table/.test((e as Error).message)) await rpc('meet_audio_done', { rid: j.id, key: null, bytes: null });
      else left = true;
    }
  }
  return true;
}

/** Everything a finished recording needs: the video saved first, then the sound. Returns whether any work is left. */
export async function finishRecordings(budgetMs: number): Promise<boolean> {
  const end = Date.now() + budgetMs;
  const copying = await copyRecordings(budgetMs);
  return (await makeAudio(end - Date.now())) || copying;
}

/** Deletes the files of recordings that have been kept long enough (meet_recording_life). One that fails is tried again next time. */
export async function deleteOld(): Promise<number> {
  const old = await rpc<{ id: string; keys: string[] }[]>('meet_recordings_old');
  for (const r of old) {
    try {
      for (const k of r.keys) await deps.storage.remove(k);
      await rpc('meet_recording_gone', { rid: r.id });
    } catch (e) {
      console.error(`[meet] deleting recording ${r.id}:`, (e as AppError).detail || (e as Error).message);
    }
  }
  return old.length;
}

/** Recordings we've heard nothing about: ask the provider what happened */
export async function checkStuck(stuck: { id: string; provider: string | null }[]) {
  for (const r of stuck) {
    if (!r.provider) {
      await rpc('meet_recording_fail', { rid: r.id, reason: 'The recorder never started.' });
      continue;
    }
    const s = await deps.video.recordingState(r.provider).catch(() => ({ status: 'busy' as const }));
    if (s.status === 'finished') await rpc('meet_recording_finished', { rid: r.id, url: null, seconds: s.seconds, bytes: s.bytes, began: null, stopped: null });
    if (s.status === 'failed') await rpc('meet_recording_fail', { rid: r.id, reason: 'The recorder stopped without a file.' });
  }
}
