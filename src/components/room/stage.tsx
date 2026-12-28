'use client';
import { ChevronLeft, ChevronRight, Hand, Maximize, Mic, MicOff, MonitorUp } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { Button } from '@/components/ui/button';
import { Avatar } from '@/components/ui/bits';
import { cn } from '@/lib/cn';
import { nothingShownYet, watchPhoneScreen } from '@/lib/phone-app';
import type { LiveRoom, Peer } from '@/video';

export function Video({ room, track, mirror, fit, videoRef }: { room: LiveRoom; track: string; mirror?: boolean; fit: 'face' | 'contain'; videoRef?: RefObject<HTMLVideoElement | null> }) {
  const own = useRef<HTMLVideoElement>(null);
  const ref = videoRef ?? own;
  // Faces fill their tile, except an upright one in a wide tile: that would leave only a nose
  const [whole, setWhole] = useState(false);
  const measure = () => {
    const v = ref.current;
    if (v?.videoWidth) setWhole(v.videoHeight > v.videoWidth && v.clientWidth > v.clientHeight);
  };
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    void room.show(track, el).catch(() => {});
    return () => void room.hide(track, el).catch(() => {});
  }, [room, track, ref]);
  return <video ref={ref} autoPlay playsInline muted onLoadedMetadata={measure} onResize={measure} className={cn('size-full', fit === 'face' && !whole ? 'object-cover' : 'object-contain', mirror && '-scale-x-100')} />;
}

export function Tile({ room, peer, className, large }: { room: LiveRoom; peer: Peer; className?: string; large?: boolean }) {
  return (
    <div className={cn('relative grid min-h-0 min-w-0 place-items-center overflow-hidden rounded-[14px] bg-stage outline-2 -outline-offset-2 outline-transparent', peer.speaking && 'outline-white', className)}>
      {peer.cam ? <div className="absolute inset-0"><Video room={room} track={peer.cam} mirror={peer.me} fit="face" /></div> : <Avatar name={peer.name} src={peer.photo} className={cn('bg-stage-line text-on-dark', large ? 'size-24 text-3xl' : 'size-12 text-base')} />}
      <span className="absolute bottom-1.5 left-1.5 flex max-w-[calc(100%-12px)] items-center gap-1.5 rounded-lg bg-ink/80 px-2 py-1 text-[13px] text-on-dark">
        {!peer.mic && <MicOff className="size-3.5 shrink-0 text-on-dark-muted" aria-label="Muted" />}
        <span className="truncate">{peer.me ? 'You' : peer.name}</span>
      </span>
      {peer.hand && <span className="absolute top-1.5 right-1.5 grid size-8 place-items-center rounded-full bg-white text-ink"><Hand className="size-4.5" aria-label="Hand raised" /></span>}
    </div>
  );
}

/** Whoever matters most first: the instructor, raised hands, people talking, cameras that are on */
const byInterest = (a: Peer, b: Peer) => Number(b.host) - Number(a.host) || Number(b.hand) - Number(a.hand) || Number(b.speaking) - Number(a.speaking) || Number(Boolean(b.cam)) - Number(Boolean(a.cam));

const useMedia = (query: string, first: boolean) => {
  const [is, setIs] = useState(first);
  useEffect(() => {
    const m = window.matchMedia(query);
    const f = () => setIs(m.matches);
    f();
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, [query]);
  return is;
};

/** The presentation area. A shared screen always gets the most room. */
export function Stage({ room, peers, screenRef, bare }: { room: LiveRoom; peers: Peer[]; screenRef?: RefObject<HTMLVideoElement | null>; bare?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const wide = useMedia('(min-width: 768px)', true);
  const upright = useMedia('(orientation: portrait)', false);
  const waiting = useSyncExternalStore(watchPhoneScreen, nothingShownYet, () => false);
  const [page, setPage] = useState(0);
  const [full, setFull] = useState(false);
  const talking = useRef<string | null>(null);

  const people = useMemo(() => [...peers].sort(byInterest), [peers]);
  const sharer = people.find((p) => p.screen);
  // Keep showing the last person who spoke, so the picture doesn't jump at every pause
  const speaker = people.find((p) => p.speaking && !p.me);
  if (speaker) talking.current = speaker.id;
  const focus = people.find((p) => p.id === talking.current) ?? people.find((p) => p.host) ?? people[0];

  useEffect(() => {
    const f = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);
  const fullScreen = async () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    if (box.current?.requestFullscreen) return box.current.requestFullscreen().catch(() => {});
    // iPhones only allow the video itself to go full screen
    (box.current?.querySelector('video') as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null)?.webkitEnterFullscreen?.();
  };

  if (!focus) return <div className="grid flex-1 place-items-center p-6 text-center text-on-dark-muted">Nobody else is here yet.</div>;

  // A small class is a grid. A big one, a shared screen or a recording puts one picture first.
  const me = people.find((p) => p.me);
  if (people.length === 2 && me && upright && !wide && !sharer && !bare)
    // A call between two on a phone: the other person fills it, and you're in the corner
    return (
      <div ref={box} className="relative min-h-0 flex-1 bg-ink p-2.5">
        <Tile room={room} peer={people.find((p) => !p.me)!} large className="h-full" />
        <Tile room={room} peer={me} className="absolute right-5 bottom-5 aspect-[3/4] w-28 border-2 border-ink bg-stage-line" />
      </div>
    );
  const single = Boolean(sharer) || people.length > (wide && !bare ? 9 : 4);
  const others = single && !sharer ? people.filter((p) => p.id !== focus.id) : people;
  // Only the people on this page are drawn, so 100 students don't mean 100 videos
  const perPage = single ? (wide ? 5 : 3) : 9;
  const pages = Math.max(1, Math.ceil(others.length / perPage));
  const at = Math.min(page, pages - 1);
  // Everyone keeps their place in a grid, whoever is talking
  const placed = single ? others : [...others].sort((a, b) => Number(b.host) - Number(a.host) || a.since - b.since);
  const shown = placed.slice(at * perPage, (at + 1) * perPage);
  const cols = shown.length <= 1 ? 1 : bare && shown.length <= 3 ? (upright ? 1 : shown.length) : shown.length <= 4 ? 2 : wide ? (shown.length <= 9 ? 3 : 4) : 2;

  const turn = pages > 1 && !bare && (
    <div className="flex items-center justify-center gap-2 text-sm text-on-dark-muted">
      <Button variant="dark" size="icon" className="size-9" disabled={at === 0} onClick={() => setPage(at - 1)} aria-label="Previous people"><ChevronLeft /></Button>
      {at + 1} of {pages}
      <Button variant="dark" size="icon" className="size-9" disabled={at === pages - 1} onClick={() => setPage(at + 1)} aria-label="More people"><ChevronRight /></Button>
    </div>
  );

  if (!single)
    return (
      <div ref={box} className="flex min-h-0 flex-1 flex-col gap-2.5 bg-ink p-2.5">
        <div className="grid min-h-0 flex-1 auto-rows-fr gap-2.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {shown.map((p) => <Tile key={p.id} room={room} peer={p} large={shown.length === 1} />)}
        </div>
        {turn}
      </div>
    );

  return (
    <div ref={box} className={cn('flex min-h-0 flex-1 flex-col gap-2.5 bg-ink p-2.5', sharer && 'landscape:md:flex-row', (full || (bare && upright && sharer)) && 'p-0')}>
      <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden rounded-[14px] bg-black">
        {sharer?.me && waiting ? <div className="grid size-full place-items-center p-6 text-center font-semibold">Open the app you want to show</div> : sharer ? <Video room={room} track={sharer.screen!} fit="contain" videoRef={screenRef} /> : <Tile room={room} peer={focus} large className="absolute inset-0" />}
        {sharer && <span className="absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-lg bg-ink/80 px-2.5 py-1 text-[13px] text-on-dark"><MonitorUp className="size-4" />{sharer.me ? 'You’re sharing your screen' : `${sharer.name}’s screen`}</span>}
        {!bare && (
          <Button variant="dark" size="icon" className="absolute right-2.5 bottom-2.5" onClick={fullScreen} aria-label={full ? 'Leave full screen' : 'Full screen'} title={full ? 'Leave full screen' : 'Full screen'}><Maximize /></Button>
        )}
      </div>
      {!full && shown.length > 0 && !(bare && upright && sharer) && (
        <div className={cn('flex shrink-0 flex-col gap-2.5', sharer && 'landscape:md:w-52')}>
          <div className={cn('flex justify-center gap-2.5', sharer && 'landscape:md:flex-1 landscape:md:flex-col landscape:md:justify-start')}>
            {shown.map((p) => <Tile key={p.id} room={room} peer={p} className={cn('h-28 w-24 min-w-0 landscape:w-40', sharer && 'landscape:md:h-36 landscape:md:w-full')} />)}
          </div>
          {turn}
        </div>
      )}
    </div>
  );
}

/** The small floating window over other apps: one picture and no buttons. Your own shared screen isn't drawn, or it would show itself. */
export function Small({ room, peers, title, back, waiting }: { room: LiveRoom; peers: Peer[]; title: string; back: boolean; waiting: number }) {
  const me = peers.find((p) => p.me);
  const others = [...peers].filter((p) => !p.me).sort(byInterest);
  const sharer = others.find((p) => p.screen);
  const face = me?.screen ? undefined : others.find((p) => p.cam);
  return (
    <div className="on-dark fixed inset-0 grid place-items-center overflow-hidden bg-ink text-center text-on-dark">
      {sharer ? <Video key={sharer.screen} room={room} track={sharer.screen!} fit="contain" /> : face ? <Video key={face.cam} room={room} track={face.cam!} fit="face" /> : <p className="line-clamp-2 px-3 font-semibold break-words">{title}</p>}
      <span role="status" className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1.5 bg-ink/80 px-2 py-1 text-xs">
        {!back ? 'Reconnecting…' : waiting ? `${waiting} waiting to join` : <>{me?.mic ? <Mic className="size-3.5" /> : <MicOff className="size-3.5" />}{me?.screen ? 'Sharing' : me?.mic ? 'Mic on' : 'Mic off'}</>}
      </span>
    </div>
  );
}
