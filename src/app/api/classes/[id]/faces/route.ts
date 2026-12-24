import { roomRoute } from '@/server/api';
import { rpc } from '@/server/deps';
import { uuid } from '@/server/input';

/** Who's who in the class, from their Connect profiles */
export const GET = roomRoute<{ id: string }>('faces', [30, 60], ({ params, who }) => rpc('meet_faces', { ...who, cid: uuid(params.id) }));
