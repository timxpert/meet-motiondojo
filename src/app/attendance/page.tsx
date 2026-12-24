import Link from 'next/link';
import { Pager } from '@/components/class-list';
import { Shell } from '@/components/shell';
import { Empty, PageHead, Panel } from '@/components/ui/bits';
import { Button, buttonVariants } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { When } from '@/components/when';
import { duration, plural } from '@/lib/format';
import type { AttendanceItem, ClassCard, Page } from '@/lib/types';
import { load, query, type Search } from '@/server/page';
import { member } from '@/server/session';

export const metadata = { title: 'Attendance' };
type Report = { class: ClassCard; expected: number; rows: { userId: string | null; name: string; kind: 'host' | 'student' | 'guest'; studentId: string | null; joinedAt: string; leftAt: string | null; seconds: number; reconnects: number }[] };
const KIND = { host: 'Instructor', student: 'Student', guest: 'Guest' };
const th = 'px-3 py-2.5 text-left text-sm font-semibold text-muted whitespace-nowrap';
const td = 'px-3 py-3 whitespace-nowrap';

export default async function Attendance({ searchParams }: { searchParams: Search }) {
  const me = await member('/attendance');
  const { get, page } = await query(searchParams);
  const one = get('class');
  if (one) {
    const r = await load<Report>('meet_attendance_report', { actor: me.id, cid: one });
    const students = r.rows.filter((x) => x.kind === 'student').length;
    return (
      <Shell me={me}>
        <PageHead title={r.class.title}><a href={`/api/attendance?class=${r.class.id}`} className={buttonVariants({ variant: 'outline' })}>Download as CSV</a></PageHead>
        <p className="mb-6 text-muted"><When iso={r.class.startsAt} />. {plural(students, 'student')} attended out of {r.expected} who could join.</p>
        {r.rows.length ? (
          <Panel className="overflow-x-auto p-2 sm:p-3"><table className="w-full"><thead><tr className="border-b border-line">{['Name', 'Type', 'Member ID', 'Joined', 'Left', 'Time in class', 'Reconnects'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">{r.rows.map((x, i) => <tr key={i}><td className={`${td} font-medium`}>{x.name}</td><td className={td}>{KIND[x.kind]}</td><td className={td}>{x.studentId ?? ''}</td><td className={td}><When iso={x.joinedAt} as="time" /></td><td className={td}>{x.leftAt ? <When iso={x.leftAt} as="time" /> : 'Still here'}</td><td className={td}>{duration(x.seconds)}</td><td className={td}>{x.reconnects}</td></tr>)}</tbody></table></Panel>
        ) : <Empty title="Nobody has connected yet">Only people who joined the live room are counted.</Empty>}
      </Shell>
    );
  }
  const r = await load<Page<AttendanceItem>>('meet_attendance_list', { actor: me.id, page });
  const student = me.role === 'student';
  return (
    <Shell me={me}>
      <PageHead title={student ? 'Your attendance' : 'Attendance'} />
      {me.role === 'admin' && <form action="/api/attendance" className="mb-6 flex flex-wrap items-end gap-3"><Field label="From"><Input type="date" name="from" /></Field><Field label="To"><Input type="date" name="to" /></Field><Button type="submit" variant="outline">Download as CSV</Button></form>}
      {r.items.length ? (
        <Panel className="py-2 sm:py-2"><ul className="divide-y divide-line">{r.items.map((a) => (
          <li key={a.class.id} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1 py-4"><span className="min-w-0"><Link href={student ? `/classes/${a.class.slug}` : `/attendance?class=${a.class.id}`} className="font-semibold hover:underline">{a.class.title}</Link><span className="block text-sm text-muted"><When iso={a.class.startsAt} as="short" /></span></span>
            <span className="text-muted">{student ? `${duration(a.seconds ?? 0)}${a.reconnects ? `, ${plural(a.reconnects, 'reconnect')}` : ''}` : plural(a.attended ?? 0, 'person', 'people')}</span></li>))}</ul></Panel>
      ) : <Empty title={student ? 'You haven’t attended a class yet' : 'No classes held yet'} />}
      <Pager total={r.total} size={20} page={page} path="/attendance" />
    </Shell>
  );
}
