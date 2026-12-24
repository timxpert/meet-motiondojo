'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/request';
import { Panel } from './ui/bits';
import { Button } from './ui/button';
import { Field, Input, Problem, Select, Switch } from './ui/form';

export function RolePicker({ id, role, name, fixed }: { id: string; role: string; name: string; fixed: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(role);
  const [error, setError] = useState('');
  if (fixed) return <span className="font-medium">Admin (owner)</span>;
  const change = async (next: string) => {
    const before = value;
    setValue(next);
    setError('');
    await api('people', 'POST', { user: id, role: next }).then(() => router.refresh(), (e) => { setValue(before); setError((e as Error).message); });
  };
  return <><Select aria-label={`Role for ${name}`} className="h-10 w-36" value={value} onChange={(e) => change(e.target.value)}><option value="student">Student</option><option value="instructor">Instructor</option><option value="admin">Admin</option></Select><Problem className="mt-1.5">{error}</Problem></>;
}

export type Settings = { max_participants: number; student_mic: boolean; student_cam: boolean; student_screen: boolean; chat_open: boolean; recording_enabled: boolean; reminder_minutes: number; monthly_minutes: number; block_over_budget: boolean };
export function SettingsForm({ initial }: { initial: Settings }) {
  const [s, setS] = useState(initial);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const set = (p: Partial<Settings>) => { setS({ ...s, ...p }); setNote(''); };
  const num = (k: 'max_participants' | 'reminder_minutes' | 'monthly_minutes') => ({ type: 'number', required: true, value: Number.isNaN(s[k]) ? '' : s[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => set({ [k]: e.target.valueAsNumber }) });
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); setError(''); api('settings', 'POST', s).then(() => setNote('Saved'), (x) => setError((x as Error).message)); }}>
      <Panel>
        <h2 className="mb-2">New classes</h2>
        <Switch label="Student microphones" checked={s.student_mic} onChange={(v) => set({ student_mic: v })} />
        <Switch label="Student cameras" checked={s.student_cam} onChange={(v) => set({ student_cam: v })} />
        <Switch label="Student screen sharing" checked={s.student_screen} onChange={(v) => set({ student_screen: v })} />
        <Switch label="Chat" checked={s.chat_open} onChange={(v) => set({ chat_open: v })} />
        <Switch label="Recording" checked={s.recording_enabled} onChange={(v) => set({ recording_enabled: v })} />
      </Panel>
      <Panel className="grid gap-5 sm:grid-cols-2">
        <Field label="Class size limit"><Input min={2} max={2500} {...num('max_participants')} /></Field>
        <Field label="Reminder, minutes before"><Input min={5} max={1440} {...num('reminder_minutes')} /></Field>
        <Field label="Monthly video minutes" hint="People × minutes in class"><Input min={0} {...num('monthly_minutes')} /></Field>
        <div className="self-center"><Switch label="Stop new classes at the limit" checked={s.block_over_budget} onChange={(v) => set({ block_over_budget: v })} /></div>
      </Panel>
      <Problem>{error}</Problem>
      <div className="flex items-center justify-end gap-4"><span role="status" className="text-muted">{note}</span><Button type="submit">Save</Button></div>
    </form>
  );
}
