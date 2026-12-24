import { roomRoute } from '@/server/api';
import { later } from '@/server/background';
import { enter, leaveElsewhere } from '@/server/classroom';
import { optional, str } from '@/server/input';

/** Asked every few seconds by people who are waiting. `id` may be the class's address name.
 *  `here` is sent once they're in: the connection they're using now. */
export const POST = roomRoute<{ id: string }>('enter', [60, 60], async ({ params, body, who }) => {
  const ref = str(params.id, 80, 1);
  const here = optional(body.here, (v) => str(v, 80, 1));
  if (!here) return enter(who, ref);
  later('old connections', () => leaveElsewhere(who, ref, here));
});
