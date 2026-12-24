import type { Peer } from './types';

/* A website can't capture a phone's screen, so the phone app sends it. The app
   enters the room beside the person, as 'screen:' and their participant id. */

const PREFIX = 'screen:';

/** Hands each screen to the person it belongs to, so the app never shows as someone extra */
export function withPhoneScreens(peers: Peer[]): Peer[] {
  const people = peers.filter((p) => !p.person.startsWith(PREFIX));
  for (const s of peers) {
    if (!s.person.startsWith(PREFIX) || !s.screen) continue;
    const person = s.person.slice(PREFIX.length);
    const at = people.findIndex((p) => p.person === person);
    if (at < 0) people.push({ ...s, person });
    else people[at] = { ...people[at], screen: people[at].screen ?? s.screen };
  }
  return people;
}
