import { memberRoute } from '@/server/api';
import { rpc } from '@/server/deps';
import { sendAlerts } from '@/server/background';
import { classInput } from '@/server/input';
import type { ClassCard } from '@/lib/types';

export const POST = memberRoute('class-save', [30, 600], async ({ body, who }) => {
  const c = await rpc<ClassCard>('meet_class_save', { actor: who, cid: null, d: { ...classInput(body), instant: body.instant === true } });
  sendAlerts();
  return c;
});
