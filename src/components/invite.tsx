'use client';
import { Check, Copy, Share2, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { inPhoneApp, sendLink } from '@/lib/phone-app';
import { api } from '@/lib/request';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';
import { Problem } from './ui/form';

/** The link to send to students, by copying it or through the phone's own share menu (WhatsApp and so on) */
export function InviteDialog({ link, title, onClose }: { link: string; title: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [link]);
  const canSend = inPhoneApp() || (typeof navigator !== 'undefined' && typeof navigator.share === 'function');
  return (
    <Dialog open={Boolean(link)} onClose={onClose} title="Invite students">
      <input id="invite-link" readOnly value={link} aria-label="Class link" onFocus={(e) => e.target.select()} className="h-12 w-full rounded-control border border-[#c4c4c4] px-3" />
      <div className="mt-3 flex gap-2.5">
        <Button className="flex-1" variant={canSend ? 'outline' : 'primary'} onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true), () => (document.getElementById('invite-link') as HTMLInputElement).select())}>{copied ? <Check /> : <Copy />}{copied ? 'Copied' : 'Copy'}</Button>
        {canSend && <Button className="flex-1" onClick={() => (inPhoneApp() ? sendLink(title, link) : void navigator.share({ title, text: title, url: link }).catch(() => {}))}><Share2 />Share</Button>}
      </div>
    </Dialog>
  );
}

/** One link for everyone. `now` opens it straight away, right after scheduling. */
export function Invite({ id, title, now, size, variant = 'outline' }: { id: string; title: string; now?: boolean; size?: 'lg'; variant?: 'outline' | 'dark' }) {
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const go = () => api<{ link: string }>(`classes/${id}/share`, 'POST', {}).then((r) => setLink(r.link), (e: Error) => setError(e.message));
  useEffect(() => {
    if (!now) return;
    history.replaceState(null, '', location.pathname); // reloading shouldn't open it again
    void go();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, [now]);
  return <><Button variant={variant} size={size} onClick={() => void go()}><UserPlus />Invite</Button><Problem className="order-last w-full">{error}</Problem><InviteDialog link={link} title={title} onClose={() => setLink('')} /></>;
}
