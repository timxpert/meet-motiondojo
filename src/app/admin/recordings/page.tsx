import { Pager, RecordingGrid } from '@/components/class-list';
import { Shell } from '@/components/shell';
import { adminTabs, Tabs } from '@/components/tabs';
import { Empty, PageHead } from '@/components/ui/bits';
import { query, recordings, type Search } from '@/server/page';
import { member } from '@/server/session';

export const metadata = { title: 'All recordings' };
/** Includes recordings that are hidden, still processing, or failed */
export default async function AdminRecordings({ searchParams }: { searchParams: Search }) {
  const me = await member('/admin/recordings', 'admin');
  const { page } = await query(searchParams);
  const r = await recordings(me.id, { all: true }, page, 24);
  return (
    <Shell me={me}>
      <PageHead title="Admin" /><Tabs items={adminTabs('/admin/recordings')} />
      {r.items.length ? <RecordingGrid items={r.items} /> : <Empty title="No recordings yet" />}
      <Pager total={r.total} size={24} page={page} path="/admin/recordings" />
    </Shell>
  );
}
