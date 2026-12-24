'use client';
import { Check, Copy, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/request';
import type { ClassFull } from '@/lib/types';
import { Button } from './ui/button';
import { Confirm } from './ui/dialog';
import { Input, Problem } from './ui/form';

/** Starts a class on the spot and goes straight into its room */
export function StartNow({ name }: { name: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true);
    setError('');
    try {
      const c = await api<{ slug: string }>('classes', 'POST', {
        instant: true, title: `${name}’s class`, startsAt: new Date().toISOString(), durationMin: 60, audience: 'all', waitingRoom: false, guestsAllowed: true, recordingEnabled: true,
      });
      location.href = `/room/${c.slug}?start=1`;
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return <><Button size="lg" onClick={go} disabled={busy}>{busy ? 'Starting…' : 'New class'}</Button><Problem className="order-last w-full">{error}</Problem></>;
}

/** Takes a pasted link, or just the last part of one */
export function JoinBox() {
  const [text, setText] = useState('');
  const go = () => {
    const path = /\/(?:room|join|classes)\/([\w-]+)/.exec(text);
    const kind = /\/join\//.test(text) ? 'join' : 'room';
    location.href = `/${kind}/${encodeURIComponent(path?.[1] ?? text.trim().toLowerCase().replace(/\s+/g, '-'))}`;
  };
  return (
    <form className="flex w-full gap-2 sm:w-auto" onSubmit={(e) => { e.preventDefault(); go(); }}>
      <Input className="h-13 sm:w-72" value={text} onChange={(e) => setText(e.target.value)} placeholder="Enter a class link" aria-label="Class link" />
      <Button type="submit" variant="ghost" size="lg" disabled={!text.trim()}>Join</Button>
    </form>
  );
}

/** One link for everyone: students go straight in, anyone else asks to join */
export function CopyLink({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    try {
      const { link } = await api<{ link: string }>(`classes/${id}/share`, 'POST', {});
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return <><Button variant="outline" onClick={go}>{copied ? <Check /> : <Copy />}{copied ? 'Link copied' : 'Copy link'}</Button><Problem className="order-last w-full">{error}</Problem></>;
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
        body={ask === 'delete' ? 'Its recordings, chat and attendance are deleted too. This can’t be undone.' : 'Students are told and the class link stops working. A cancelled class can’t be reopened.'} />
    </>
  );
}
