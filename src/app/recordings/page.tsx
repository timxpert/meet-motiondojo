import { Pager, RecordingGrid } from '@/components/class-list';
import { Shell } from '@/components/shell';
import { Empty, PageHead } from '@/components/ui/bits';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/form';
import { PHASES } from '@/lib/format';
import { query, recordings, type Search } from '@/server/page';
import { member } from '@/server/session';

export const metadata = { title: 'Recordings' };
export default async function Recordings({ searchParams }: { searchParams: Search }) {
  const me = await member('/recordings', 'admin');
  const { get, page } = await query(searchParams);
  const f = { q: get('q'), phase: get('phase') };
  const r = await recordings(me.id, { ...f, all: true }, page, 12);
  const filtered = Object.values(f).some(Boolean);
  return (
    <Shell me={me}>
      <PageHead title="Recordings" />
      <form className="mb-8 grid items-end gap-3 sm:grid-cols-[1.4fr_1fr_auto]">
        <Field label="Search"><Input name="q" type="search" defaultValue={f.q} placeholder="Class title" /></Field>
        <Field label="Phase"><Select name="phase" defaultValue={f.phase ?? ''}><option value="">All phases</option>{PHASES.map((p, i) => <option key={p} value={i + 1}>{i + 1}. {p}</option>)}</Select></Field>
        <Button type="submit" variant="outline">Filter</Button>
      </form>
      {r.items.length ? <RecordingGrid items={r.items} /> : <Empty title={filtered ? 'No recordings match' : 'No recordings yet'}>{filtered ? 'Try fewer filters.' : 'They appear here after class.'}</Empty>}
      <Pager total={r.total} size={12} page={page} path="/recordings" query={f} />
    </Shell>
  );
}
