import { memberRoute } from '@/server/api';
import { rpc } from '@/server/deps';
import { int, optional } from '@/server/input';

export const GET = memberRoute('notifications', [60, 60], ({ req, who }) =>
  rpc('meet_notifications_list', { actor: who, before: optional(new URL(req.url).searchParams.get('before'), (v) => int(v, 1, Number.MAX_SAFE_INTEGER)) }));
export const POST = memberRoute('notifications', [60, 60], ({ who }) => rpc('meet_notifications_read', { actor: who }));
