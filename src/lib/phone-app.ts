/* The Motion Dojo Meet Android app (see android/) opens this site and adds what
   a browser can't do: pictures of the phone's screen, and staying in class behind
   other apps. It only offers this to Meet's own address.

   The app sends the screen as pictures and this page puts them in the class, so the
   phone has one connection to the room, not two. */

type Bridge = { postMessage(text: string): void; onmessage: ((e: { data: string | ArrayBuffer }) => void) | null };
type FromApp = { type: 'sharing' | 'cancelled' | 'failed' | 'ended' | 'leave' | 'stopped' | 'picture'; why?: string; jpeg?: string };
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

let now: { film: Film; last: ImageBitmap; again: ReturnType<typeof setInterval>; shown: boolean } | null = null;
let answer: ((m: FromApp) => void) | null = null;
const watchers = new Set<() => void>();
const changed = () => watchers.forEach((f) => f());

/** Sharing has begun, but they haven't opened anything to show yet */
export const nothingShownYet = () => Boolean(now && !now.shown);
export const watchPhoneScreen = (f: () => void) => {
  watchers.add(f);
  return () => void watchers.delete(f);
};
let left: () => void = () => {};
let stopped: (why: string) => void = () => {};

/* While Meet is in front, a picture of the screen is a picture of Meet, showing itself smaller and smaller.
   So those are left out, and the class keeps seeing the last app that was open. */
const LEAVING = 500; // Meet is still sliding off the screen
let awayAt = 0;
if (typeof window !== 'undefined')
  window.addEventListener('blur', () => {
    awayAt = Date.now();
    if (now) send({ type: 'got' });
  });

async function picture(data: ArrayBuffer) {
  if (document.hasFocus()) return; // asked for again when they leave Meet
  const early = awayAt + LEAVING - Date.now();
  if (early > 0) return void setTimeout(() => void picture(data), early);
  try {
    const p = await createImageBitmap(new Blob([data], { type: 'image/jpeg' }));
    if (!now) return p.close();
    now.film.show(p);
    now.last.close();
    now.last = p;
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
  const { film: f, last, again } = now;
  now = null;
  clearInterval(again);
  last.close();
  changed();
  f.track.stop();
  f.track.dispatchEvent(new Event('ended')); // what a browser does when sharing is stopped from outside the page
}

function listen() {
  inside().MeetPhone!.onmessage = ({ data }) => {
    if (typeof data !== 'string') return void picture(data);
    const m = JSON.parse(data) as FromApp;
    if (m.type === 'picture') return void picture(Uint8Array.from(atob(m.jpeg!), (c) => c.charCodeAt(0)).buffer); // an older Android can only send text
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
  // Android only sends a picture when something moves. Repeating the last one lets people who join later see it.
  now = { film: f, last, again: setInterval(() => now?.film.show(now.last), 1000), shown: false };
  changed();
  navigator.mediaDevices.getDisplayMedia = async () => new MediaStream([f.track]);
  return true;
}
export function stopPhoneScreen() {
  if (now) send({ type: 'stop' });
  finish();
}

/** While in a class, the app keeps it going behind other apps, with a Leave button in the notification */
export function keepInClass(on: boolean, leave: () => void = () => {}) {
  left = leave;
  if (!inPhoneApp()) return;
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
