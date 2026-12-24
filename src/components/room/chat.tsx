'use client';
import { Megaphone, SendHorizontal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Avatar } from '@/components/ui/bits';
import { cn } from '@/lib/cn';
import type { ChatRow, Faces } from '@/lib/types';

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
// Links people paste become tappable; everything else stays text
const withLinks = (s: string) => s.split(/(https?:\/\/[^\s]+)/g).map((part, i) => (i % 2 ? <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="break-all text-on-dark underline">{part}</a> : part));

export function Chat({ rows, faces, me, host, open, onSay }: { rows: ChatRow[]; faces: Faces; me: string; host: boolean; open: boolean; onSay: (body: string, kind: 'message' | 'announcement') => Promise<void> }) {
  const [text, setText] = useState('');
  const [announce, setAnnounce] = useState(false);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void end.current?.scrollIntoView({ block: 'nearest' });
  }, [rows.length]);
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await onSay(text.trim(), announce ? 'announcement' : 'message');
      setText('');
      setAnnounce(false);
    } catch {
      // the classroom shows the reason; the text stays so it can be sent again
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ol className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-4" aria-live="polite" aria-label="Messages">
        {!rows.length && <li className="pt-6 text-center text-on-dark-muted">No messages yet</li>}
        {rows.map((m) =>
          m.kind === 'system' ? <li key={m.id} className="text-center text-[13px] text-on-dark-muted">{m.body}</li> : (
            <li key={m.id} className={cn('flex gap-2.5', m.kind === 'announcement' && 'rounded-control bg-white p-3 text-ink')}>
              <Avatar name={m.author} src={m.by ? faces[m.by]?.photo : null} className="size-8 bg-stage-line text-[13px] text-on-dark" />
              <div className="min-w-0 flex-1">
              <p className="flex items-baseline gap-2 text-[13px]">
                {m.kind === 'announcement' && <Megaphone className="size-3.5 self-center" aria-label="Announcement" />}
                <span className="font-semibold">{m.by === me ? 'You' : m.author}</span>
                {m.host && m.by !== me && <span className={m.kind === 'announcement' ? '' : 'text-on-dark-muted'}>Instructor</span>}
                <time className={m.kind === 'announcement' ? 'text-muted' : 'text-on-dark-muted'} dateTime={m.at}>{time(m.at)}</time>
              </p>
              <p className="break-words whitespace-pre-wrap">{withLinks(m.body)}</p>
              </div>
            </li>
          ))}
        <div ref={end} />
      </ol>
      {open || host ? (
        <form className="border-t border-stage-line p-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <div className="flex items-end gap-2">
            <textarea
              value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} rows={1} aria-label="Message"
              placeholder={announce ? 'Announcement' : 'Message'}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
              className="field-sizing-content max-h-32 min-h-11 flex-1 resize-none rounded-control border border-stage-line bg-ink px-3 py-2.5 text-on-dark placeholder:text-on-dark-muted"
            />
            <Button type="submit" variant="light" size="icon" disabled={!text.trim() || busy} aria-label="Send"><SendHorizontal /></Button>
          </div>
          {host && <label className="mt-2 flex cursor-pointer items-center gap-2 text-sm text-on-dark-muted"><input type="checkbox" checked={announce} onChange={(e) => setAnnounce(e.target.checked)} className="size-4 accent-ink" />Announcement</label>}
        </form>
      ) : <p className="border-t border-stage-line p-4 text-center text-on-dark-muted">Chat is paused</p>}
    </div>
  );
}
