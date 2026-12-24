'use client';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { cn } from '@/lib/cn';
import { api } from '@/lib/request';
import type { Faces } from '@/lib/types';
import { createRoom, type LiveRoom, type RoomState } from '@/video';
import { useFaces } from './faces';
import { Stage } from './stage';

const nothing: RoomState = { status: 'idle', peers: [], can: { mic: false, cam: false, screen: false }, recording: false, soundBlocked: false };

/** What the recording shows. Opened by the video service's recorder, never by a person. */
export function Recorder({ classId, sealed }: { classId: string; sealed: string }) {
  const [room, setRoom] = useState<LiveRoom | null>(null);
  const [title, setTitle] = useState('');
  const started = useRef(false);
  const live = useSyncExternalStore(useCallback((f) => room?.subscribe(f) ?? (() => {}), [room]), () => room?.get() ?? nothing, () => nothing);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // Faces are asked for at the size of their tile. An upright recording is drawn at twice its size (below), which that
    // sum doesn't know, and this recorder has the connection for the best there is.
    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
    const r = createRoom();
    setRoom(r);
    void api<{ title: string; token: string }>('recorder', 'POST', { classId, key: sealed }).then((s) => {
      setTitle(s.title);
      return r.join({ token: s.token, name: 'Recorder', mic: false, cam: false });
    });
  }, [classId, sealed]);
  const { peers } = useFaces(live.peers, () => api<{ faces: Faces }>('recorder', 'POST', { classId, key: sealed }).then((s) => s.faces));
  // A small class shows everyone. In a big one, people who only listen don't need a tile, and
  // someone who spoke keeps theirs for a while, so tiles don't come and go with every sentence.
  const heard = useRef(new Map<string, number>());
  const now = Date.now();
  peers.filter((p) => p.speaking).forEach((p) => heard.current.set(p.person, now));
  const seen = peers.length <= 4 ? peers : peers.filter((p) => p.host || p.cam || p.screen || now - (heard.current.get(p.person) ?? 0) < 30_000);
  return (
    // An upright recording is 1080 wide, so everything on it is drawn larger to be read on a phone
    <div className="fixed inset-0 flex flex-col bg-ink text-on-dark portrait:[zoom:2]">
      {room && live.status !== 'idle' && <Stage room={room} peers={seen} bare />}
      <div className={cn('flex h-11 items-center gap-2.5 px-4 pb-1.5', seen.some((p) => p.screen) && 'portrait:hidden')}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon-192.png" alt="" className="size-6 rounded-md" />
        <span className="truncate font-semibold">{title}</span>
      </div>
    </div>
  );
}
