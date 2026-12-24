import type { Peer } from './types';

/** One entry per person. When an app crashes, the room keeps its connection for up to a
 *  minute, so someone who comes back at once would otherwise be there twice. */
export function onePerPerson(peers: Peer[]): Peer[] {
  const people = new Map<string, Peer>();
  for (const p of peers) {
    const key = p.person || `peer:${p.id}`;
    const seen = people.get(key);
    if (!seen || p.me || (!seen.me && p.since > seen.since)) people.set(key, p);
  }
  return [...people.values()];
}
