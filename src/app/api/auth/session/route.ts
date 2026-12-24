import { openRoute } from '@/server/api';
import { byToken } from '@/server/auth';
import { str } from '@/server/input';
import { endSession, startSession } from '@/server/session';

export const POST = openRoute('session', [400, 600], async ({ body }) => startSession(await byToken(str(body.token, 4000, 10))));
export const DELETE = openRoute('signout', [400, 600], async () => endSession());
