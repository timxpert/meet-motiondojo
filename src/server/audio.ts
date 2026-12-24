/* Takes the sound out of a recording: an MP4 in, an M4A out. The sound is
   copied, not converted, so nothing is lost and it takes seconds. An MP4 keeps
   an index ("moov") saying where each piece of sound sits between the pictures.
   We read the index, collect those pieces, and write a new index for them. */

type Read = (from: number, to: number) => Promise<Uint8Array>;
type Box = { type: string; at: number; body: number; end: number };

const WINDOW = 16 * 1024 * 1024;
const AT_ONCE = 3;
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const name = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));

function header(b: Uint8Array, at: number, end: number): Box {
  const v = view(b);
  let size = v.getUint32(at);
  let body = at + 8;
  if (size === 1) {
    size = Number(v.getBigUint64(at + 8));
    body = at + 16;
  } else if (size === 0) size = end - at;
  return { type: name(b, at + 4), at, body, end: at + size };
}
function boxes(b: Uint8Array, from: number, end: number): Box[] {
  const out: Box[] = [];
  for (let at = from; at + 8 <= end; ) {
    const box = header(b, at, end);
    if (box.end <= at || box.end > end) throw new Error('the file’s index is damaged');
    out.push(box);
    at = box.end;
  }
  return out;
}
const find = (b: Uint8Array, inside: Box, ...path: string[]): Box | undefined => {
  let box: Box | undefined = inside;
  for (const type of path) box = box && boxes(b, box.body, box.end).find((x) => x.type === type);
  return box;
};
const need = (b: Uint8Array, inside: Box, ...path: string[]): Box => {
  const box = find(b, inside, ...path);
  if (!box) throw new Error(`the sound has no ${path.at(-1)} table`);
  return box;
};

function make(type: string, ...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(8 + parts.reduce((n, p) => n + p.length, 0));
  view(out).setUint32(0, out.length);
  out.set([...type].map((c) => c.charCodeAt(0)), 4);
  let at = 8;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
const words = (...n: number[]) => {
  const out = new Uint8Array(n.length * 4);
  n.forEach((x, i) => view(out).setUint32(i * 4, x));
  return out;
};

async function readIndex(read: Read, size: number): Promise<Uint8Array> {
  for (let at = 0; at + 8 <= size; ) {
    const box = header(await read(at, Math.min(at + 16, size)), 0, size - at);
    if (at === 0 && box.type !== 'ftyp') break;
    if (box.type === 'moov') return read(at, at + box.end);
    if (box.end < 8) break;
    at += box.end;
  }
  throw new Error('this is not an MP4 file');
}

/** Where each run of sound sits in the file */
function chunksOf(moov: Uint8Array, stbl: Box): { at: number; length: number }[] {
  const v = view(moov);
  const stsz = need(moov, stbl, 'stsz').body;
  const stsc = need(moov, stbl, 'stsc').body;
  const wide = find(moov, stbl, 'co64');
  const offsets = (wide ?? need(moov, stbl, 'stco')).body;
  const same = v.getUint32(stsz + 4);
  const sizeOf = (i: number) => same || v.getUint32(stsz + 12 + i * 4);
  const runs = v.getUint32(stsc + 4);
  const out: { at: number; length: number }[] = [];
  let sample = 0;
  let run = 0;
  for (let c = 0; c < v.getUint32(offsets + 4); c++) {
    while (run + 1 < runs && v.getUint32(stsc + 8 + (run + 1) * 12) <= c + 1) run++;
    let length = 0;
    for (let k = v.getUint32(stsc + 12 + run * 12); k > 0; k--) length += sizeOf(sample++);
    out.push({ at: wide ? Number(v.getBigUint64(offsets + 8 + c * 8)) : v.getUint32(offsets + 8 + c * 4), length });
  }
  return out;
}

/** read(from, to) returns those bytes of the file, `to` not included */
export async function takeAudio(read: Read, size: number, end = Infinity): Promise<Uint8Array<ArrayBuffer>> {
  const moov = await readIndex(read, size);
  const root = header(moov, 0, moov.length);
  const inside = boxes(moov, root.body, root.end);
  if (inside.some((x) => x.type === 'mvex')) throw new Error('the recording is a fragmented MP4, which can’t be separated yet');
  const track = inside.find((x) => {
    const h = x.type === 'trak' && find(moov, x, 'mdia', 'hdlr');
    return h && name(moov, h.body + 8) === 'soun';
  });
  if (!track) throw new Error('the recording has no sound');
  const chunks = chunksOf(moov, need(moov, track, 'mdia', 'minf', 'stbl'));
  const total = chunks.reduce((n, c) => n + c.length, 0);

  // The new index: the same sound track, pointing at the new positions. Its
  // size doesn't depend on the positions, so it's built twice: to measure, then for real.
  const rebuild = (box: Box, start: number): Uint8Array => {
    if (box.type === 'stco' || box.type === 'co64') {
      let at = start;
      return make('stco', words(0, chunks.length, ...chunks.map((c) => (at += c.length) - c.length)));
    }
    if (!['moov', 'trak', 'mdia', 'minf', 'stbl'].includes(box.type)) return moov.slice(box.at, box.end);
    const keep = boxes(moov, box.body, box.end).filter((x) => (box.type !== 'moov' ? true : x.type === 'mvhd' || x.at === track.at));
    return make(box.type, ...keep.map((x) => rebuild(x, start)));
  };
  const brand = new TextEncoder().encode('M4A \0\0\0\0M4A mp42isom');
  const ftyp = make('ftyp', brand);
  const start = ftyp.length + rebuild(root, 0).length + 8;
  const index = rebuild(root, start);
  const out = new Uint8Array(start + total);
  out.set(ftyp);
  out.set(index, ftyp.length);
  view(out).setUint32(start - 8, total + 8);
  out.set(new TextEncoder().encode('mdat'), start - 4);

  // Sound and pictures alternate every moment, so read big stretches and pick the sound out
  type Part = { from: number; to: number; pieces: { at: number; length: number; into: number }[] };
  const parts: Part[] = [];
  let into = start;
  for (const c of chunks) {
    const last = parts.at(-1);
    if (last && c.at >= last.from && c.at + c.length - last.from <= WINDOW) {
      last.to = Math.max(last.to, c.at + c.length);
      last.pieces.push({ ...c, into });
    } else parts.push({ from: c.at, to: c.at + c.length, pieces: [{ ...c, into }] });
    into += c.length;
  }
  let next = 0;
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let p = parts[next++]; p; p = parts[next++]) {
        if (Date.now() > end) throw new Error('ran out of time');
        const got = await read(p.from, p.to);
        if (got.length !== p.to - p.from) throw new Error('part of the file didn’t arrive');
        for (const x of p.pieces) out.set(got.subarray(x.at - p.from, x.at - p.from + x.length), x.into);
      }
    }),
  );
  return out;
}
