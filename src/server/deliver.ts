import { rpc } from './deps';
import { supabaseAdmin } from './db';
import { appUrl } from './env';
import { pushKeys, sendPushStatus, type PushSub } from './adapters/webpush';

/* Sends what's waiting in meet_deliveries. One function per channel: to add
   WhatsApp or SMS, allow it in the table's channel check and add it here. */

type Payload = { title: string; body: string; url: string; tag?: string };
type Item = { id: number; channel: 'push' | 'email'; email: string | null; payload: Payload; subs: PushSub[] | null };
type Result = { sent: number[]; gone: string[] };

const absolute = (url: string) => (url.startsWith('/') ? appUrl() + url : url);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export const emailHtml = (p: Payload) => `<!doctype html><body style="margin:0;padding:32px 16px;background:#FFFFFF;font-family:Sora,Helvetica,Arial,sans-serif;color:#0A0A0A">
<div style="max-width:480px;margin:0 auto;background:#F5F5F5;border-radius:16px;padding:32px">
<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3">${esc(p.title)}</h1><p style="margin:0 0 24px;font-size:16px;line-height:1.6">${esc(p.body)}</p>
<a href="${esc(absolute(p.url))}" style="display:inline-block;background:#0A0A0A;color:#fff;text-decoration:none;font-weight:600;padding:14px 22px;border-radius:12px">Open Motion Dojo Meet</a></div></body>`;

async function push(items: Item[]): Promise<Result> {
  if (!items.length) return { sent: [], gone: [] };
  const keys = await pushKeys(supabaseAdmin());
  const out: Result = { sent: [], gone: [] };
  if (!keys) return { sent: items.map((i) => i.id), gone: [] }; // Connect's push isn't set up: nobody to tell
  await Promise.all(
    items.map(async (i) => {
      const codes = await Promise.all(
        (i.subs ?? []).map(async (s) => {
          const { status } = await sendPushStatus(s, { ...i.payload, url: absolute(i.payload.url) }, keys);
          if (status === 404 || status === 410) out.gone.push(s.endpoint);
          return status;
        }),
      );
      // Try again only when every phone failed for a reason that may pass
      if (!codes.length || codes.some((c) => c > 0 && c < 500 && c !== 429)) out.sent.push(i.id);
    }),
  );
  return out;
}

async function email(items: Item[]): Promise<Result> {
  const key = process.env.RESEND_API_KEY;
  // Without a key, email is off. Marked as handled, so turning it on later doesn't send old news.
  if (!key || !items.length) return { sent: items.map((i) => i.id), gone: [] };
  const res = await fetch('https://api.resend.com/emails/batch', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(items.map((i) => ({ from: process.env.EMAIL_FROM || 'Motion Dojo Meet <meet@joinmotiondojo.com>', to: [i.email], subject: i.payload.title, html: emailHtml(i.payload), text: `${i.payload.body}\n\n${absolute(i.payload.url)}` }))),
  });
  if (!res.ok) {
    console.error('[meet] email:', res.status, (await res.text()).slice(0, 200));
    return { sent: [], gone: [] };
  }
  return { sent: items.map((i) => i.id), gone: [] };
}

export async function deliver(budgetMs: number): Promise<number> {
  const end = Date.now() + budgetMs;
  let total = 0;
  while (Date.now() < end) {
    const items = await rpc<Item[]>('meet_deliveries_claim', { n: 100 });
    if (!items.length) break;
    const results = await Promise.all([push(items.filter((i) => i.channel === 'push')), email(items.filter((i) => i.channel === 'email'))].map((p) => p.catch((e): Result => (console.error('[meet] deliver:', (e as Error).message), { sent: [], gone: [] }))));
    const ids = results.flatMap((r) => r.sent);
    await rpc('meet_deliveries_done', { ids, gone: results.flatMap((r) => r.gone) });
    total += ids.length;
  }
  return total;
}
