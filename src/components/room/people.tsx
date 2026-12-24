'use client';
import { Check, Copy, Hand, Mic, MicOff, MonitorUp, UserPlus, UserX, Video, VideoOff, X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Avatar } from '@/components/ui/bits';
import { Switch } from '@/components/ui/form';
import type { Media } from '@/lib/types';
import type { Peer } from '@/video';

export type Waiting = { id: string; name: string; kind: string };
export type HostTools = {
  waiting: Waiting[]; media: Media; chatOpen: boolean; guests: boolean; recording: 'off' | 'starting' | 'on' | 'failed';
  decide: (id: string | null, d: 'admitted' | 'rejected') => void; remove: (p: Peer) => void; mute: (p: Peer) => void; muteAll: () => void; lower: (p: Peer) => void;
  allowAll: (m: Partial<Media>) => void; allowOne: (p: Peer, m: Partial<Media>) => void; setChat: (open: boolean) => void; setGuests: (on: boolean) => void;
  record: (on: boolean) => void; invite: () => Promise<string>;
};

function Invite({ make }: { make: () => Promise<string> }) {
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);
  const go = async () => {
    const l = await make().catch(() => '');
    if (!l) return;
    setLink(l);
    await navigator.clipboard?.writeText(l).then(() => setCopied(true), () => {});
  };
  if (!link) return <Button variant="panel" className="w-full" onClick={go}><UserPlus />Make a guest link</Button>;
  return (
    <div className="rounded-control bg-ink p-3">
      <p className="mb-2 text-sm text-on-dark-muted">{copied ? 'Copied. It works for one person, and you let them in here.' : 'It works for one person. You let them in here.'}</p>
      <div className="flex gap-2">
        <input readOnly value={link} aria-label="Guest link" onFocus={(e) => e.target.select()} className="h-11 min-w-0 flex-1 rounded-control border border-stage-line bg-stage px-3 text-sm" />
        <Button variant="panel" size="icon" aria-label="Copy" onClick={() => navigator.clipboard?.writeText(link).then(() => setCopied(true))}>{copied ? <Check /> : <Copy />}</Button>
      </div>
      <button type="button" className="mt-2 text-sm font-semibold text-on-dark underline" onClick={() => { setLink(''); setCopied(false); }}>Make another</button>
    </div>
  );
}

function Row({ p, tools }: { p: Peer; tools: HostTools | null }) {
  const [open, setOpen] = useState(false);
  const manage = tools && !p.me && !p.host;
  return (
    <li className="py-2">
      <div className="flex items-center gap-2.5">
        <Avatar name={p.name} className="size-9 bg-stage-line text-on-dark" />
        <span className="min-w-0 flex-1"><span className="block truncate">{p.name}{p.me && ' (you)'}</span>{p.host && <span className="block text-[13px] text-on-dark-muted">Instructor</span>}</span>
        {p.hand && (tools ? <Button variant="light" size="icon" className="size-9" onClick={() => tools.lower(p)} aria-label={`Lower ${p.name}’s hand`} title="Lower hand"><Hand /></Button> : <Hand className="size-5 text-white" aria-label="Hand raised" />)}
        {manage && p.mic ? <Button variant="panel" size="icon" className="size-9" onClick={() => tools.mute(p)} aria-label={`Mute ${p.name}`} title="Mute"><Mic /></Button> : p.mic ? <Mic className="size-5" aria-label="Microphone on" /> : <MicOff className="size-5 text-on-dark-muted" aria-label="Muted" />}
        {p.cam ? <Video className="size-5" aria-label="Camera on" /> : <VideoOff className="size-5 text-on-dark-muted" aria-label="Camera off" />}
      </div>
      {manage && (
        <>
          <button type="button" className="ml-11.5 text-sm text-on-dark underline" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Manage'}</button>
          {open && (
            <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
              {([['mic', 'mic', Mic], ['cam', 'camera', Video], ['screen', 'screen', MonitorUp]] as const).map(([k, word, Icon]) => (
                <div key={k} className="col-span-2 flex items-center gap-2"><Icon className="size-4 text-on-dark-muted" aria-hidden /><span className="flex-1 capitalize">{word}</span>
                  <Button variant="panel" size="sm" onClick={() => tools.allowOne(p, { [k]: true })} aria-label={`Allow ${p.name}’s ${word}`}>Allow</Button>
                  <Button variant="panel" size="sm" onClick={() => tools.allowOne(p, { [k]: false })} aria-label={`Block ${p.name}’s ${word}`}>Block</Button>
                </div>
              ))}
              <Button variant="danger" size="sm" className="col-span-2" onClick={() => tools.remove(p)}><UserX />Remove from class</Button>
            </div>
          )}
        </>
      )}
    </li>
  );
}

export function People({ peers, tools }: { peers: Peer[]; tools: HostTools | null }) {
  const [q, setQ] = useState('');
  const [max, setMax] = useState(40);
  const list = [...peers].filter((p) => p.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => Number(b.host) - Number(a.host) || Number(b.hand) - Number(a.hand) || a.name.localeCompare(b.name));
  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
      {tools && tools.waiting.length > 0 && (
        <section className="rounded-control bg-stage-line p-3.5" aria-label="Waiting to join">
          <div className="mb-2 flex items-center justify-between gap-2"><h3>Waiting to join ({tools.waiting.length})</h3>{tools.waiting.length > 1 && <Button variant="light" size="sm" onClick={() => tools.decide(null, 'admitted')}>Let everyone in</Button>}</div>
          <ul className="space-y-2">
            {tools.waiting.map((w) => (
              <li key={w.id} className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate">{w.name}{w.kind === 'guest' && ' (guest)'}</span>
                <Button variant="light" size="sm" onClick={() => tools.decide(w.id, 'admitted')} aria-label={`Let ${w.name} in`}>Let in</Button>
                <Button variant="dark" size="icon" className="size-9" onClick={() => tools.decide(w.id, 'rejected')} aria-label={`Turn ${w.name} away`}><X /></Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <div className="mb-1 flex items-center justify-between"><h3>In class ({peers.length})</h3>{tools && <Button variant="panel" size="sm" onClick={tools.muteAll}><MicOff />Mute everyone</Button>}</div>
        {peers.length > 12 && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find someone" aria-label="Find someone" className="my-2 h-11 w-full rounded-control border border-stage-line bg-ink px-3 placeholder:text-on-dark-muted" />}
        <ul className="divide-y divide-stage-line">{list.slice(0, max).map((p) => <Row key={p.id} p={p} tools={tools} />)}</ul>
        {list.length > max && <Button variant="panel" className="mt-3 w-full" onClick={() => setMax(max + 40)}>Show more</Button>}
      </section>
      {tools && (
        <>
          <section>
            <h3 className="mb-1">Students can</h3>
            <Switch dark label="Use their microphone" checked={tools.media.mic} onChange={(on) => tools.allowAll({ mic: on })} />
            <Switch dark label="Use their camera" checked={tools.media.cam} onChange={(on) => tools.allowAll({ cam: on })} />
            <Switch dark label="Share their screen" checked={tools.media.screen} onChange={(on) => tools.allowAll({ screen: on })} />
            <Switch dark label="Send messages" checked={tools.chatOpen} onChange={tools.setChat} />
          </section>
          <section>
            <h3 className="mb-1">Recording</h3>
            <p className="mb-2.5 text-sm text-on-dark-muted">{{ off: 'Not recording.', starting: 'Starting. Allow up to a minute.', on: 'Recording. Admins can download it after class.', failed: 'The recording failed. The class carries on.' }[tools.recording]}</p>
            <Button variant="panel" className="w-full" disabled={tools.recording === 'starting'} onClick={() => tools.record(tools.recording !== 'on')}>{tools.recording === 'on' ? 'Stop recording' : tools.recording === 'failed' ? 'Try recording again' : 'Start recording'}</Button>
          </section>
          <section>
            <h3 className="mb-1">Guests</h3>
            <Switch dark label="Allow guests" hint="People without an account, by link" checked={tools.guests} onChange={tools.setGuests} />
            {tools.guests && <Invite make={tools.invite} />}
          </section>
        </>
      )}
    </div>
  );
}
