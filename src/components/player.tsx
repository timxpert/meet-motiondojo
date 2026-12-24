'use client';
import { Download } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { bytes } from '@/lib/format';
import { api } from '@/lib/request';
import type { RecordingCard } from '@/lib/types';
import { Button, buttonVariants } from './ui/button';
import { Confirm } from './ui/dialog';
import { Problem } from './ui/form';

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

/** The phone's or browser's own player, so full screen, scrubbing and casting work as people expect */
export function Player({ src, poster, id, title }: { src: string; poster: string | null; id: string; title: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [speed, setSpeed] = useState(1);
  const [error, setError] = useState('');
  const key = `meet-watch-${id}`;
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    // Carry on from where they stopped, on this device
    let at = 0;
    try { at = Number(localStorage.getItem(key)) || 0; } catch {}
    const ready = () => { if (at > 10 && at < v.duration - 20) v.currentTime = at; };
    const save = () => { try { localStorage.setItem(key, String(Math.floor(v.currentTime))); } catch {} };
    if (v.readyState > 0) ready();
    else v.addEventListener('loadedmetadata', ready, { once: true });
    v.addEventListener('pause', save);
    const t = setInterval(() => !v.paused && save(), 10_000);
    return () => { v.removeEventListener('pause', save); clearInterval(t); };
  }, [key]);
  return (
    <div>
      <video ref={video} src={src} poster={poster ?? undefined} controls playsInline preload="metadata" controlsList="nodownload" aria-label={title} className="aspect-video w-full rounded-panel bg-ink" onError={() => setError('The video stopped loading. Reload the page to keep watching.')} />
      <Problem className="mt-3">{error}</Problem>
      <div role="group" aria-label="Playback speed" className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="mr-1.5 text-sm text-muted">Speed</span>
        {SPEEDS.map((s) => <button key={s} type="button" aria-pressed={speed === s} onClick={() => { setSpeed(s); if (video.current) video.current.playbackRate = s; }} className={cn('h-9 min-w-12 rounded-control px-2.5 text-sm font-semibold hover:bg-tint', speed === s && 'bg-ink text-white hover:bg-ink')}>{s}×</button>)}
      </div>
    </div>
  );
}

/** Both files, for posting in Connect */
export function Downloads({ r }: { r: Pick<RecordingCard, 'id' | 'status' | 'sizeBytes' | 'audio' | 'audioBytes'> }) {
  const router = useRouter();
  const [ask, setAsk] = useState(false);
  const [error, setError] = useState('');
  const go = (p: Promise<unknown>, then: () => void) => p.then(then, (e) => { setAsk(false); setError((e as Error).message); });
  const link = (type: 'video' | 'audio', size: number | null) => <a href={`/api/recordings/${r.id}/download?type=${type}`} className={buttonVariants({ variant: type === 'video' ? 'primary' : 'outline' })}><Download />Download {type}{size !== null && ` (${bytes(size)})`}</a>;
  return (
    <div>
      <div className="flex flex-wrap gap-2.5">
        {r.status === 'ready' && link('video', r.sizeBytes)}
        {r.audio === 'ready' && link('audio', r.audioBytes)}
        {(r.status === 'failed' || r.audio === 'failed') && <Button variant="outline" onClick={() => go(api(`recordings/${r.id}`, 'POST', {}), () => router.refresh())}>{r.status === 'failed' ? 'Try saving again' : 'Try the audio again'}</Button>}
        {['ready', 'failed'].includes(r.status) && <Button variant="ghost" onClick={() => setAsk(true)}>Delete</Button>}
      </div>
      {r.audio === 'making' && <p className="mt-3 text-muted">The audio file is being made. Reload in a minute.</p>}
      {r.audio === 'failed' && <p className="mt-3 text-muted">The audio couldn’t be separated from this video.</p>}
      <Problem className="mt-3">{error}</Problem>
      <Confirm open={ask} onClose={() => setAsk(false)} title="Delete this recording?" body="The video and audio are removed from storage. This can’t be undone." action="Delete recording" onConfirm={() => go(api(`recordings/${r.id}`, 'DELETE', {}), () => router.push('/recordings'))} />
    </div>
  );
}
