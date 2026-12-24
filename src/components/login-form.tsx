'use client';
import { useEffect, useState } from 'react';
import { safeNext } from '@/lib/next-path';
import { api } from '@/lib/request';
import { Button } from './ui/button';
import { Field, Input, Problem } from './ui/form';

const NEXT = 'meet-next';

export function LoginForm({ next, notice, emailLink }: { next: string; notice: string; emailLink?: boolean }) {
  const [email, setEmail] = useState('');
  const [memberId, setMemberId] = useState('');
  const [way, setWay] = useState<'id' | 'link'>('id');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(notice);
  const go = async () => {
    setBusy(true);
    setError('');
    try {
      if (way === 'id') {
        await api('auth/login', 'POST', { email, memberId });
        location.assign(next);
        return;
      }
      await api('auth/link', 'POST', { email });
      try { sessionStorage.setItem(NEXT, next); } catch {}
      setSent(true);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  if (sent) return <div role="status"><h2 className="mb-2">Check your email</h2><p className="text-muted">If {email} has an account, we’ve sent it a link.</p><Button variant="outline" className="mt-5" onClick={() => setSent(false)}>Use another email</Button></div>;
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void go(); }}>
      <Field label="Email"><Input className="h-12 text-base" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      {way === 'id' && <Field label="Student ID"><Input className="h-12 text-base" required value={memberId} onChange={(e) => setMemberId(e.target.value)} placeholder="MD-XXXX-XXXX" autoCapitalize="characters" autoComplete="off" spellCheck={false} /></Field>}
      <Problem>{error}</Problem>
      <Button type="submit" variant="violet" className="h-12 w-full" disabled={busy}>{busy ? 'One moment…' : way === 'id' ? 'Sign in' : 'Email me a link'}</Button>
      {emailLink && <button type="button" className="w-full py-2 text-center text-sm font-semibold text-ink underline" onClick={() => { setWay(way === 'id' ? 'link' : 'id'); setError(''); }}>{way === 'id' ? 'Use an email link' : 'Use your student ID'}</button>}
    </form>
  );
}

/** Finishes an emailed sign-in: the link puts a token after the # in the address */
export function Callback() {
  const [error, setError] = useState('');
  useEffect(() => {
    const token = new URLSearchParams(location.hash.slice(1)).get('access_token');
    history.replaceState(null, '', location.pathname);
    let next: string | null = null;
    try { next = sessionStorage.getItem(NEXT); } catch {}
    if (!token) return setError('This sign-in link has expired or was already used.');
    api('auth/session', 'POST', { token }).then(() => location.replace(safeNext(next)), (e) => setError((e as Error).message));
  }, []);
  return error ? <div><Problem className="mb-4">{error}</Problem><a href="/login" className="font-semibold text-ink underline">Back to sign in</a></div> : <p role="status">Signing you in…</p>;
}

/** What an invite link opens: students sign in, anyone else carries on as a guest. Someone signed in who isn't in this class can only be a guest. */
export function JoinWays({ token, signedIn }: { token: string; signedIn: boolean }) {
  const [guest, setGuest] = useState(signedIn);
  return (
    <>
      {guest ? <GuestForm token={token} /> : <LoginForm next={`/join/${token}`} notice="" />}
      {!signedIn && (
        <>
          <div className="my-5 flex items-center gap-3 text-[13px] text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">or</div>
          <Button variant="outline" className="h-12 w-full border-[#c4c4c4]" onClick={() => setGuest(!guest)}>{guest ? 'Sign in as a student' : 'Continue as guest'}</Button>
        </>
      )}
    </>
  );
}

function GuestForm({ token }: { token: string }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true);
    try {
      location.assign(`/room/${(await api<{ slug: string }>('guest', 'POST', { token, name })).slug}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void go(); }}><Field label="Your name"><Input className="h-12 text-base" required autoFocus maxLength={60} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></Field><Problem>{error}</Problem><Button type="submit" variant="violet" className="h-12 w-full" disabled={busy || !name.trim()}>{busy ? 'One moment…' : 'Ask to join'}</Button></form>;
}
