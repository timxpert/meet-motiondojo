'use client';
import { Mic, MicOff, Video, VideoOff } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import { When } from '@/components/when';
import type { Entry } from '@/lib/types';

export type Wants = { mic: boolean; cam: boolean };

const Over = ({ title, body, home, action }: { title: string; body: string; home: boolean; action?: React.ReactNode }) => (
  <div className="mx-auto max-w-md text-center"><h1 className="mb-3">{title}</h1><p className="mb-6 text-on-dark-muted">{body}</p><div className="flex flex-wrap justify-center gap-2.5">{action}{home && <Link href="/dashboard" className={buttonVariants({ variant: 'dark' })}>Back to dashboard</Link>}</div></div>
);

/** Before the room: check the camera, wait for the instructor, or hear why you can't come in */
export function Lobby({ entry, ready, busy, onStart, onReady, recording }: { entry: Entry; ready: boolean; busy: boolean; onStart: (w: Wants) => void; onReady: (w: Wants) => void; recording: boolean }) {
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
    navigator.mediaDevices?.getUserMedia({ video: { width: 640 } }).then(
      (s) => {
        if (gone) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        if (video.current) video.current.srcObject = s;
      },
      () => {
        setCam(false);
        setBlocked('Your browser is blocking the camera. Allow it for this site to show your video.');
      },
    );
    return () => {
      gone = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [cam]);

  const home = entry.kind !== 'guest';
  if (entry.state === 'over') return <Over title={c.status === 'cancelled' ? 'This class was cancelled' : 'This class has ended'} body={c.recordingEnabled && c.status === 'ended' && home ? 'Class recordings are posted in Motion Dojo Connect.' : 'You can close this page.'} home={home} action={home && <Link href={`/classes/${c.slug}`} className={buttonVariants()}>Open class page</Link>} />;
  if (entry.state === 'removed') return <Over title="You were removed from this class" body="Contact your instructor if this was a mistake." home={home} />;
  if (entry.state === 'rejected') return <Over title="You weren’t let in" body="Ask the instructor for a new link." home={home} />;

  const wants = { mic: mic && entry.media.mic, cam: cam && entry.media.cam };
  const teacher = c.instructor?.name ?? 'The instructor';
  const waiting = entry.state !== 'in';
  const note = entry.state === 'full' ? 'The class is full. You’ll join as soon as someone leaves.'
    : host && !entry.started ? (c.instant ? 'People with the link can join once you start.' : 'Students get an alert and can join once you start.')
    : !entry.started ? `${teacher} hasn’t started the class yet.`
    : waiting ? `${teacher} will let you in.` : 'The class is live.';

  return (
    <div className="mx-auto grid w-full max-w-4xl items-center gap-8 md:grid-cols-[1.15fr_1fr]">
      <div>
        <div className="relative grid aspect-video place-items-center overflow-hidden rounded-panel bg-stage">
          {cam ? <video ref={video} autoPlay playsInline muted className="absolute inset-0 size-full -scale-x-100 object-cover" /> : <p className="px-6 text-center text-on-dark-muted">{entry.media.cam ? 'Your camera is off' : 'Cameras are off for students in this class'}</p>}
        </div>
        <div className="mt-3 flex justify-center gap-2.5">
          <Button variant={mic ? 'light' : 'dark'} aria-pressed={mic} disabled={!entry.media.mic} onClick={() => setMic(!mic)}>{mic ? <Mic /> : <MicOff />}Mic {mic ? 'on' : 'off'}</Button>
          <Button variant={cam ? 'light' : 'dark'} aria-pressed={cam} disabled={!entry.media.cam} onClick={() => { setBlocked(''); setCam(!cam); }}>{cam ? <Video /> : <VideoOff />}Camera {cam ? 'on' : 'off'}</Button>
        </div>
        {blocked && <p role="alert" className="mt-3 text-center text-sm text-white">{blocked}</p>}
      </div>
      <div className="text-center md:text-left">
        <h1 className="mb-2">{c.title}</h1>
        <p className="text-on-dark-muted"><When iso={c.startsAt} /></p>
        <p className="mt-5 mb-4 text-lg" role="status">{ready && waiting ? `${note} You’ll join automatically.` : note}</p>
        {host && !entry.started ? <Button variant="light" size="lg" className="w-full sm:w-auto" disabled={busy} onClick={() => onStart(wants)}>{busy ? 'Starting…' : 'Start class'}</Button>
          : ready && waiting ? null
          : <Button variant="light" size="lg" className="w-full sm:w-auto" disabled={busy} onClick={() => onReady(wants)}>{busy ? 'Joining…' : waiting ? 'Join when it opens' : 'Join class'}</Button>}
        {recording && <p className="mt-5 text-sm text-on-dark-muted">This class is recorded, including anyone who speaks or turns on their camera. The team may post it in Motion Dojo Connect.</p>}
      </div>
    </div>
  );
}
