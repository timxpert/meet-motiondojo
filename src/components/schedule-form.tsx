'use client';
import { Plus, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { PHASES } from '@/lib/format';
import { api } from '@/lib/request';
import type { ClassFull, Page, Person, Resource } from '@/lib/types';
import { Panel } from './ui/bits';
import { Button } from './ui/button';
import { Field, Input, Problem, Select, Switch, Textarea } from './ui/form';

export type FormOptions = { lessons: { id: string; phase: number; title: string }[]; instructors: { id: string; name: string }[]; recordingDefault: boolean };

const pad = (n: number) => String(n).padStart(2, '0');
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

function PickStudents({ picked, onChange }: { picked: Person[]; onChange: (p: Person[]) => void }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Person[]>([]);
  useEffect(() => {
    const t = setTimeout(() => api<Page<Person>>(`people?q=${encodeURIComponent(q)}`).then((r) => setFound(r.items), () => {}), 250);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div className="mt-4">
      <Field label="Find students"><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or handle" /></Field>
      <ul className="mt-2 max-h-52 overflow-y-auto rounded-control border border-line p-1">
        {found.map((p) => {
          const on = picked.some((x) => x.id === p.id);
          return <li key={p.id}><label className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 hover:bg-tint"><input type="checkbox" className="size-4 accent-ink" checked={on} onChange={() => onChange(on ? picked.filter((x) => x.id !== p.id) : [...picked, p])} />{p.name}</label></li>;
        })}
        {!found.length && <li className="p-2.5 text-muted">No students found.</li>}
      </ul>
      {picked.length > 0 && <p className="mt-2 text-sm text-muted">{picked.length} picked: {picked.map((p) => p.name).join(', ')}</p>}
    </div>
  );
}

export function ScheduleForm({ options, me, edit }: { options: FormOptions; me: string; edit: ClassFull | null }) {
  const router = useRouter();
  const [day, setDay] = useState('');
  const [time, setTime] = useState('');
  const [zone, setZone] = useState('');
  const [phase, setPhase] = useState(edit?.phase ? String(edit.phase) : '');
  const [audience, setAudience] = useState(edit?.audience ?? 'all');
  const [phases, setPhases] = useState<number[]>(edit?.audiencePhases ?? []);
  const [students, setStudents] = useState<Person[]>(edit?.students ?? []);
  const [resources, setResources] = useState<Resource[]>(edit?.resources ?? []);
  const [on, setOn] = useState({ recordingEnabled: edit?.recordingEnabled ?? options.recordingDefault, waitingRoom: edit?.waitingRoom ?? false, guestsAllowed: edit?.guestsAllowed ?? true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Dates are typed in the instructor's own time zone, which only the browser knows
  useEffect(() => {
    const d = edit ? new Date(edit.startsAt) : new Date(Date.now() + 86_400_000);
    if (!edit) d.setHours(19, 0, 0, 0);
    setDay(localDay(d));
    setTime(localTime(d));
    setZone(Intl.DateTimeFormat().resolvedOptions().timeZone.replace('_', ' '));
  }, [edit]);

  const save = async (f: FormData) => {
    setBusy(true);
    setError('');
    try {
      const c = await api<{ slug: string }>(edit ? `classes/${edit.id}` : 'classes', edit ? 'PUT' : 'POST', {
        title: f.get('title'), description: f.get('description'), instructorId: f.get('instructor'), startsAt: new Date(`${day}T${time}`).toISOString(), durationMin: Number(f.get('duration')),
        phase: phase ? Number(phase) : null, lessonId: f.get('lesson') || null, audience, audiencePhases: audience === 'phases' ? phases : [], students: audience === 'selected' ? students.map((s) => s.id) : [],
        objectives: String(f.get('objectives')).split('\n').map((s) => s.trim()).filter(Boolean), resources: resources.filter((r) => r.title.trim() && r.url.trim()), ...on,
      });
      router.push(`/classes/${c.slug}`);
      router.refresh();
    } catch (e) {
      setError(e instanceof RangeError ? 'Pick a date and a start time.' : (e as Error).message);
      setBusy(false);
    }
  };

  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void save(new FormData(e.currentTarget)); }}>
      <Panel className="space-y-5">
        <Field label="Class title"><Input name="title" required minLength={3} maxLength={120} defaultValue={edit?.title} placeholder="Graph editor: easing that feels natural" /></Field>
        <Field label="Description"><Textarea name="description" maxLength={4000} defaultValue={edit?.description} placeholder="What you’ll cover, and what students should have ready" /></Field>
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Date"><Input type="date" required value={day} onChange={(e) => setDay(e.target.value)} /></Field>
          <Field label="Start time" hint={zone && `Your time (${zone})`}><Input type="time" required value={time} onChange={(e) => setTime(e.target.value)} /></Field>
          <Field label="Length in minutes"><Input name="duration" type="number" required min={10} max={480} defaultValue={edit?.durationMin ?? 90} /></Field>
        </div>
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Instructor"><Select name="instructor" defaultValue={edit?.instructor?.id ?? me}>{options.instructors.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select></Field>
          <Field label="Black Belt phase"><Select value={phase} onChange={(e) => setPhase(e.target.value)}><option value="">Not tied to a phase</option>{PHASES.map((p, i) => <option key={p} value={i + 1}>{i + 1}. {p}</option>)}</Select></Field>
          <Field label="Lesson (optional)"><Select name="lesson" key={phase} defaultValue={edit?.lessonId ?? ''} disabled={!phase}><option value="">None</option>{options.lessons.filter((l) => String(l.phase) === phase).map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}</Select></Field>
        </div>
      </Panel>

      <Panel>
        <fieldset>
          <legend className="mb-3 font-display text-[1.3rem] font-semibold">Who can join</legend>
          <div className="space-y-1">
            {([['all', 'All students'], ['phases', 'Students in certain phases'], ['selected', 'Students I pick']] as const).map(([v, label]) => (
              <label key={v} className="flex min-h-11 cursor-pointer items-center gap-3"><input type="radio" name="audience" className="size-4.5 accent-ink" checked={audience === v} onChange={() => setAudience(v)} />{label}</label>
            ))}
          </div>
          {audience === 'phases' && <div className="mt-2 flex flex-wrap gap-x-6 pl-7.5">{PHASES.map((p, i) => <label key={p} className="flex min-h-11 cursor-pointer items-center gap-2.5"><input type="checkbox" className="size-4 accent-ink" checked={phases.includes(i + 1)} onChange={(e) => setPhases(e.target.checked ? [...phases, i + 1] : phases.filter((x) => x !== i + 1))} />{i + 1}. {p}</label>)}</div>}
          {audience === 'selected' && <PickStudents picked={students} onChange={setStudents} />}
        </fieldset>
        <div className="mt-4 border-t border-line pt-3">
          <Switch label="Record this class" hint="Starts by itself when you start the class" checked={on.recordingEnabled} onChange={(v) => setOn({ ...on, recordingEnabled: v })} />
          <Switch label="Let students in one by one" hint="Students wait until you admit them" checked={on.waitingRoom} onChange={(v) => setOn({ ...on, waitingRoom: v })} />
          <Switch label="Allow guests" hint="You can make links for people without an account" checked={on.guestsAllowed} onChange={(v) => setOn({ ...on, guestsAllowed: v })} />
        </div>
      </Panel>

      <Panel className="space-y-5">
        <Field label="Learning objectives (optional)" hint="One per line, up to 12"><Textarea name="objectives" defaultValue={edit?.objectives.join('\n')} placeholder={'Read a value graph\nBuild an overshoot with three keyframes'} /></Field>
        <div>
          <p className="mb-1.5 text-sm font-semibold">Resources (optional)</p>
          <ul className="space-y-2.5">
            {resources.map((r, i) => {
              const set = (x: Partial<Resource>) => setResources(resources.map((y, j) => (j === i ? { ...y, ...x } : y)));
              return <li key={i} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_1.5fr_auto]"><Input value={r.title} maxLength={120} placeholder="Project file" aria-label="Resource name" onChange={(e) => set({ title: e.target.value })} /><Input type="url" value={r.url} placeholder="https://" aria-label="Resource link" className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto" onChange={(e) => set({ url: e.target.value })} /><Button variant="ghost" size="icon" aria-label="Remove resource" onClick={() => setResources(resources.filter((_, j) => j !== i))}><X /></Button></li>;
            })}
          </ul>
          <Button variant="outline" size="sm" className="mt-2.5" onClick={() => setResources([...resources, { title: '', url: '' }])}><Plus />Add a link</Button>
        </div>
      </Panel>

      <Problem>{error}</Problem>
      <div className="flex justify-end gap-2.5"><Button variant="outline" onClick={() => router.back()}>Go back</Button><Button type="submit" disabled={busy}>{busy ? 'Saving…' : edit ? 'Save changes' : 'Schedule class'}</Button></div>
    </form>
  );
}
