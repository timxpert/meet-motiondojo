'use client';
import { Circle, Hand, MessageSquare, Mic, MicOff, MonitorUp, MonitorX, Pencil, PhoneOff, RectangleHorizontal, RectangleVertical, SwitchCamera, UserPlus, Users, Video, VideoOff, Volume2, WifiOff, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { chime, doorbell } from '@/lib/bell';
import { cn } from '@/lib/cn';
import { cutWatch } from '@/lib/cuts';
import { duration } from '@/lib/format';
import { askForPhoneScreen, askToStayOn, inOldPhoneApp, inPhoneApp, isSmall, keepInClass, onAppStopped, onBehind, phoneInfo, phoneScreenOn, stopPhoneScreen, watchPhoneScreen } from '@/lib/phone-app';
import { api, RequestError } from '@/lib/request';
import type { ChatRow, Entry, Faces, Media } from '@/lib/types';
import { createRoom, type LiveRoom, type Peer, type RoomState } from '@/video';
import { InviteDialog } from '@/components/invite';
import { TopicDialog } from '@/components/topic';
import { Chat } from './chat';
import { useFaces } from './faces';
import { Lobby, type Wants } from './lobby';
import { People, type HostTools, type Waiting } from './people';
import { Small, Stage } from './stage';
import { Timer } from './timer';

const nothing: RoomState = { status: 'idle', peers: [], can: { mic: false, cam: false, screen: false }, recording: false, soundBlocked: false };
const canShare = () => inPhoneApp() || typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function';

function Control({ on = true, label, icon, onClick, tone, disabled, badge, text }: { on?: boolean; label: string; icon: ReactNode; onClick: () => void; tone?: 'off' | 'active' | 'danger'; disabled?: boolean; badge?: number; text?: string }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={tone === 'danger' ? undefined : on} disabled={disabled} onClick={onClick}
      className={cn('relative inline-flex h-12 min-w-11 items-center justify-center gap-2 rounded-control px-2.5 sm:min-w-12 sm:px-3 font-semibold transition-colors disabled:opacity-40 [&_svg]:size-5.5', tone === 'danger' ? 'bg-danger text-white hover:bg-[#a31616]' : tone === 'active' ? 'bg-white text-ink' : tone === 'off' ? 'bg-stage text-on-dark-muted hover:bg-stage-line' : 'bg-stage text-on-dark hover:bg-stage-line')}>
      {icon}{text && <span className="hidden sm:inline">{text}</span>}
      {!!badge && <span className="absolute -top-1.5 -right-1.5 min-w-5 rounded-full bg-white px-1.5 text-center text-xs leading-5 text-ink">{badge > 99 ? '99+' : badge}</span>}
    </button>
  );
}

export function Classroom({ slug, initial, guestsAllowed, startNow }: { slug: string; initial: Entry; guestsAllowed: boolean; startNow: boolean }) {
  const [room, setRoom] = useState<LiveRoom | null>(null);
  useEffect(() => setRoom(createRoom()), []);
  const live = useSyncExternalStore(useCallback((f) => room?.subscribe(f) ?? (() => {}), [room]), () => room?.get() ?? nothing, () => nothing);

  const [entry, setEntry] = useState(initial);
  const [ready, setReady] = useState<Wants | null>(null);
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(false);
  const [notice, setNotice] = useState('');
  const [banner, setBanner] = useState('');
  const [panel, setPanel] = useState<'chat' | 'people' | null>(null);
  const [link, setLink] = useState('');
  const [rows, setRows] = useState<ChatRow[]>([]);
  const [unread, setUnread] = useState(0);
  const [chatOpen, setChatOpen] = useState(initial.chatOpen);
  const [media, setMedia] = useState<Media>(initial.classMedia);
  const [guests, setGuests] = useState(guestsAllowed);
  const [stopping, setStopping] = useState(false);
  const [began, setBegan] = useState(false);
  const [cut, setCut] = useState(false);
  const small = useSyncExternalStore(watchPhoneScreen, isSmall, () => false);
  const [desk, setDesk] = useState<{ waiting: Waiting[]; recording: { status: string } | null }>({ waiting: [], recording: null });
  const [since, setSince] = useState<number | null>(null);
  const spent = useRef(initial.spentS); // seconds, brought up to date when they leave
  const [asking, setAsking] = useState(false);
  const [noShare, setNoShare] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [shaping, setShaping] = useState(false);
  const screenRef = useRef<HTMLVideoElement>(null);
  const joining = useRef(false);
  const early = useRef<{ at: number; entry: Promise<Entry> } | null>(null);
  const stopClock = useCallback(() => setSince((at) => {
    if (at) spent.current = Math.round((Date.now() - at) / 1000);
    return null;
  }), []);
  const panelNow = useRef(panel);
  panelNow.current = panel;

  const host = entry.kind === 'host';
  const id = entry.class.id;
  const here = live.status === 'in' || live.status === 'reconnecting';
  const { peers, faces } = useFaces(live.peers, () => api<Faces>(`classes/${id}/faces`));
  const me = peers.find((p) => p.me);

  const say = useCallback((e: unknown) => setNotice(e instanceof RequestError ? e.message : 'That didn’t work. Try again.'), []);
  const run = useCallback((job: Promise<unknown>) => void job.catch(say), [say]);
  const tell = useCallback(<T,>(body: object) => api<T>(`classes/${id}`, 'POST', body), [id]);
  const loadChat = useCallback(() => api<ChatRow[]>(`classes/${id}/chat`).then(setRows, () => {}), [id]);

  const retitle = useCallback((title: string) => setEntry((e) => ({ ...e, class: { ...e.class, title } })), []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    if (!room) return;
    let again: ReturnType<typeof setTimeout> | undefined;
    room.onProblem(setNotice);
    room.onTrouble((what) => {
      setNotice(what === 'connection' ? 'Your connection is weak' : 'Your microphone stopped, so we restarted it');
      void api('app-problem', 'POST', { kind: 'sound', why: what }).catch(() => {});
    });
    room.onMessage((m) => {
      if (m.type === 'chat-open' && m.trusted) setChatOpen((m.data as { open: boolean }).open);
      if (m.type === 'title' && m.trusted) retitle((m.data as { title: string }).title);
      if (m.type !== 'chat') return;
      // Only the server's messages are shown as they are. Anything else is just a hint to look at the saved chat.
      if (!m.trusted) {
        clearTimeout(again);
        again = setTimeout(loadChat, 2000);
        return;
      }
      const row = m.data as ChatRow;
      setRows((r) => (r.some((x) => x.id === row.id) ? r : [...r, row].slice(-300)));
      if (panelNow.current !== 'chat') setUnread((n) => n + 1);
      if (row.kind === 'announcement') setBanner(row.body);
    });
    return () => clearTimeout(again);
  }, [room, loadChat, retitle]);

  // Ask for the pass while they're still looking at the join screen, so the button only has to connect
  useEffect(() => {
    if (initial.state !== 'in') return;
    const entry = api<Entry>(`classes/${slug}/enter`, 'POST', {});
    entry.catch(() => (early.current = null));
    early.current = { at: Date.now(), entry };
  }, [initial.state, slug]);

  const join = useCallback(async (wants: Wants, again = false) => {
    if (!room || joining.current) return;
    joining.current = true;
    setBusy(true);
    try {
      const asked = early.current;
      early.current = null; // a pass is for one join
      const e = await (asked && Date.now() - asked.at < 120_000 ? asked.entry : api<Entry>(`classes/${slug}/enter`, 'POST', {}));
      setEntry(e);
      if (!e.token) return;
      await room.join({ token: e.token, name: e.name, mic: wants.mic && e.media.mic, cam: wants.cam && e.media.cam });
      // Not when reconnecting by itself: a laptop waking up mustn't throw out the phone in their hand
      const me = room.get().peers.find((p) => p.me);
      if (again && phoneScreenOn()) await room.setScreen(true).catch(stopPhoneScreen); // the phone never stopped showing it
      if (me && !again) void api(`classes/${slug}/enter`, 'POST', { here: me.id }).catch(() => {});
      setChatOpen(e.chatOpen);
      setMedia(e.classMedia);
      void loadChat();
      // Coming back carries on from the time already spent, whichever of the two knows more
      spent.current = Math.max(spent.current, e.spentS);
      setSince((at) => at ?? Date.now() - spent.current * 1000);
    } catch (e) {
      setNotice(e instanceof RequestError ? e.message : 'Couldn’t connect. Trying again…');
    } finally {
      joining.current = false;
      setBusy(false);
    }
  }, [room, slug, loadChat, tell]);

  const start = useCallback(async (w: Wants) => {
    setBusy(true);
    try {
      await tell({ type: 'start' });
      setReady(w);
      await join(w);
    } catch (e) {
      say(e);
    } finally {
      setBusy(false);
    }
  }, [tell, join, say]);

  const shareScreen = async () => {
    if (!canShare()) return setNoShare(true);
    if (me?.screen || !inPhoneApp()) return room!.setScreen(!me?.screen);
    if (!(await askForPhoneScreen())) return;
    await room!.setScreen(true).catch((e) => {
      stopPhoneScreen();
      throw e;
    });
  };
  // The phone app keeps sending its screen until it's told that nobody is getting it
  const showing = useRef(false);
  const over = left || ['ended', 'removed', 'elsewhere'].includes(live.status);
  useEffect(() => {
    if (over || (here && !joining.current && showing.current && !me?.screen)) stopPhoneScreen();
    if (here && !joining.current) showing.current = Boolean(me?.screen);
  }, [over, here, me?.screen]);

  const leave = useCallback(async () => {
    stopClock();
    setLeft(true);
    setAsking(false);
    await room?.leave().catch(() => {});
  }, [room, stopClock]);
  // In the phone app, the class goes on while they use other apps
  // True until they leave or it ends, through every lost connection. If the app hears "no" for a moment, it lets go of the
  // microphone, and Android won't give it back until Meet is opened again.
  const inClass = began && !over && !['over', 'removed', 'rejected'].includes(entry.state);
  useEffect(() => {
    if (live.status === 'in') setBegan(true);
    if (over) setBegan(false);
  }, [live.status, over]);
  // Coming back by itself puts the microphone and camera as they were
  const had = useRef<Wants>({ mic: false, cam: false });
  if (live.status === 'in' && me && !joining.current) had.current = { mic: me.mic, cam: Boolean(me.cam) };
  const status = useRef(live.status);
  status.current = live.status;
  useEffect(() => {
    if (!inClass) return;
    keepInClass(true, () => void leave());
    return () => keepInClass(false);
  }, [inClass, leave]);
  useEffect(() => {
    if (!inClass) return;
    const watch = cutWatch((c) => {
      const why = c.frozen ? `the phone froze Meet for ${c.frozen} s` : 'the connection went';
      void api('app-problem', 'POST', { kind: 'cut', why: `${c.seconds} s, ${why}${c.behind ? ', behind another app' : ''} (${phoneInfo()})` }).catch(() => {});
      if (c.behind && inPhoneApp()) setCut(true);
    });
    onBehind(watch.behind);
    const t = setInterval(() => watch.tick(status.current === 'in', Date.now()), 1000);
    return () => clearInterval(t);
  }, [inClass]);
  useEffect(() => onAppStopped((why) => void api('app-problem', 'POST', { kind: 'app', why }).catch(() => {})), []);

  const share = useCallback(async () => {
    const { link: l } = await api<{ link: string }>(`classes/${id}/share`, 'POST', {});
    setLink(l);
  }, [id]);

  // "New class" on the dashboard: straight in, with the link ready to send
  const started = useRef(false);
  useEffect(() => {
    if (!room || !startNow || started.current) return;
    started.current = true;
    history.replaceState(null, '', location.pathname); // reloading shouldn't do it again
    if (initial.kind === 'host' && !initial.started) void start({ mic: false, cam: false }).then(share).catch(say);
  }, [room, startNow, initial, start, share, say]);

  // Waiting: ask again every few seconds, spread out so 100 people don't all ask at once
  useEffect(() => {
    if (here || live.status === 'lost' || left || live.status === 'elsewhere' || ['over', 'removed', 'rejected'].includes(entry.state) || (entry.state === 'in' && !ready)) return;
    const t = setTimeout(async () => {
      if (ready && live.status !== 'connecting') return join(ready);
      try {
        setEntry(await api<Entry>(`classes/${slug}/enter`, 'POST', {}));
      } catch {
        setEntry((e) => ({ ...e })); // offline: keep asking
      }
    }, entry.started ? 2000 + Math.random() * 1500 : 4000 + Math.random() * 2500);
    return () => clearTimeout(t);
  }, [entry, ready, here, left, live.status, slug, join]);

  // The room ended, or the connection was lost for good
  const tries = useRef(0);
  const [attempt, setAttempt] = useState(0); // goes up when a try fails, so the next one is planned
  useEffect(() => {
    if (live.status === 'in') tries.current = 0;
    if (['ended', 'removed', 'elsewhere'].includes(live.status)) stopClock();
    if (live.status === 'ended') setEntry((e) => ({ ...e, state: 'over', class: { ...e.class, status: 'ended' } }));
    if (live.status === 'removed') setEntry((e) => ({ ...e, state: 'removed' }));
    if (live.status === 'lost' && !left) {
      const t = setTimeout(() => join(had.current, true).finally(() => setAttempt((n) => n + 1)), Math.min(1000 * 2 ** tries.current++, 15_000));
      return () => clearTimeout(t);
    }
  }, [live.status, left, join, attempt, stopClock]);

  const bell = useRef(doorbell(chime));
  const look = useCallback(() => api<typeof desk>(`classes/${id}/desk`).then((d) => {
    setDesk(d);
    bell.current(d.waiting.map((w) => w.id));
  }, () => {}), [id]);
  useEffect(() => {
    if (!host || !here) return;
    void look();
    const t = setInterval(look, 3000);
    return () => clearInterval(t);
  }, [host, here, look]);

  const running = live.recording || desk.recording?.status === 'recording';
  // The recorder takes up to 10 seconds to finish. If no news comes, the button works again.
  useEffect(() => {
    if (!stopping) return;
    if (!running) return setStopping(false);
    const t = setTimeout(() => setStopping(false), 30_000);
    return () => clearTimeout(t);
  }, [stopping, running]);
  // While a screen is shared, the instructor's browser saves a still of it for the recording's thumbnail
  const sharing = live.peers.some((p) => p.screen);
  useEffect(() => {
    if (!host || !sharing) return;
    const shoot = () => {
      const v = screenRef.current;
      if (!v?.videoWidth) return;
      const c = document.createElement('canvas');
      c.width = 640;
      c.height = Math.round((640 * v.videoHeight) / v.videoWidth);
      c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height);
      c.toBlob((b) => b && void api(`classes/${id}/frame`, 'POST', b).catch(() => {}), 'image/jpeg', 0.75);
    };
    const first = setTimeout(shoot, 15_000);
    const t = setInterval(shoot, 180_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [host, sharing, id]);

  const open = (p: 'chat' | 'people') => {
    setPanel(panel === p ? null : p);
    if (p === 'chat') setUnread(0);
  };

  if (left || live.status === 'elsewhere')
    return (
      <Frame notice={notice}>
        <div className="text-center"><h1>{left ? 'You left' : 'You joined on another device'}</h1><p className="mt-1 mb-6 text-on-dark-muted">{duration(spent.current)} in class</p>
          <div className="flex flex-wrap justify-center gap-2.5"><Button variant="light" onClick={() => { setLeft(false); setReady({ mic: false, cam: false }); void join({ mic: false, cam: false }); }}>Rejoin</Button>
            {entry.kind !== 'guest' && <Button variant="dark" onClick={() => (location.href = `/classes/${slug}`)}>Class page</Button>}</div></div>
      </Frame>
    );

  if (!here && !inClass)
    return (
      <Frame notice={notice}>
        <Lobby entry={entry} ready={Boolean(ready)} busy={busy || live.status === 'connecting'} spent={spent.current}
          onReady={(w) => { setReady(w); void join(w); }}
          onStart={start} />
      </Frame>
    );

  if (small) return <Small room={room!} peers={peers} title={entry.class.title} back={live.status === 'in'} waiting={host ? desk.waiting.length : 0} />;

  const allow = async (m: Partial<Media>, p?: Peer) => {
    const r = await tell<{ media: Media; moves?: { from: string[]; to: string }[] }>({ type: 'allow', media: m, ...(p && { participant: p.person, peers: [p.id] }) });
    if (p) return;
    setMedia(r.media);
    await room!.regroup(r.moves ?? []);
  };
  const recording = running ? (stopping ? 'stopping' : 'on') : desk.recording?.status === 'requested' ? 'starting' : 'off';
  const stopRecording = () => {
    setStopping(true);
    run(tell({ type: 'stop-recording' }).then(look, (e) => { setStopping(false); throw e; }));
  };
  const tools: HostTools | null = host ? {
    waiting: desk.waiting, media, chatOpen, guests,
    decide: (pid, decision) => { setDesk((d) => ({ ...d, waiting: pid ? d.waiting.filter((w) => w.id !== pid) : [] })); run(tell({ type: 'decide', participant: pid, decision })); },
    remove: (p) => run(tell({ type: 'decide', participant: p.person, peers: [p.id], decision: 'removed' })),
    mute: (p) => run(room!.mute(p.id)),
    muteAll: () => run(room!.muteEveryone()),
    lower: (p) => run(room!.lowerHand(p.id)),
    allowAll: (m) => run(allow(m)),
    allowOne: (p, m) => run(allow(m, p)),
    setChat: (on) => { setChatOpen(on); run(tell({ type: 'chat', open: on })); },
    setGuests: (on) => { setGuests(on); run(tell({ type: 'guests', allowed: on })); },
  } : null;
  const hands = peers.filter((p) => p.hand && !p.me).length;

  return (
    <div className="on-dark fixed inset-0 flex flex-col bg-ink text-on-dark">
      <header className="flex h-14 shrink-0 items-center gap-3 px-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon-192.png" alt="" className="hidden size-8 rounded-lg sm:block" />
        <div className="min-w-0 flex-1 leading-tight"><h1 className="text-base sm:text-lg">{host ? <button type="button" onClick={() => setRenaming(true)} title="Change topic" className="flex max-w-full items-center gap-1.5 py-0.5"><span className="truncate">{entry.class.title}</span><Pencil className="size-3.5 shrink-0" aria-label="Change topic" /></button> : <span className="block truncate">{entry.class.title}</span>}</h1>{since !== null && <Timer since={since} />}</div>
        {entry.canRecord ? (
          <Button variant="dark" size="sm" disabled={recording === 'starting' || recording === 'stopping'} onClick={() => (recording === 'on' ? stopRecording() : setShaping(true))} aria-label={recording === 'on' ? 'Stop recording' : recording === 'stopping' ? 'Stopping the recording' : 'Start recording'}>
            <Circle className={cn('size-3', recording === 'on' ? 'fill-[#ff3b30] text-[#ff3b30]' : 'fill-current')} />{recording === 'on' ? 'Stop' : recording === 'starting' ? 'Starting…' : recording === 'stopping' ? 'Stopping…' : 'Record'}
          </Button>
        ) : running && <span role="status" className="flex items-center gap-1.5 text-sm font-semibold"><Circle className="size-3 fill-[#ff3b30] text-[#ff3b30]" aria-hidden />Recording</span>}
        {host && <Button variant="light" size="sm" onClick={() => run(share())}><UserPlus />Invite</Button>}
      </header>
      {live.status !== 'in' && <p role="status" className="flex items-center justify-center gap-2 bg-white px-4 py-2 font-semibold text-ink"><WifiOff className="size-4.5" />Reconnecting…</p>}
      {live.soundBlocked && <button type="button" onClick={() => run(room!.playSound())} className="flex items-center justify-center gap-2 bg-white px-4 py-2.5 font-semibold text-ink"><Volume2 className="size-4.5" />Tap to hear</button>}
      {banner && <div role="status" className="flex items-start gap-3 bg-white px-4 py-2.5 text-ink"><p className="flex-1 break-words">{banner}</p><button type="button" onClick={() => setBanner('')} aria-label="Dismiss"><X className="size-5" /></button></div>}

      <div className="relative flex min-h-0 flex-1">
        <main className="flex min-w-0 flex-1 flex-col"><Stage room={room!} peers={peers} screenRef={screenRef} /></main>
        {panel && (
          <aside className="absolute inset-0 z-10 flex flex-col bg-stage md:static md:m-2.5 md:ml-0 md:w-88 md:rounded-[14px]" aria-label={panel === 'chat' ? 'Chat' : 'People'}>
            <div className="flex items-center justify-between border-b border-stage-line py-2 pr-2 pl-4"><h2>{panel === 'chat' ? 'Chat' : 'People'}</h2><Button variant="panel" size="icon" onClick={() => setPanel(null)} aria-label="Close panel"><X /></Button></div>
            {panel === 'chat' ? <Chat rows={rows} faces={faces} me={entry.participant} host={host} open={chatOpen} onSay={(body, kind) => api(`classes/${id}/chat`, 'POST', { body, kind }).then(() => {}, (e) => { say(e); throw e; })} /> : <People peers={peers} tools={tools} />}
          </aside>
        )}
      </div>

      {tools && tools.waiting.length > 0 && panel !== 'people' && (
        <div role="status" className="absolute inset-x-3 bottom-24 z-10 mx-auto flex max-w-md items-center gap-2 rounded-control bg-paper p-3 pl-4 text-ink sm:right-5 sm:left-auto sm:mx-0">
          <p className="min-w-0 flex-1 truncate font-medium">{tools.waiting.length === 1 ? `${tools.waiting[0].name} wants to join` : `${tools.waiting.length} people want to join`}</p>
          {tools.waiting.length === 1 ? <Button variant="ghost" size="sm" onClick={() => tools.decide(tools.waiting[0].id, 'rejected')}>No</Button> : <Button variant="ghost" size="sm" onClick={() => open('people')}>See who</Button>}
          <Button size="sm" onClick={() => tools.decide(tools.waiting.length === 1 ? tools.waiting[0].id : null, 'admitted')}>{tools.waiting.length === 1 ? 'Let in' : 'Let all in'}</Button>
        </div>
      )}

      {notice && <p role="alert" className="absolute inset-x-4 bottom-24 z-20 mx-auto max-w-md rounded-control bg-paper px-4 py-3 text-center font-medium text-ink">{notice}</p>}

      <nav aria-label="Class controls" className="flex shrink-0 flex-wrap items-center justify-center gap-1 px-2 pt-2 min-[400px]:gap-2 sm:px-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        <Control on={me?.mic} tone={me?.mic ? 'active' : 'off'} disabled={!live.can.mic} label={!live.can.mic ? 'The instructor has turned microphones off' : me?.mic ? 'Mute' : 'Unmute'} icon={me?.mic ? <Mic /> : <MicOff />} onClick={() => run(room!.setMic(!me?.mic))} />
        <Control on={!!me?.cam} tone={me?.cam ? 'active' : 'off'} disabled={!live.can.cam} label={!live.can.cam ? 'The instructor has turned cameras off' : me?.cam ? 'Turn camera off' : 'Turn camera on'} icon={me?.cam ? <Video /> : <VideoOff />} onClick={() => run(room!.setCam(!me?.cam))} />
        {me?.cam && (inPhoneApp() || !canShare()) && <Control label="Switch camera" icon={<SwitchCamera />} onClick={() => run(room!.flipCamera())} />}
        {live.can.screen && (host || canShare()) && <Control on={!!me?.screen} tone={me?.screen ? 'active' : undefined} label={me?.screen ? 'Stop sharing' : 'Share screen'} text={me?.screen ? 'Stop sharing' : 'Share screen'} icon={me?.screen ? <MonitorX /> : <MonitorUp />}
          onClick={() => run(shareScreen())} />}
        {!host && <Control on={!!me?.hand} tone={me?.hand ? 'active' : undefined} label={me?.hand ? 'Lower hand' : 'Raise hand'} icon={<Hand />} onClick={() => run(room!.raiseHand(!me?.hand))} />}
        <Control on={panel === 'chat'} label="Chat" badge={unread} icon={<MessageSquare />} onClick={() => open('chat')} />
        <Control on={panel === 'people'} label={desk.waiting.length ? `People, ${desk.waiting.length} waiting` : 'People'} badge={host ? desk.waiting.length + hands : undefined} icon={<Users />} onClick={() => open('people')} />
        <Control tone="danger" label="Leave" text="Leave" icon={<PhoneOff />} onClick={() => (host ? setAsking(true) : void leave())} />
      </nav>

      <Dialog open={asking} onClose={() => setAsking(false)} title="End class?">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={leave}>Just leave</Button>
          <Button variant="danger" onClick={() => { setAsking(false); run(tell({ type: 'end' }).then(() => setEntry((e) => ({ ...e, state: 'over', class: { ...e.class, status: 'ended' } }))).then(() => room!.leave())); }}>End for everyone</Button>
        </div>
      </Dialog>
      <Dialog open={shaping} onClose={() => setShaping(false)} title="Record">
        <div className="grid grid-cols-2 gap-2.5">
          {([['portrait', 'Portrait', RectangleVertical], ['landscape', 'Landscape', RectangleHorizontal]] as const).map(([shape, name, Icon]) => (
            <Button key={shape} variant="outline" className="h-28 flex-col [&_svg]:size-8" onClick={() => { setShaping(false); run(tell({ type: 'record', shape }).then(look)); }}><Icon />{name}</Button>
          ))}
        </div>
      </Dialog>
      <Dialog open={noShare} onClose={() => setNoShare(false)} title="Share your screen">
        <p>{inOldPhoneApp() ? 'Install the newest Meet app to share your screen.' : 'Phone browsers can’t share the screen. Use the Meet app for Android, or a computer.'}</p>
      </Dialog>
      <Dialog open={cut} onClose={() => setCut(false)} title="Your phone stopped Meet">
        <p className="mb-5">You dropped out of class while using another app. Allow Meet to run in the background so it doesn’t happen again.</p>
        <Button className="w-full" onClick={() => { setCut(false); askToStayOn(); }}>Open settings</Button>
      </Dialog>
      <TopicDialog open={renaming} onClose={() => setRenaming(false)} topic={entry.class.title} action="Save"
        onSave={async (title) => { await tell({ type: 'rename', title }); retitle(title); setRenaming(false); }} />
      <InviteDialog link={link} title={entry.class.title} onClose={() => setLink('')} />
    </div>
  );
}

const Frame = ({ children, notice }: { children: ReactNode; notice: string }) => (
  <main className="on-dark grid min-h-dvh place-items-center bg-ink px-5 py-10 text-on-dark">
    <div className="w-full">{notice && <p role="alert" className="mx-auto mb-6 max-w-md rounded-control bg-paper px-4 py-3 text-center font-medium text-ink">{notice}</p>}{children}</div>
  </main>
);
