import crypto from 'node:crypto';

/* Signed links for Cloudflare R2 (AWS Signature V4). Taken from Connect
   (src/lib/r2.ts) so both apps sign the same way; HEAD, DELETE and POST were
   added for Meet. */

const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const hmac = (key: crypto.BinaryLike, data: string) => crypto.createHmac('sha256', key).update(data).digest();
const sha256 = (data: string) => crypto.createHash('sha256').update(data).digest('hex');

export type SignOptions = {
  method: 'GET' | 'PUT' | 'HEAD' | 'DELETE' | 'POST';
  host: string; // e.g. <account>.r2.cloudflarestorage.com
  bucket: string;
  key: string;
  accessKeyId: string;
  secretAccessKey: string;
  region?: string; // R2 uses "auto"
  expires?: number; // seconds, max 7 days
  now?: Date;
  /** Path-style (/bucket/key, R2's default) or virtual-host style (bucket.host/key) */
  style?: 'path' | 'virtual';
  /** Extra query parameters, e.g. { cors: '' } to read a bucket's CORS rules */
  extra?: Record<string, string>;
};

export function presign(o: SignOptions): string {
  const region = o.region ?? 'auto';
  const now = o.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, ''); // YYYYMMDDTHHMMSSZ
  const day = amzDate.slice(0, 8);
  const scope = `${day}/${region}/s3/aws4_request`;
  const host = o.style === 'virtual' ? `${o.bucket}.${o.host}` : o.host;
  const path = (o.style === 'virtual' ? '' : `/${enc(o.bucket)}`) + (o.key ? '/' + o.key.split('/').map(enc).join('/') : '');

  const query: [string, string][] = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${o.accessKeyId}/${scope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(Math.min(o.expires ?? 900, 604800))],
    ['X-Amz-SignedHeaders', 'host'],
    ...Object.entries(o.extra ?? {}),
  ];
  const canonicalQuery = query
    .map(([k, v]) => [enc(k), enc(v)])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const canonicalRequest = [o.method, path, canonicalQuery, `host:${host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonicalRequest)].join('\n');
  const kDate = hmac(`AWS4${o.secretAccessKey}`, day);
  const kSigning = hmac(hmac(hmac(kDate, region), 's3'), 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(toSign).digest('hex');
  // In tests the host is a local store, written with its own http://
  return `${host.startsWith('http://') ? '' : 'https://'}${host}${path}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}
