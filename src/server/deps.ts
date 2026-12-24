import { supabaseDb, type Db } from './db';
import { hundredms } from './adapters/hundredms';
import { r2, type Storage } from './storage';
import type { VideoProvider } from './video';

/* The outside world. Tests swap these for their own. */
export const deps: { db: Db; video: VideoProvider; storage: Storage } = { db: supabaseDb, video: hundredms, storage: r2 };
export const rpc = <T = unknown>(fn: string, args: Record<string, unknown> = {}) => deps.db.rpc<T>(fn, args);
