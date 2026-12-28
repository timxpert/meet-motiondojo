import { memberRoute } from '@/server/api';
import { rpc } from '@/server/deps';
import { oneOf, str } from '@/server/input';

const ACTIONS = { app: 'Phone app stopped', sound: 'Sound trouble', cut: 'Dropped out of class' };
/** What went wrong on someone's phone, for the admin's activity list: why the app stopped, what cut the sound, or why they dropped out */
export const POST = memberRoute('app-problem', [20, 3600], ({ body, who }) => rpc('meet_log', { actor: who, action: ACTIONS[oneOf(body.kind, 'app', 'sound', 'cut')], detail: str(body.why, 2000, 1) }));
