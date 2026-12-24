import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { ClassManage, GuestLinks } from '@/components/class-actions';
import { ClassStatus } from '@/components/class-list';
import { Shell } from '@/components/shell';
import { Avatar, Panel } from '@/components/ui/bits';
import { buttonVariants } from '@/components/ui/button';
import { When } from '@/components/when';
import { duration, phaseName } from '@/lib/format';
import type { ClassFull } from '@/lib/types';
import { load } from '@/server/page';
import { member } from '@/server/session';

export const metadata = { title: 'Class' };
const RECORDING = { requested: 'The recording is starting.', recording: 'Recording now.', processing: 'The recording is being saved.', failed: 'This recording failed.' } as const;

export default async function ClassPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await member(`/classes/${id}`);
  const c = await load<ClassFull>('meet_class_get', { actor: me.id, ref: id });
  const open = c.status === 'scheduled' || c.status === 'live';
  return (
    <Shell me={me}>
      <div className="mb-8">
        <ClassStatus c={c} />
        <h1 className="mt-2 mb-3 max-w-3xl">{c.title}</h1>
        <p className="text-muted"><When iso={c.startsAt} />, {duration(c.durationMin * 60)}.{c.phase && ` ${phaseName(c.phase)}${c.lesson ? `, ${c.lesson.title}` : ''}.`}</p>
        <div className="mt-6 flex flex-wrap gap-2.5">
          {open && <Link href={`/room/${c.slug}`} className={buttonVariants({ size: 'md' })}>{c.canManage ? (c.status === 'live' ? 'Go to class' : 'Open classroom') : c.status === 'live' ? 'Join class' : 'Open waiting room'}</Link>}
          {c.canManage && c.status === 'scheduled' && <Link href={`/classes/schedule?edit=${c.slug}`} className={buttonVariants({ variant: 'outline' })}>Edit or move</Link>}
          {c.canManage && ['live', 'ended'].includes(c.status) && <Link href={`/attendance?class=${c.id}`} className={buttonVariants({ variant: 'outline' })}>Attendance</Link>}
          {c.canManage && <ClassManage c={c} admin={me.role === 'admin'} />}
        </div>
      </div>
      <div className="space-y-5">
        {c.recordings.length > 0 && (
          <Panel><h2 className="mb-3">Recording</h2><ul className="space-y-3">{c.recordings.map((r, i) => <li key={r.id}>{r.status === 'ready' ? (me.role === 'admin' ? <Link href={`/recordings/${r.id}`} className={buttonVariants({ variant: 'outline' })}>Watch or download{c.recordings.length > 1 && ` part ${i + 1}`}{r.durationS ? ` (${duration(r.durationS)})` : ''}</Link> : <p className="text-muted">Saved. An admin can download it and post it in Connect.</p>) : <p className="text-muted">{RECORDING[r.status]} {r.error}</p>}</li>)}</ul></Panel>
        )}
        {c.status === 'ended' && c.recordingEnabled && !c.canManage && <p className="text-muted">Class recordings are posted in <a href={process.env.CONNECT_URL || 'https://connect.joinmotiondojo.com'} className="font-semibold text-ink underline">Motion Dojo Connect</a>.</p>}
        {c.description && <Panel><h2 className="mb-2">About this class</h2><p className="max-w-[70ch] whitespace-pre-wrap">{c.description}</p></Panel>}
        {(c.objectives.length > 0 || c.resources.length > 0) && (
          <div className="grid items-start gap-5 md:grid-cols-2">
            {c.objectives.length > 0 && <Panel><h2 className="mb-3">What you’ll learn</h2><ul className="list-disc space-y-1.5 pl-5 marker:text-muted">{c.objectives.map((o) => <li key={o}>{o}</li>)}</ul></Panel>}
            {c.resources.length > 0 && <Panel><h2 className="mb-3">Resources</h2><ul className="space-y-2">{c.resources.map((r) => <li key={r.url}><a href={r.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 font-semibold text-ink underline">{r.title}<ExternalLink className="size-4" aria-hidden /></a></li>)}</ul></Panel>}
          </div>
        )}
        {c.instructor && <Panel className="flex items-center gap-4"><Avatar name={c.instructor.name} src={c.instructor.avatar} className="size-14" /><div><h2 className="text-[1.05rem]">{c.instructor.name}</h2><p className="text-muted">{c.instructor.bio || 'Instructor'}</p></div></Panel>}
        {c.canManage && open && c.guestsAllowed && <GuestLinks id={c.id} />}
      </div>
    </Shell>
  );
}
