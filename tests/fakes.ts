import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { RecordingState, Seat, VideoProvider } from '../src/server/video';

/** A video provider that writes down what it was asked to do */
export class FakeVideo implements VideoProvider {
  calls: [string, ...unknown[]][] = [];
  failRecording = false;
  state: RecordingState = { status: 'busy' };
  url = '';
  n = 0;
  private note = async (...c: [string, ...unknown[]]) => void this.calls.push(c);
  named = (name: string) => this.calls.filter((c) => c[0] === name);
  roleOf = (s: Seat) => (s.kind === 'member' ? 'm' + Number(s.media.mic) + Number(s.media.cam) + Number(s.media.screen) : s.kind);
  createRoom = async (id: string) => (await this.note('createRoom', id), 'room-' + id);
  joinToken = (room: string, person: string, seat: Seat) => `${room}|${person}|${this.roleOf(seat)}`;
  changeSeat = (r: string, p: string, s: Seat) => this.note('changeSeat', r, p, this.roleOf(s));
  removePeer = (r: string, p: string, why: string) => this.note('removePeer', r, p, why);
  broadcast = (r: string, t: string, d: unknown) => this.note('broadcast', r, t, d);
  endRoom = (r: string) => this.note('endRoom', r);
  startRecording = async (r: string, page: string, shape: string) => {
    await this.note('startRecording', r, page, shape);
    if (this.failRecording) throw new Error('no capacity');
    return 'rec' + ++this.n;
  };
  stopRecording = (r: string) => this.note('stopRecording', r);
  recordingState = async () => this.state;
  recordingUrl = async (id: string) => (await this.note('recordingUrl', id), this.url);
  readWebhook = (_h: Headers, body: string) => JSON.parse(body);
}

type Handler = (req: http.IncomingMessage, body: Buffer, res: http.ServerResponse) => void;
export async function serve(handler: Handler) {
  const s = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c)).on('end', () => handler(req, Buffer.concat(chunks), res));
  });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  s.unref();
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}

/** A file server that can send pieces, as recording links do */
export const fileServer = (file: Buffer, o: { expired?: boolean; onPiece?: () => void } = {}) =>
  serve((req, _b, res) => {
    if (o.expired) return void res.writeHead(403).end();
    const [, a, b] = /bytes=(\d+)-(\d+)/.exec(req.headers.range ?? '')!;
    if (b !== '0') o.onPiece?.();
    const piece = file.subarray(+a, +b + 1);
    res.writeHead(206, { 'Content-Range': `bytes ${a}-${+a + piece.length - 1}/${file.length}`, 'Content-Length': piece.length }).end(piece);
  });

/** S3's multipart rules, which R2 follows: pieces joined by number, wrong ETag refused, early pieces at least 5 MB */
export async function fakeR2() {
  const objects = new Map<string, Buffer>();
  const uploads = new Map<string, Map<number, { etag: string; body: Buffer }>>();
  let n = 0;
  const url = await serve((req, body, res) => {
    const u = new URL(req.url!, 'http://x');
    const key = decodeURIComponent(u.pathname.split('/').slice(2).join('/'));
    const id = u.searchParams.get('uploadId');
    if (!u.searchParams.get('X-Amz-Signature')) return void res.writeHead(403).end();
    if (req.method === 'POST' && u.searchParams.has('uploads')) {
      uploads.set('up' + ++n, new Map());
      return void res.end(`<InitiateMultipartUploadResult><UploadId>up${n}</UploadId></InitiateMultipartUploadResult>`);
    }
    if (req.method === 'PUT' && id) {
      const etag = `"${++n}"`;
      uploads.get(id)!.set(+u.searchParams.get('partNumber')!, { etag, body });
      return void res.writeHead(200, { ETag: etag }).end();
    }
    if (req.method === 'POST' && id) {
      const want = [...body.toString().matchAll(/<PartNumber>(\d+)<\/PartNumber><ETag>([^<]+)<\/ETag>/g)];
      const got = want.map(([, k, e]) => ({ p: uploads.get(id)?.get(+k), e }));
      if (!got.length || got.some(({ p, e }, i) => !p || p.etag !== e || (i < got.length - 1 && p.body.length < 5 << 20))) return void res.end('<Error><Code>InvalidPart</Code></Error>');
      objects.set(key, Buffer.concat(got.map((g) => g.p!.body)));
      uploads.delete(id);
      return void res.end('<CompleteMultipartUploadResult/>');
    }
    if (req.method === 'PUT') objects.set(key, body);
    if (req.method === 'DELETE') objects.delete(key);
    const o = objects.get(key);
    const part = /bytes=(\d+)-(\d+)/.exec(req.headers.range ?? '');
    if (req.method === 'GET' && o && part) {
      const piece = o.subarray(+part[1], +part[2] + 1);
      return void res.writeHead(206, { 'Content-Range': `bytes ${part[1]}-${+part[1] + piece.length - 1}/${o.length}`, 'Content-Length': piece.length }).end(piece);
    }
    if (req.method === 'HEAD' || req.method === 'GET') return o ? void res.writeHead(200, { 'Content-Length': o.length, ...(u.searchParams.has('response-content-disposition') && { 'Content-Disposition': u.searchParams.get('response-content-disposition')! }) }).end(req.method === 'GET' ? o : undefined) : void res.writeHead(404).end();
    res.end();
  });
  return { url, objects };
}
