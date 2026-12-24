'use client';
import { Mic, MicOff, Video, VideoOff } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Avatar } from '@/components/ui/bits';
import { duration } from '@/lib/format';
import { When } from '@/components/when';
import type { Entry } from '@/lib/types';

export type Wants = { mic: boolean; cam: boolean };

const Over = ({ title, spent = 0, home, action }: { title: string; spent?: number; home: boolean; action?: React.ReactNode }) => (
  <div className="mx-auto max-w-md text-center"><h1>{title}</h1>{spent > 0 && <p className="mt-1 text-on-dark-muted">{duration(spent)} in class</p>}<div className="mt-6 flex flex-wrap justify-center gap-2.5">{action}{home && <Link href="/dashboard" className={buttonVariants({ variant: 'dark' })}>Dashboard</Link>}</div></div>
);

/** Before the room: check the camera, wait for the instructor, or hear why you can't come in */
export function Lobby({ entry, ready, busy, onStart, onReady, spent }: { entry: Entry; ready: boolean; busy: boolean; onStart: (w: Wants) => void; onReady: (w: Wants) => void; spent: number }) {
  // Off to begin with: joining quietly is the safe choice in a class of 100
  const [mic, setMic] = useState(false);
  const [cam, setCam] = useState(false);
  const [blocked, setBlocked] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const host = entry.kind === 'host';
  const c = entry.class;

  useEffect(() => {
    if (!cam) return;
    let stream: MediaStream | null = null;
    let gone = false;
    navigator.mediaDevices?.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } } }).then(
      (s) => {
        if (gone) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        if (video.current) video.current.srcObject = s;
      },
      () => {
        setCam(false);
        setBlocked('Allow the camera in your browser first');
      },
    );
    return () => {
      gone = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [cam]);

  const home = entry.kind !== 'guest';
  if (entry.state === 'over') return <Over title={c.status === 'cancelled' ? 'Class cancelled' : 'Class ended'} spent={spent} home={home} action={home && <Link href={`/classes/${c.slug}`} className={buttonVariants()}>Class page</Link>} />;
  if (entry.state === 'removed') return <Over title="You were removed" home={home} />;
  if (entry.state === 'rejected') return <Over title="You weren’t let in" home={home} />;

  const wants = { mic: mic && entry.media.mic, cam: cam && entry.media.cam };
  const teacher = c.instructor?.name ?? 'The instructor';
  const waiting = entry.state !== 'in';
  const note = entry.state === 'full' ? 'The class is full'
    : host || !waiting ? ''
    : entry.started ? `Waiting for ${teacher} to let you in` : `Waiting for ${teacher} to start`;

  return (
    <div className="mx-auto grid w-full max-w-4xl items-center gap-8 md:grid-cols-[1.15fr_1fr]">
      <div>
        <div className="relative mx-auto grid aspect-video place-items-center overflow-hidden rounded-panel bg-stage max-md:portrait:aspect-[3/4] max-md:portrait:max-h-[52dvh]">
          {cam ? <video ref={video} autoPlay playsInline muted className="absolute inset-0 size-full -scale-x-100 object-cover" /> : <Avatar name={entry.name} className="size-24 bg-stage-line text-3xl text-on-dark" />}
        </div>
        <div className="mt-3 flex justify-center gap-2.5">
          <Button variant={mic ? 'light' : 'dark'} size="icon" className="size-13" aria-label={mic ? 'Mic on' : 'Mic off'} aria-pressed={mic} disabled={!entry.media.mic} onClick={() => setMic(!mic)}>{mic ? <Mic /> : <MicOff />}</Button>
          <Button variant={cam ? 'light' : 'dark'} size="icon" className="size-13" aria-label={cam ? 'Camera on' : 'Camera off'} aria-pressed={cam} disabled={!entry.media.cam} onClick={() => { setBlocked(''); setCam(!cam); }}>{cam ? <Video /> : <VideoOff />}</Button>
        </div>
        {blocked && <p role="alert" className="mt-3 text-center text-sm text-white">{blocked}</p>}
      </div>
      <div className="text-center md:text-left">
        <h1 className="mb-2">{c.title}</h1>
        {!entry.started && !c.instant && <p className="text-on-dark-muted"><When iso={c.startsAt} as="short" /></p>}
        <p className="mt-2 mb-5 text-on-dark-muted" role="status">{note}</p>
        {host && !entry.started ? <Button variant="light" size="lg" className="w-full sm:w-auto" disabled={busy} onClick={() => onStart(wants)}>{busy ? 'Starting…' : 'Start'}</Button>
          : ready && waiting ? null
          : <Button variant="light" size="lg" className="w-full sm:w-auto" disabled={busy} onClick={() => onReady(wants)}>{busy ? 'Joining…' : 'Join'}</Button>}
        {entry.recording && <p className="mt-5 text-sm text-on-dark-muted">This class is being recorded</p>}
      </div>
    </div>
  );
}
