import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { Downloads, Player } from '@/components/player';
import { Shell } from '@/components/shell';
import { Empty } from '@/components/ui/bits';
import { When } from '@/components/when';
import type { RecordingCard } from '@/lib/types';
import { deps } from '@/server/deps';
import { load, withPictures } from '@/server/page';
import { member } from '@/server/session';

export const metadata = { title: 'Recording' };
type Full = RecordingCard & { storageKey: string | null; prev: { id: string; title: string } | null; next: { id: string; title: string } | null };

export default async function RecordingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await member(`/recordings/${id}`, 'admin');
  const r = await load<Full>('meet_recording_get', { actor: me.id, rid: id });
  const c = r.class;
  // Admins only; the link works for 6 hours
  const src = r.status === 'ready' && r.storageKey ? deps.storage.link(r.storageKey, 6 * 3600) : null;
  const side = 'flex min-w-0 items-center gap-2 rounded-control border border-line bg-paper p-3.5 font-semibold hover:bg-tint';
  return (
    <Shell me={me}>
      <div className="mx-auto max-w-4xl space-y-6">
        {src ? <Player src={src} poster={withPictures([r])[0].thumbnail ?? null} id={r.id} title={c.title} /> : <Empty title={r.status === 'failed' ? 'Recording failed' : r.status === 'deleted' ? 'Deleted after 5 days' : 'Still saving'}>{r.status === 'failed' ? r.error : null}</Empty>}
        <div><h1 className="mb-2">{c.title}</h1><p className="text-muted"><When iso={c.startsAt} /></p></div>
        <Downloads r={r} />
        {(r.prev || r.next) && <nav aria-label="Lessons" className="grid gap-3 sm:grid-cols-2">{r.prev ? <Link href={`/recordings/${r.prev.id}`} className={side}><ChevronLeft className="size-5 shrink-0" /><span className="truncate">{r.prev.title}</span></Link> : <span />}{r.next && <Link href={`/recordings/${r.next.id}`} className={`${side} justify-end`}><span className="truncate">{r.next.title}</span><ChevronRight className="size-5 shrink-0" /></Link>}</nav>}
      </div>
    </Shell>
  );
}
