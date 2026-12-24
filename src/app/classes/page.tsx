import Link from 'next/link';
import { ClassList, Pager } from '@/components/class-list';
import { Shell } from '@/components/shell';
import { Tabs } from '@/components/tabs';
import { Empty, PageHead, Panel } from '@/components/ui/bits';
import { buttonVariants } from '@/components/ui/button';
import type { ClassCard, Page } from '@/lib/types';
import { load, query, type Search } from '@/server/page';
import { member } from '@/server/session';

export const metadata = { title: 'Classes' };
export default async function Classes({ searchParams }: { searchParams: Search }) {
  const me = await member('/classes');
  const { get, page } = await query(searchParams);
  const view = get('view') === 'past' ? 'past' : 'upcoming';
  const r = await load<Page<ClassCard>>('meet_class_list', { actor: me.id, scope: view, mine: me.role === 'instructor', page, size: 12 });
  return (
    <Shell me={me}>
      <PageHead title="Classes">{me.role !== 'student' && <Link href="/classes/schedule" className={buttonVariants()}>Schedule a class</Link>}</PageHead>
      <Tabs items={[['/classes', 'Upcoming', view === 'upcoming'], ['/classes?view=past', 'Previous', view === 'past']]} />
      {r.items.length ? <Panel className="py-2 sm:py-2"><ClassList items={r.items} /></Panel> : <Empty title={view === 'past' ? 'No previous classes' : 'No classes coming up'} />}
      <Pager total={r.total} size={12} page={page} path="/classes" query={{ view: view === 'past' ? 'past' : undefined }} />
    </Shell>
  );
}
