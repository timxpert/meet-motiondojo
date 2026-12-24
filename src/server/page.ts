import { notFound } from 'next/navigation';
import { AppError } from './errors';
import { deps, rpc } from './deps';
import type { Page, RecordingCard } from '@/lib/types';

export type Search = Promise<Record<string, string | string[] | undefined>>;
/** One value per name from the address, and a page number that's always usable */
export async function query(search: Search) {
  const all = await search;
  const get = (k: string) => { const v = all[k]; return (Array.isArray(v) ? v[0] : v) || undefined; };
  return { get, page: Math.max(1, Math.min(9999, Math.floor(Number(get('page'))) || 1)) };
}
/** Loads something for a page; what isn't there, or isn't yours, shows "not found" */
export async function load<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  try {
    return await rpc<T>(fn, args);
  } catch (e) {
    if (e instanceof AppError && ['not_found', 'not_allowed', 'bad_input', 'bad_invite'].includes(e.code)) notFound();
    throw e;
  }
}
/** Adds a picture link to each recording that has one. Links last 6 hours. */
export const withPictures = (items: RecordingCard[]): RecordingCard[] => items.map((r) => ({ ...r, thumbnail: r.thumbnailKey ? deps.storage.link(r.thumbnailKey, 6 * 3600) : null }));
export const recordings = async (actor: string, f: Record<string, unknown>, page: number, size: number) => {
  const r = await load<Page<RecordingCard> & { instructors: { id: string; name: string }[] }>('meet_recording_list', { actor, f, page, size });
  return { ...r, items: withPictures(r.items) };
};
