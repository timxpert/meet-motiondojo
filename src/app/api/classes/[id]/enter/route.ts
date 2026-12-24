import { roomRoute } from '@/server/api';
import { enter } from '@/server/classroom';
import { str } from '@/server/input';

/** Asked every few seconds by people who are waiting. `id` may be the class's address name. */
export const POST = roomRoute<{ id: string }>('enter', [60, 60], ({ params, who }) => enter(who, str(params.id, 80, 1)));
