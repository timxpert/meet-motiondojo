// A stand-in for Meet's site on the virtual phone. It runs the site's real phone-app.ts, sends what it gets
// through a real video call (from the page to itself), and writes down every two seconds how much arrived.
import http from 'node:http';
import { appendFileSync, readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const phoneApp = stripTypeScriptTypes(readFileSync(new URL('../../src/lib/phone-app.ts', import.meta.url), 'utf8'));
const html = `<!doctype html><meta name=viewport content="width=device-width"><body style="background:#fff"><h1>Test class</h1><button id=go style="font-size:40px;width:100%;height:300px">Share now</button><script type=module>
import { askForPhoneScreen, inPhoneApp, isSmall, keepInClass, onAppStopped, onBehind, phoneInfo, watchPhoneScreen } from '/phone-app.js';
const log = (x) => fetch('/log', { method: 'POST', body: x });
const real = createImageBitmap;
let size = '', light = 0, pictures = 0;
window.createImageBitmap = async (b) => {
  const p = await real(b);
  const pen = new OffscreenCanvas(8, 8).getContext('2d');
  pen.drawImage(p, 0, 0, 8, 8);
  pictures++;
  size = p.width + 'x' + p.height;
  light = Math.max(...pen.getImageData(0, 0, 8, 8).data.filter((_, i) => i % 4 < 3));
  return p;
};
const call = async (track, stream) => {
  const [a, b] = [new RTCPeerConnection(), new RTCPeerConnection()];
  // Addresses found before the other end is ready are kept for it, or the call may never connect
  const early = [];
  let ready = false;
  const give = (to, c) => (ready ? to.addIceCandidate(c) : early.push([to, c]));
  a.onicecandidate = (e) => e.candidate && give(b, e.candidate);
  b.onicecandidate = (e) => e.candidate && give(a, e.candidate);
  b.ontrack = (e) => { const el = document.createElement(e.track.kind); el.muted = true; el.srcObject = new MediaStream([e.track]); void el.play(); };
  a.addTrack(track, stream);
  await a.setLocalDescription(); await b.setRemoteDescription(a.localDescription);
  await b.setLocalDescription(); await a.setRemoteDescription(b.localDescription);
  ready = true;
  for (const [to, c] of early) await to.addIceCandidate(c);
  return async () => { let n = 0; (await b.getStats()).forEach((s) => { if (s.type === 'inbound-rtp') n = s.kind === 'video' ? s.framesDecoded ?? 0 : s.packetsReceived; }); return n; };
};
await log('opened, app ' + inPhoneApp());
onAppStopped((why) => log('stopped before: ' + why));
let voice = async () => 0, face = async () => 0, screen = async () => 0;
try {
  const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: { width: { ideal: 1280 }, height: { ideal: 720 } } });
  const eye = document.createElement('video'); eye.muted = true; eye.srcObject = s; await eye.play();
  await log('camera ' + eye.videoWidth + 'x' + eye.videoHeight);
  await log('devices ' + s.getTracks().map((t) => t.kind + ':' + t.readyState).sort());
  voice = await call(s.getAudioTracks()[0], s);
  face = await call(s.getVideoTracks()[0], s);
} catch (e) { await log('devices failed ' + e); }
watchPhoneScreen(() => log(isSmall() ? 'small' : 'full')); onBehind((b) => log(b ? 'behind' : 'front')); setInterval(() => log('phone ' + phoneInfo()), 9000);
keepInClass(true, () => { log('left'); keepInClass(false); });
go.onclick = async () => {
  await log('asked');
  try {
    if (!(await askForPhoneScreen())) return log('said no');
    const s = await navigator.mediaDevices.getDisplayMedia();
    s.getVideoTracks()[0].addEventListener('ended', () => log('share ended'));
    screen = await call(s.getVideoTracks()[0], s);
    await log('sharing');
  } catch (e) { await log('share failed ' + e); }
};
setInterval(async () => log(['sent', 'screen=' + await screen(), 'voice=' + await voice(), 'face=' + await face(), 'pictures=' + pictures, 'size=' + size, 'light=' + light, document.visibilityState].join(' ')), 2000);
</script>`;
http.createServer((q, r) => {
  if (q.url === '/phone-app.js') return void r.writeHead(200, { 'Content-Type': 'text/javascript' }).end(phoneApp);
  if (q.method !== 'POST') return void r.writeHead(200, { 'Content-Type': 'text/html' }).end(html);
  let b = '';
  q.on('data', (c) => (b += c)).on('end', () => { appendFileSync('page.log', b + '\n'); r.end(); });
}).listen(8080);
