import { AppError } from './errors';
import { need } from './env';
import { presign } from './adapters/sigv4';

/* The private R2 bucket: recordings/<class>/<id>.mp4 and thumbnails/<class>.jpg.
   Nothing in it is public. People get links that stop working after a few hours. */

export interface Storage {
  /** saveAs makes the browser download the file under that name instead of opening it */
  link(key: string, seconds: number, saveAs?: string): string;
  put(key: string, body: Uint8Array<ArrayBuffer>, type: string): Promise<void>;
  /** The stored file's size, or null when it isn't there */
  size(key: string): Promise<number | null>;
  remove(key: string): Promise<void>;
  startUpload(key: string, type: string): Promise<string>;
  uploadPart(key: string, uploadId: string, n: number, body: Uint8Array<ArrayBuffer>): Promise<string>;
  finishUpload(key: string, uploadId: string, etags: string[]): Promise<void>;
}

type Method = 'GET' | 'PUT' | 'HEAD' | 'DELETE' | 'POST';
const sign = (method: Method, key: string, extra: Record<string, string> = {}, expires = 900) =>
  presign({
    method, key, extra, expires,
    host: process.env.R2_HOST || `${need('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`,
    bucket: process.env.R2_MEET_BUCKET || 'md-meet',
    accessKeyId: need('R2_ACCESS_KEY_ID'),
    secretAccessKey: need('R2_SECRET_ACCESS_KEY'),
  });
async function send(method: Method, key: string, extra: Record<string, string>, body?: Uint8Array<ArrayBuffer> | string, type?: string) {
  const res = await fetch(sign(method, key, extra), { method, body, headers: type ? { 'Content-Type': type } : undefined });
  if (!res.ok && !(res.status === 404 && (method === 'HEAD' || method === 'DELETE'))) throw new AppError('unknown', `R2 ${method} ${key} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res;
}
const xml = (s: string, tag: string) => new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(s)?.[1] ?? '';

export const r2: Storage = {
  link: (key, seconds, saveAs) => {
    // Older browsers read the plain name, newer ones the full one with accents
    const plain = saveAs?.replace(/[^\x20-\x7e]|["\\/]/g, '_');
    return sign('GET', key, saveAs ? { 'response-content-disposition': `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(saveAs)}` } : {}, seconds);
  },
  async put(key, body, type) {
    await send('PUT', key, {}, body, type);
  },
  async size(key) {
    const res = await send('HEAD', key, {});
    return res.ok ? Number(res.headers.get('content-length')) : null;
  },
  async remove(key) {
    await send('DELETE', key, {});
  },
  async startUpload(key, type) {
    const id = xml(await (await send('POST', key, { uploads: '' }, undefined, type)).text(), 'UploadId');
    if (!id) throw new AppError('unknown', 'R2 gave no upload id');
    return id;
  },
  async uploadPart(key, uploadId, n, body) {
    return (await send('PUT', key, { partNumber: String(n), uploadId }, body)).headers.get('etag') ?? '';
  },
  async finishUpload(key, uploadId, etags) {
    const parts = etags.map((e, i) => `<Part><PartNumber>${i + 1}</PartNumber><ETag>${e}</ETag></Part>`).join('');
    const text = await (await send('POST', key, { uploadId }, `<CompleteMultipartUpload>${parts}</CompleteMultipartUpload>`)).text();
    // S3 can answer 200 and still carry an error inside
    if (text.includes('<Error>')) throw new AppError('unknown', `R2 finish: ${text.slice(0, 300)}`);
  },
};
