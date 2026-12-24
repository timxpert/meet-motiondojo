import { memberRoute } from '@/server/api';
import { rpc } from '@/server/deps';
import { oneOf, str, uuid } from '@/server/input';

export const GET = memberRoute('people', [120, 60], ({ req, who }) => rpc('meet_people', { actor: who, q: str(new URL(req.url).searchParams.get('q'), 60), want: 'student', page: 1 }));
export const POST = memberRoute('role', [60, 600], ({ body, who }) => rpc('meet_set_role', { actor: who, uid: uuid(body.user), role: oneOf(body.role, 'admin', 'instructor', 'student') }));
