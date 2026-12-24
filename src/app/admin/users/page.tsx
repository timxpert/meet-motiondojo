import { RolePicker } from '@/components/admin';
import { Pager } from '@/components/class-list';
import { Shell } from '@/components/shell';
import { adminTabs, Tabs } from '@/components/tabs';
import { Avatar, Empty, PageHead, Panel } from '@/components/ui/bits';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/form';
import type { Page } from '@/lib/types';
import { load, query, type Search } from '@/server/page';
import { member } from '@/server/session';

export const metadata = { title: 'Users' };
type User = { id: string; name: string; handle: string; avatar: string | null; phase: number | null; role: string | null; owner: boolean; banned: boolean };
export default async function Users({ searchParams }: { searchParams: Search }) {
  const me = await member('/admin/users', 'admin');
  const { get, page } = await query(searchParams);
  const r = await load<Page<User>>('meet_people', { actor: me.id, q: get('q') ?? '', want: get('role') ?? '', page });
  return (
    <Shell me={me}>
      <PageHead title="Admin" /><Tabs items={adminTabs('/admin/users')} />
      <p className="mb-5 max-w-[68ch] text-muted">Choose who teaches. Enrolment, phases and bans are managed in Connect.</p>
      <form className="mb-6 flex flex-wrap items-end gap-3"><Field label="Search" className="flex-1 basis-56"><Input name="q" type="search" defaultValue={get('q')} placeholder="Name or handle" /></Field><Field label="Role"><Select name="role" defaultValue={get('role') ?? ''}><option value="">Everyone</option><option value="student">Students</option><option value="instructor">Instructors</option><option value="admin">Admins</option></Select></Field><Button type="submit" variant="outline">Search</Button></form>
      {r.items.length ? <Panel className="py-2 sm:py-2"><ul className="divide-y divide-line">{r.items.map((u) => (
        <li key={u.id} className="flex flex-wrap items-center gap-3 py-3"><Avatar name={u.name} src={u.avatar} /><span className="min-w-0 flex-1 basis-40"><span className="block truncate font-semibold">{u.name}</span><span className="block text-sm text-muted">@{u.handle}{u.phase ? `, phase ${u.phase}` : ''}</span></span>
          {u.banned ? <span className="text-danger">Suspended</span> : <span><RolePicker key={`${u.id}${u.role}`} id={u.id} name={u.name} role={u.role ?? 'student'} fixed={u.owner || u.id === me.id} />{!u.role && <span className="block text-[13px] text-muted">Not enrolled, no access</span>}</span>}</li>))}</ul></Panel> : <Empty title="Nobody matches" />}
      <Pager total={r.total} size={30} page={page} path="/admin/users" query={{ q: get('q'), role: get('role') }} />
    </Shell>
  );
}
