/* Makes the 100ms template Meet uses (its roles and video quality), or
   updates it when HMS_TEMPLATE_ID is already set.
   Run: npm run setup:100ms */
import crypto from 'node:crypto';
import { template } from '../src/server/adapters/hundredms';

const { HMS_ACCESS_KEY: key, HMS_APP_SECRET: secret, HMS_TEMPLATE_ID: id } = process.env;
if (!key || !secret) throw new Error('Set HMS_ACCESS_KEY and HMS_APP_SECRET in .env.local first.');
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ access_key: key, type: 'management', version: 2, jti: crypto.randomUUID(), iat: now, nbf: now, exp: now + 600 })}`;
const token = `${body}.${crypto.createHmac('sha256', secret).update(body).digest('base64url')}`;

const res = await fetch(`https://api.100ms.live/v2/templates${id ? `/${id}` : ''}`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(template('motion-dojo-meet')),
});
const out = (await res.json()) as { id?: string; message?: string };
if (!res.ok) throw new Error(`100ms said ${res.status}: ${JSON.stringify(out)}`);
console.log(id ? 'Template updated.' : `Template made. Add this to .env.local and Vercel:\nHMS_TEMPLATE_ID=${out.id}`);
