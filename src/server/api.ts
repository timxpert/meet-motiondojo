import { AppError } from './errors';
import { appUrl } from './env';
import { rpc } from './deps';
import { userId, whoIsHere } from './session';
import type { Raw } from './input';

type Ctx<P> = { params: Promise<P> };
type Limit = [hits: number, seconds: number];

/** Vercel sets x-forwarded-for itself, so a visitor can't choose their own */
const ip = (req: Request) => (req.headers.get('x-forwarded-for') ?? 'local').split(',')[0].trim();
export async function limit(name: string, who: string, [hits, seconds]: Limit) {
  if (!(await rpc<boolean>('meet_hit', { k: `${name}:${who}`, max_: hits, secs: seconds }))) throw new AppError('slow_down');
}

export function fail(e: unknown): Response {
  const err = e instanceof AppError ? e : new AppError('unknown', (e as Error)?.stack ?? String(e));
  if (err.status >= 500) console.error(`[meet] ${err.code}: ${err.detail}`);
  return Response.json({ error: err.code, message: err.message }, { status: err.status });
}

/** Problems on our side also go in the admin's activity list (Admin, Analytics), so they can be read without server logs */
async function note(e: unknown) {
  if (e instanceof AppError && (e.status < 500 || !e.detail)) return;
  const detail = e instanceof AppError ? `${e.code}: ${e.detail}` : `unknown: ${(e as Error)?.message}`;
  await rpc('meet_log', { actor: null, action: 'Problem', detail }).catch(() => {});
}

/* Every API route is made here, so none can forget a check: same-site
   requests only, a limit per person, JSON in and out, errors as messages. */
function route<P, W>(name: string, max: Limit, who: (req: Request) => Promise<{ key: string; who: W }>, fn: (a: { req: Request; body: Raw; params: P; who: W }) => Promise<unknown>) {
  return async (req: Request, ctx: Ctx<P>): Promise<Response> => {
    try {
      if (req.method !== 'GET') {
        const origin = req.headers.get('origin');
        if (!origin || (origin !== new URL(appUrl()).origin && origin !== new URL(req.url).origin)) throw new AppError('bad_origin');
      }
      const caller = await who(req);
      await limit(name, caller.key, max);
      const body = req.method === 'GET' || !req.headers.get('content-type')?.includes('json') ? {} : ((await req.json().catch(() => null)) as Raw | null);
      if (body === null || typeof body !== 'object') throw new AppError('bad_input');
      const out = await fn({ req, body, params: await ctx.params, who: caller.who });
      return out instanceof Response ? out : Response.json(out ?? { ok: true }, { headers: { 'Cache-Control': 'no-store' } });
    } catch (e) {
      await note(e);
      return fail(e);
    }
  };
}

/** For signed-in members. `who` is their account id; what they may do is decided in the database. */
export const memberRoute = <P = object>(name: string, max: Limit, fn: (a: { req: Request; body: Raw; params: P; who: string }) => Promise<unknown>) =>
  route<P, string>(name, max, async () => {
    const id = await userId();
    if (!id) throw new AppError('signed_out');
    return { key: id, who: id };
  }, fn);

/** For people in a classroom: members and invited guests */
export const roomRoute = <P = object>(name: string, max: Limit, fn: (a: { req: Request; body: Raw; params: P; who: { actor: string | null; guest: string | null } }) => Promise<unknown>) =>
  route<P, { actor: string | null; guest: string | null }>(name, max, async () => {
    const who = await whoIsHere();
    return { key: who.actor ?? who.guest!, who };
  }, fn);

/** For anyone, limited by network address */
export const openRoute = <P = object>(name: string, max: Limit, fn: (a: { req: Request; body: Raw; params: P; who: string }) => Promise<unknown>) =>
  route<P, string>(name, max, async (req) => ({ key: ip(req), who: ip(req) }), fn);
