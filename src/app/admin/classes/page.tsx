import Link from 'next/link';
import { ClassList, Pager } from '@/components/class-list';
import { Shell } from '@/components/shell';
import { adminTabs, Tabs } from '@/components/tabs';
import { Empty, PageHead, Panel } from '@/components/ui/bits';
import { buttonVariants } from '@/components/ui/button';
import type { ClassCard, Page } from '@/lib/types';
import { load, query, type Search } from '@/server/page';
import { member } from '@/server/session';

export const metadata = { title: 'All classes' };
export default async function AdminClasses({ searchParams }: { searchParams: Search }) {
  const me = await member('/admin/classes', 'admin');
  const { get, page } = await query(searchParams);
  const past = get('view') === 'past';
  const r = await load<Page<ClassCard>>('meet_class_list', { actor: me.id, scope: past ? 'past' : 'upcoming', mine: false, page, size: 20 });
  return (
    <Shell me={me}>
      <PageHead title="Admin"><Link href="/classes/schedule" className={buttonVariants()}>Schedule a class</Link></PageHead><Tabs items={adminTabs('/admin/classes')} />
      <p className="mb-4"><Link href={past ? '/admin/classes' : '/admin/classes?view=past'} className="font-semibold text-ink underline">{past ? 'Show upcoming classes' : 'Show previous classes'}</Link></p>
      {r.items.length ? <Panel className="py-2 sm:py-2"><ClassList items={r.items} /></Panel> : <Empty title={past ? 'No previous classes' : 'No classes coming up'} />}
      <Pager total={r.total} size={20} page={page} path="/admin/classes" query={{ view: past ? 'past' : undefined }} />
    </Shell>
  );
}
