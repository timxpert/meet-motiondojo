// A stand-in for Meet's site on the virtual phone. It uses the camera and mic, asks the app to share, and writes down what it hears.
import http from 'node:http';
import { appendFileSync } from 'node:fs';
const html = `<!doctype html><meta name=viewport content="width=device-width"><h1 id=t>Test class</h1><button id=go style="font-size:40px;width:100%;height:300px">Share now</button><script>
const log = (x) => fetch('/log', { method: 'POST', body: x });
const pass = () => 'x.' + btoa(JSON.stringify({ room_id: 'r', role: 'presenter', user_id: 'u', exp: 9e9 })) + '.y';
(async () => {
  await log('bridge ' + typeof window.MeetApp);
  await log('getDisplayMedia ' + typeof navigator.mediaDevices?.getDisplayMedia);
  try { const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: true }); await log('devices ' + s.getTracks().map((t) => t.kind + ':' + t.readyState).sort()); } catch (e) { await log('devices failed ' + e); }
  MeetApp.onmessage = (e) => log('app says ' + e.data);
  go.onclick = () => { log('asked'); MeetApp.postMessage(JSON.stringify({ type: 'share', name: 'Ada', token: pass() })); };
  setInterval(() => log('alive ' + document.visibilityState), 2000);
})();
</script>`;
http.createServer((q, r) => {
  if (q.method !== 'POST') return void r.writeHead(200, { 'Content-Type': 'text/html' }).end(html);
  let b = '';
  q.on('data', (c) => (b += c)).on('end', () => { appendFileSync('page.log', b + '\n'); r.end(); });
}).listen(8080);
