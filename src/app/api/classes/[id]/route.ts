import { memberRoute } from '@/server/api';
import { deps, rpc } from '@/server/deps';
import { later, sendAlerts } from '@/server/background';
import { command } from '@/server/classroom';
import { classInput, uuid } from '@/server/input';

type P = { id: string };
export const maxDuration = 60;

/** Edit or reschedule */
export const PUT = memberRoute<P>('class-save', [30, 600], async ({ body, params, who }) => {
  const c = await rpc('meet_class_save', { actor: who, cid: uuid(params.id), d: classInput(body) });
  sendAlerts();
  return c;
});
/** Start, end, cancel, record, permissions, admit and remove: see classroom.ts */
export const POST = memberRoute<P>('class-command', [240, 60], ({ body, params, who }) => command(who, uuid(params.id), body));
export const DELETE = memberRoute<P>('class-delete', [30, 600], async ({ params, who }) => {
  const keys = await rpc<string[]>('meet_class_delete', { actor: who, cid: uuid(params.id) });
  later('delete files', async () => {
    for (const k of keys) await deps.storage.remove(k);
  });
});
