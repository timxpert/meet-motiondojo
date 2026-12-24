import { limit, openRoute } from '@/server/api';
import { byMemberId } from '@/server/auth';
import { email, str } from '@/server/input';
import { startSession } from '@/server/session';

// Tries are limited per email, so an ID can't be guessed. The network limit is loose on purpose:
// Nigerian phone networks put many students behind one address, and they all sign in just before class.
export const POST = openRoute('login', [400, 600], async ({ body }) => {
  const mail = email(body.email);
  await limit('login-email', mail, [8, 600]);
  await startSession(await byMemberId(mail, str(body.memberId, 40)));
});
