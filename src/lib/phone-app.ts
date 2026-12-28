/* The Motion Dojo Meet Android app (see android/) opens this site and adds what
   a browser can't do: pictures of the phone's screen, and staying in class behind
   other apps. It only offers this to Meet's own address.

   The app sends the screen as pictures and this page puts them in the class, so the
   phone has one connection to the room, not two. It sends none while Meet is in front:
   that would be Meet showing itself, smaller and smaller. The class keeps the last one. */

type Bridge = { postMessage(text: string): void; onmessage: ((e: { data: string | ArrayBuffer }) => void) | null };
type FromApp = { type: 'sharing' | 'cancelled' | 'failed' | 'ended' | 'leave' | 'stopped' | 'picture' | 'small' | 'full' | 'behind' | 'front' | 'phone'; why?: string; jpeg?: string };
/** `out` is the copy that's in the class. The room stops its copy when the connection is lost; ours carries on. */
type Film = { track: MediaStreamTrack; show(picture: ImageBitmap): void };
type Pipe = MediaStreamTrack & { writable: WritableStream<VideoFrame> };

const inside = () => (typeof window === 'undefined' ? {} : (window as unknown as { MeetPhone?: Bridge; MeetApp?: Bridge; MediaStreamTrackGenerator?: new (o: { kind: 'video' }) => Pipe }));
const send = (m: object) => inside().MeetPhone?.postMessage(JSON.stringify(m));

export const inPhoneApp = () => Boolean(inside().MeetPhone);
/** The first version of the app, which couldn't share a screen without stopping */
export const inOldPhoneApp = () => !inPhoneApp() && Boolean(inside().MeetApp);

/** A video track made from pictures */
function film(): Film {
  const Generator = inside().MediaStreamTrackGenerator;
  if (Generator) {
    const track = new Generator({ kind: 'video' });
    const out = track.writable.getWriter();
    // Unlike a canvas, this keeps going while the page is behind another app
    return { track, show: (p) => void out.write(new VideoFrame(p, { timestamp: Math.round(performance.now() * 1000) })).catch(() => {}) };
  }
  const c = document.createElement('canvas');
  const pen = c.getContext('2d')!;
  const [track] = c.captureStream().getVideoTracks();
  return {
    track,
    show(p) {
      if (c.width !== p.width || c.height !== p.height) Object.assign(c, { width: p.width, height: p.height });
      pen.drawImage(p, 0, 0);
    },
  };
}

let now: { film: Film; out?: MediaStreamTrack; last: ImageBitmap; again: ReturnType<typeof setTimeout>; shown: boolean } | null = null;
/** Android only sends a picture when something moves, and the video call may skip any one picture. When that's the
 *  last of a movement, the class is left looking at an old screen. So each is shown again at once, a few times,
 *  and then every second for people who join later. */
export const showAgainAfter = (times: number) => (times < 3 ? 110 : 1000);
function repeat(times = 0) {
  if (!now) return;
  clearTimeout(now.again);
  now.again = setTimeout(() => {
    now?.film.show(now.last);
    repeat(times + 1);
  }, showAgainAfter(times));
}
let answer: ((m: FromApp) => void) | null = null;
const watchers = new Set<() => void>();
const changed = () => watchers.forEach((f) => f());

/** Sharing has begun, but they haven't opened anything to show yet */
export const nothingShownYet = () => Boolean(now && !now.shown);
/** The phone's screen is still being shared, even if the class isn't getting it right now */
export const phoneScreenOn = () => Boolean(now);
export const watchPhoneScreen = (f: () => void) => {
  watchers.add(f);
  return () => void watchers.delete(f);
};
/** Meet is in the small floating window */
let small = false;
export const isSmall = () => small;
let behind: (is: boolean) => void = () => {};
/** Whether another app is in front */
export const onBehind = (f: (is: boolean) => void) => void (behind = f);
let phone = '';
/** The phone's model and settings that matter for staying in class */
export const phoneInfo = () => phone || 'browser';
/** Opens the phone's setting that lets Meet run behind other apps */
export const askToStayOn = () => send({ type: 'battery' });
let left: () => void = () => {};
let stopped: (why: string) => void = () => {};

async function picture(data: ArrayBuffer) {
  try {
    const p = await createImageBitmap(new Blob([data], { type: 'image/jpeg' }));
    if (!now) return p.close();
    now.film.show(p);
    now.last.close();
    now.last = p;
    repeat();
    if (!now.shown) {
      now.shown = true;
      changed();
    }
  } finally {
    send({ type: 'got' }); // the app waits for this, so a slow phone sends fewer pictures instead of falling behind
  }
}

function finish() {
  if (!now) return;
  const { film: f, out, last, again } = now;
  now = null;
  clearTimeout(again);
  last.close();
  changed();
  f.track.stop();
  out?.stop();
  out?.dispatchEvent(new Event('ended')); // what a browser does when sharing is stopped from outside the page
}

function listen() {
  inside().MeetPhone!.onmessage = ({ data }) => {
    if (typeof data !== 'string') return void picture(data);
    const m = JSON.parse(data) as FromApp;
    if (m.type === 'picture') return void picture(Uint8Array.from(atob(m.jpeg!), (c) => c.charCodeAt(0)).buffer); // an older Android can only send text
    if (m.type === 'small' || m.type === 'full') {
      small = m.type === 'small';
      return changed();
    }
    if (m.type === 'behind' || m.type === 'front') return behind(m.type === 'behind');
    if (m.type === 'phone') return void (phone = m.why ?? '');
    if (m.type === 'leave') return left();
    if (m.type === 'stopped') return stopped(m.why ?? '');
    if (m.type === 'ended') return finish();
    answer?.(m);
  };
}

/** What the class sees until there's something to show */
function card(): ImageBitmap {
  const c = new OffscreenCanvas(720, 1280);
  const pen = c.getContext('2d')!;
  pen.fillStyle = '#0a0a0a';
  pen.fillRect(0, 0, 720, 1280);
  pen.fillStyle = '#ffffff';
  pen.font = '600 36px Sora, sans-serif';
  pen.textAlign = 'center';
  pen.fillText('Starting soon', 360, 640);
  return c.transferToImageBitmap();
}

/** Asks Android for the screen. After a yes, the page's getDisplayMedia() gives it, as it would on a computer. False if they said no. */
export async function askForPhoneScreen(): Promise<boolean> {
  finish();
  listen();
  const m = await new Promise<FromApp>((done) => {
    answer = done;
    send({ type: 'share' });
  });
  if (m.type === 'cancelled') return false;
  if (m.type === 'failed') throw new Error(m.why);
  const f = film();
  const last = card();
  f.show(last);
  now = { film: f, last, again: setTimeout(() => {}), shown: false };
  repeat();
  changed();
  send({ type: 'got' });
  navigator.mediaDevices.getDisplayMedia = async () => {
    if (!now) throw new DOMException('Not sharing', 'NotAllowedError');
    now.out = f.track.clone();
    return new MediaStream([now.out]);
  };
  return true;
}
export function stopPhoneScreen() {
  if (now) send({ type: 'stop' });
  finish();
}

/** 100ms waits for a hidden page to be looked at again before it takes back a microphone Android borrowed, and until then
 *  the class hears nothing. In the app a class goes on without being looked at, so the page always counts as visible. */
let inClass = false;
function alwaysVisible() {
  if (Object.getOwnPropertyDescriptor(document, 'visibilityState')) return;
  const real = (name: 'visibilityState' | 'hidden') => Object.getOwnPropertyDescriptor(Document.prototype, name)!.get!.call(document);
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (inClass ? 'visible' : real('visibilityState')) });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => !inClass && real('hidden') });
}

/** While in a class, the app keeps it going behind other apps, with a Leave button in the notification */
export function keepInClass(on: boolean, leave: () => void = () => {}) {
  left = leave;
  if (!inPhoneApp()) return;
  inClass = on;
  alwaysVisible();
  listen();
  send({ type: 'class', on });
}
/** Why the app stopped last time, if it did */
export function onAppStopped(fn: (why: string) => void) {
  stopped = fn;
  if (!inPhoneApp()) return;
  listen();
  send({ type: 'hello' });
}
/** Android's share menu, which web pages inside an app don't have */
export const sendLink = (title: string, url: string) => send({ type: 'send', text: `${title}\n${url}` });
