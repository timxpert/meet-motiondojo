'use client';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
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
    const r = createRoom();
    setRoom(r);
    void api<{ title: string; token: string }>('recorder', 'POST', { classId, key: sealed }).then((s) => {
      setTitle(s.title);
      return r.join({ token: s.token, name: 'Recorder', mic: false, cam: false });
    });
  }, [classId, sealed]);
  const { peers } = useFaces(live.peers, () => api<{ faces: Faces }>('recorder', 'POST', { classId, key: sealed }).then((s) => s.faces));
  // People who only listen don't need a tile in the recording
  const seen = peers.filter((p) => p.host || p.cam || p.screen || p.speaking);
  return (
    <div className="fixed inset-0 flex flex-col bg-ink text-on-dark">
      {room && live.status !== 'idle' && <Stage room={room} peers={seen} bare />}
      <div className="flex h-11 items-center gap-2.5 px-4 pb-1.5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon-192.png" alt="" className="size-6 rounded-md" />
        <span className="truncate font-semibold">{title}</span>
      </div>
    </div>
  );
}
