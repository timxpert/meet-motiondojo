import { memberRoute } from '@/server/api';
import { rpc } from '@/server/deps';
import { oneOf, str } from '@/server/input';

const ACTIONS = { app: 'Phone app stopped', sound: 'Sound trouble' };
/** What went wrong on someone's phone, for the admin's activity list: why the app stopped, or what cut the sound */
export const POST = memberRoute('app-problem', [20, 3600], ({ body, who }) => rpc('meet_log', { actor: who, action: ACTIONS[oneOf(body.kind, 'app', 'sound')], detail: str(body.why, 2000, 1) }));
