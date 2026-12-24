'use client';
import { Check, Copy, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/request';
import type { ClassFull } from '@/lib/types';
import { Panel } from './ui/bits';
import { Button } from './ui/button';
import { Confirm } from './ui/dialog';
import { Field, Input, Problem } from './ui/form';
import { When } from './when';

/** Makes a class that starts now and goes straight to its room */
export function StartInstant() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true);
    setError('');
    try {
      const c = await api<{ slug: string }>('classes', 'POST', {
        instant: true, title: 'Instant class', description: '', startsAt: new Date().toISOString(), durationMin: 60, audience: 'all',
        waitingRoom: false, guestsAllowed: true, recordingEnabled: true,
      });
      location.href = `/room/${c.slug}`;
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return <><Button onClick={go} disabled={busy}>{busy ? 'Opening…' : 'Start an instant class'}</Button><Problem>{error}</Problem></>;
}

export function ClassManage({ c, admin }: { c: ClassFull; admin: boolean }) {
  const router = useRouter();
  const [ask, setAsk] = useState<'cancel' | 'delete' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true);
    try {
      if (ask === 'delete') {
        await api(`classes/${c.id}`, 'DELETE', {});
        router.push('/classes');
      } else await api(`classes/${c.id}`, 'POST', { type: 'cancel' });
      setAsk(null);
      router.refresh();
    } catch (e) {
      setAsk(null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {c.status === 'scheduled' && <Button variant="outline" onClick={() => setAsk('cancel')}>Cancel class</Button>}
      {admin && c.status !== 'live' && <Button variant="outline" size="icon" onClick={() => setAsk('delete')} aria-label="Delete class" title="Delete class"><Trash2 /></Button>}
      <Problem className="w-full">{error}</Problem>
      <Confirm open={ask !== null} onClose={() => setAsk(null)} busy={busy} onConfirm={go}
        title={ask === 'delete' ? 'Delete this class?' : 'Cancel this class?'} action={ask === 'delete' ? 'Delete class' : 'Cancel class'}
        body={ask === 'delete' ? 'Its recordings, chat and attendance are deleted too. This can’t be undone.' : 'Students are told and guest links stop working. A cancelled class can’t be reopened.'} />
    </>
  );
}

type Invite = { id: string; label: string; email: string; uses: number; maxUses: number; expiresAt: string; active: boolean };
export function GuestLinks({ id }: { id: string }) {
  const [list, setList] = useState<Invite[]>([]);
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => api<Invite[]>(`classes/${id}/invites`).then(setList, (e) => setError((e as Error).message)), [id]);
  useEffect(() => void load(), [load]);
  const make = async (form: FormData) => {
    setError('');
    try {
      const r = await api<{ link: string }>(`classes/${id}/invites`, 'POST', { label: form.get('label'), email: form.get('email') || null, hours: 6, maxUses: Number(form.get('uses')) });
      setLink(r.link);
      setCopied(false);
      void load();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const copy = () => navigator.clipboard?.writeText(link).then(() => setCopied(true));
  return (
    <Panel>
      <h2 className="mb-1">Guests</h2>
      <p className="mb-5 text-muted">For people without a Motion Dojo account. A link opens this class only and stops working 6 hours after the start time. You let each guest in.</p>
      <form className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_110px_auto]" onSubmit={(e) => { e.preventDefault(); void make(new FormData(e.currentTarget)); }}>
        <Field label="Name or note"><Input name="label" maxLength={80} placeholder="Tola, guest speaker" /></Field>
        <Field label="Email (optional)"><Input name="email" type="email" placeholder="Sends them the link" /></Field>
        <Field label="People"><Input name="uses" type="number" min={1} max={50} defaultValue={1} /></Field>
        <Button type="submit">Make link</Button>
      </form>
      <Problem className="mt-3">{error}</Problem>
      {link && (
        <div className="mt-4 rounded-control bg-tint p-3.5">
          <p className="mb-2 text-sm font-semibold">Copy it now. It’s shown once.</p>
          <div className="flex gap-2"><Input readOnly value={link} aria-label="Guest link" onFocus={(e) => e.target.select()} /><Button onClick={copy}>{copied ? <Check /> : <Copy />}{copied ? 'Copied' : 'Copy'}</Button></div>
        </div>
      )}
      {list.length > 0 && (
        <ul className="mt-5 divide-y divide-line">
          {list.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span><span className="block font-medium">{i.label || i.email || 'Guest link'}</span><span className="block text-sm text-muted">Used {i.uses} of {i.maxUses}. {i.active ? <>Works until <When iso={i.expiresAt} as="short" /></> : 'No longer works'}</span></span>
              {i.active && <Button variant="outline" size="sm" onClick={() => api(`classes/${id}/invites`, 'DELETE', { invite: i.id }).then(load, (e) => setError((e as Error).message))}>Turn off</Button>}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
