import { limit, openRoute } from '@/server/api';
import { sendLink } from '@/server/auth';
import { email } from '@/server/input';

export const POST = openRoute('link', [200, 600], async ({ body }) => {
  const mail = email(body.email);
  await limit('link-email', mail, [3, 600]);
  await sendLink(mail);
});
