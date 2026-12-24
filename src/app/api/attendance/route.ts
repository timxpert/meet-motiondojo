import { memberRoute } from '@/server/api';
import { rpc } from '@/server/deps';
import { optional, str, uuid } from '@/server/input';
import { attendanceCsv, type ExportRow } from '@/server/csv';
import type { ClassCard } from '@/lib/types';

/** ?class=<id> for one class (its instructor or an admin), else every class between ?from= and ?to= (admin) */
export const GET = memberRoute('export', [20, 600], async ({ req, who }) => {
  const q = new URL(req.url).searchParams;
  const day = (k: string) => optional(q.get(k), (v) => new Date(str(v, 10, 10)).toISOString().slice(0, 10));
  const one = optional(q.get('class'), uuid);
  let rows: ExportRow[];
  if (one) {
    const r = await rpc<{ class: ClassCard; rows: ExportRow[] }>('meet_attendance_report', { actor: who, cid: one });
    rows = r.rows.map((x) => ({ ...x, class: r.class.title, classId: r.class.id, startsAt: r.class.startsAt }));
  } else rows = await rpc<ExportRow[]>('meet_attendance_export', { actor: who, from_: day('from'), to_: day('to') });
  return new Response(attendanceCsv(rows), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="attendance.csv"', 'Cache-Control': 'no-store' } });
});
