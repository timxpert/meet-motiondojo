import crypto from 'node:crypto';
import { memberRoute } from '@/server/api';
import { rpc } from '@/server/deps';
import { sendAlerts } from '@/server/background';
import { appUrl } from '@/server/env';
import { email, int, optional, str, uuid } from '@/server/input';
import { hash } from '@/server/session';

type P = { id: string };
export const GET = memberRoute<P>('invites', [60, 60], ({ params, who }) => rpc('meet_invite_list', { actor: who, cid: uuid(params.id) }));
/** The link is shown once. Only its hash is saved, so it can't be looked up again. */
export const POST = memberRoute<P>('invite', [40, 600], async ({ body, params, who }) => {
  const token = crypto.randomBytes(24).toString('base64url');
  const link = `${appUrl()}/guest/${token}`;
  const i = await rpc<object>('meet_invite_create', {
    actor: who, cid: uuid(params.id), hash: hash(token), label: str(body.label, 80), email: optional(body.email, email) ?? '',
    hours: int(body.hours ?? 6, 1, 72), max_uses: int(body.maxUses ?? 1, 1, 50), link,
  });
  sendAlerts();
  return { ...i, link };
});
export const DELETE = memberRoute<P>('invite', [40, 600], ({ body, who }) => rpc('meet_invite_revoke', { actor: who, iid: uuid(body.invite) }));
