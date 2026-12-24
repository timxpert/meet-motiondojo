import { supabaseDb, type Db } from './db';
import { hundredms } from './adapters/hundredms';
import { r2, type Storage } from './storage';
import type { VideoProvider } from './video';

/* The outside world. Tests swap these for their own. */
export const deps: { db: Db; video: VideoProvider; storage: Storage } = {
  db: supabaseDb,
  storage: r2,
  video: hundredms({
    get: (k) => rpc('meet_private_get', { k }),
    keep: (k, v) => rpc('meet_private_keep', { k, v }),
  }),
};
export function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}) {
  return deps.db.rpc<T>(fn, args);
}
