import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { need } from './env';
import { AppError } from './errors';
import { rpc } from './deps';

/* Who is asking. Accounts and member IDs are Connect's; after checking them
   (see auth.ts) Meet keeps a signed, HttpOnly cookie holding only the account
   id. The role is looked up on every request, so a ban or a changed role
   takes effect at once. */

export type Role = 'admin' | 'instructor' | 'student';
export type Me = { id: string; name: string; avatar: string | null; phase: number | null; role: Role; unread: number };

const SESSION = 'meet_session';
const GUEST = 'meet_guest';
const DAY = 86400;

const mac = (s: string) => crypto.createHmac('sha256', need('MEET_SESSION_SECRET')).update(s).digest('base64url');
/** purpose keeps one kind of token from being used as another */
export function seal(purpose: string, value: string, seconds: number) {
  const body = Buffer.from(JSON.stringify([value, Math.floor(Date.now() / 1000) + seconds])).toString('base64url');
  return `${body}.${mac(`${purpose}.${body}`)}`;
}
export function unseal(purpose: string, token: string | undefined | null): string | null {
  const [body, sig] = (token ?? '').split('.');
  if (!body || !sig) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(mac(`${purpose}.${body}`));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const [value, exp] = JSON.parse(Buffer.from(body, 'base64url').toString()) as [string, number];
  return exp > Date.now() / 1000 ? value : null;
}
/** The same class always has the same link, and it can't be worked out without our secret */
export const joiningToken = (classId: string) => mac(`join.${classId}`).slice(0, 24);
export const hash = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

const options = (seconds: number) => ({ httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/', maxAge: seconds });
export async function startSession(userId: string) {
  (await cookies()).set(SESSION, seal('session', userId, 60 * DAY), options(60 * DAY));
}
export async function endSession() {
  (await cookies()).delete(SESSION);
}
export async function startGuest(participant: string, until: Date) {
  const s = Math.max(60, Math.floor((until.getTime() - Date.now()) / 1000));
  (await cookies()).set(GUEST, seal('guest', participant, s), options(s));
}

export const userId = async () => unseal('session', (await cookies()).get(SESSION)?.value);
/** For inside a classroom: a member, or the guest a joining link made them */
export async function whoIsHere(): Promise<{ actor: string | null; guest: string | null }> {
  const actor = await userId();
  const guest = unseal('guest', (await cookies()).get(GUEST)?.value);
  if (!actor && !guest) throw new AppError('signed_out');
  return { actor, guest };
}

/** For pages: the signed-in person, or off to sign in. Wrong role goes to their dashboard. */
export async function member(path: string, ...roles: Role[]): Promise<Me> {
  const id = await userId();
  if (!id) redirect(`/login?next=${encodeURIComponent(path)}`);
  let me: Me;
  try {
    me = await rpc<Me>('meet_me', { actor: id });
  } catch (e) {
    if (e instanceof AppError && e.code === 'no_access') redirect('/login?no=access');
    throw e;
  }
  if (roles.length && !roles.includes(me.role)) redirect('/dashboard');
  return me;
}
