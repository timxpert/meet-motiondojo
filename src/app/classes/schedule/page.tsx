import { notFound } from 'next/navigation';
import { ScheduleForm, type FormOptions } from '@/components/schedule-form';
import { Shell } from '@/components/shell';
import { PageHead } from '@/components/ui/bits';
import type { ClassFull } from '@/lib/types';
import { load, query, type Search } from '@/server/page';
import { member } from '@/server/session';

export const metadata = { title: 'Schedule a class' };
/** ?edit=<class> changes or reschedules one instead */
export default async function Schedule({ searchParams }: { searchParams: Search }) {
  const me = await member('/classes/schedule', 'admin', 'instructor');
  const ref = (await query(searchParams)).get('edit');
  const options = await load<FormOptions>('meet_form_options', { actor: me.id });
  const edit = ref ? await load<ClassFull>('meet_class_get', { actor: me.id, ref }) : null;
  if (edit && (!edit.canManage || edit.status !== 'scheduled')) notFound();
  return <Shell me={me}><div className="mx-auto max-w-3xl"><PageHead title={edit ? 'Edit class' : 'Schedule a class'} /><ScheduleForm options={options} me={me.id} edit={edit} /></div></Shell>;
}
