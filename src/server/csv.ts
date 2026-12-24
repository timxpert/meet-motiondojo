export type ExportRow = { class: string; classId: string; startsAt: string; name: string; kind: string; userId: string | null; studentId: string | null; joinedAt: string; leftAt: string | null; seconds: number; reconnects: number };

// A name like "=HYPERLINK(...)" would run as a formula in a spreadsheet. A leading ' makes it text.
const cell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return `"${(typeof v === 'string' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};
export const attendanceCsv = (rows: ExportRow[]) =>
  '\ufeff' +
  [
    ['Class', 'Class ID', 'Class start (UTC)', 'Name', 'Type', 'Student ID', 'Account ID', 'Joined (UTC)', 'Left (UTC)', 'Minutes attended', 'Reconnects'],
    ...rows.map((r) => [r.class, r.classId, r.startsAt, r.name, r.kind, r.studentId, r.userId, r.joinedAt, r.leftAt, Math.round(r.seconds / 6) / 10, r.reconnects]),
  ].map((r) => r.map(cell).join(',')).join('\r\n');
