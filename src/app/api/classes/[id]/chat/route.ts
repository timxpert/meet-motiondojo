import { roomRoute } from '@/server/api';
import { say } from '@/server/classroom';
import { rpc } from '@/server/deps';
import { oneOf, str, uuid } from '@/server/input';

type P = { id: string };
export const GET = roomRoute<P>('chat-read', [30, 60], ({ params, who }) => rpc('meet_chat_list', { ...who, cid: uuid(params.id) }));
export const POST = roomRoute<P>('chat', [20, 30], ({ body, params, who }) => say(who, uuid(params.id), str(body.body, 1000, 1), oneOf(body.kind ?? 'message', 'message', 'announcement')));
