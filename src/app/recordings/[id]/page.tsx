import { ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { Downloads, Player } from '@/components/player';
import { Shell } from '@/components/shell';
import { Avatar, Empty, Panel } from '@/components/ui/bits';
import { When } from '@/components/when';
import { duration, phaseName } from '@/lib/format';
import type { RecordingCard, Resource } from '@/lib/types';
import { deps } from '@/server/deps';
import { load, withPictures } from '@/server/page';
import { member } from '@/server/session';

export const metadata = { title: 'Recording' };
type Full = RecordingCard & { storageKey: string | null; objectives: string[]; resources: Resource[]; prev: { id: string; title: string } | null; next: { id: string; title: string } | null };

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
        {src ? <Player src={src} poster={withPictures([r])[0].thumbnail ?? null} id={r.id} title={c.title} /> : <Empty title={r.status === 'failed' ? 'This recording failed' : 'This recording isn’t ready yet'}>{r.status === 'failed' ? r.error : 'It’s still being saved.'}</Empty>}
        <div><h1 className="mb-2">{c.title}</h1><p className="text-muted"><When iso={c.startsAt} />{r.durationS !== null && `, ${duration(r.durationS)}`}.{c.phase && ` ${phaseName(c.phase)}${c.lesson ? `, ${c.lesson.title}` : ''}.`}</p></div>
        <Downloads r={r} />
        {(r.prev || r.next) && <nav aria-label="Lessons" className="grid gap-3 sm:grid-cols-2">{r.prev ? <Link href={`/recordings/${r.prev.id}`} className={side}><ChevronLeft className="size-5 shrink-0" /><span className="truncate">Previous: {r.prev.title}</span></Link> : <span />}{r.next && <Link href={`/recordings/${r.next.id}`} className={`${side} justify-end`}><span className="truncate">Next: {r.next.title}</span><ChevronRight className="size-5 shrink-0" /></Link>}</nav>}
        {c.description && <Panel><h2 className="mb-2">About this class</h2><p className="max-w-[70ch] whitespace-pre-wrap">{c.description}</p></Panel>}
        {r.resources.length > 0 && <Panel><h2 className="mb-3">Resources</h2><ul className="space-y-2">{r.resources.map((x) => <li key={x.url}><a href={x.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 font-semibold text-ink underline">{x.title}<ExternalLink className="size-4" aria-hidden /></a></li>)}</ul></Panel>}
        {c.instructor && <Panel className="flex items-center gap-4"><Avatar name={c.instructor.name} src={c.instructor.avatar} className="size-14" /><div><h2 className="text-[1.05rem]">{c.instructor.name}</h2><p className="text-muted">{c.instructor.bio || 'Instructor'}</p></div></Panel>}
      </div>
    </Shell>
  );
}
