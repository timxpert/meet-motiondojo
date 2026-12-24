import crypto from 'node:crypto';
import { AppError } from './errors';
import { rpc } from './deps';
import { supabaseAdmin } from './db';
import { appUrl } from './env';

/* Signing in with a Motion Dojo account. The rules are Connect's own
   (src/app/api/student-login): email and member ID, or a link by email. */

/** "md 7kq2x9pb", "MD-7KQ2-X9PB", "7KQ2X9PB" -> "MD-7KQ2-X9PB" */
export function normaliseId(v: string) {
  const raw = v.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const body = raw.startsWith('MD') && raw.length === 10 ? raw.slice(2) : raw;
  return body.length === 8 ? `MD-${body.slice(0, 4)}-${body.slice(4)}` : '';
}
const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

type Account = { id: string; hasProfile: boolean; role: string | null } | null;
/** The account for an email, if it may use Meet */
async function open(email: string): Promise<string> {
  const a = await rpc<Account>('meet_account', { mail: email });
  if (!a?.hasProfile) throw new AppError('no_profile');
  if (!a.role) throw new AppError('no_access');
  return a.id;
}

export async function byMemberId(email: string, memberId: string): Promise<string> {
  const id = normaliseId(memberId);
  if (!id) throw new AppError('wrong_login');
  const row = await rpc<{ student_id: string; banned: boolean } | null>('meet_enrolment', { mail: email });
  if (!row || !same(row.student_id, id)) throw new AppError('wrong_login');
  if (row.banned) throw new AppError('suspended');
  return open(email);
}

/** Emails a sign-in link. Says the same thing whether or not the account exists. */
export async function sendLink(email: string) {
  const { error } = await supabaseAdmin().auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: `${appUrl()}/auth/callback` } });
  if (error) console.error('[meet] sign-in link:', error.message);
}

/** The emailed link comes back with a Supabase token; Supabase says whose it is */
export async function byToken(token: string): Promise<string> {
  const { data, error } = await supabaseAdmin().auth.getUser(token);
  if (error || !data.user?.email) throw new AppError('signed_out');
  return open(data.user.email);
}
