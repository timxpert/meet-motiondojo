import { memberRoute } from '@/server/api';
import { rpc } from '@/server/deps';
import { str } from '@/server/input';

/** Why the phone app stopped last time, for the admin's activity list. The app tells the page when it's opened again. */
export const POST = memberRoute('app-problem', [5, 3600], ({ body, who }) => rpc('meet_log', { actor: who, action: 'Phone app stopped', detail: str(body.why, 2000, 1) }));
