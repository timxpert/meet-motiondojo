import { roomRoute } from '@/server/api';
import { screenPass } from '@/server/classroom';
import { uuid } from '@/server/input';

/** Lets the phone app show the instructor's screen in a class they're running */
export const POST = roomRoute<{ id: string }>('screen', [20, 60], ({ params, who }) => screenPass(who, uuid(params.id)));
