/* Cuts supabase/meet.sql into short parts for pasting into Supabase's SQL
   Editor. On some phones and browsers the editor adds each line's indent to
   the next, so a long indented file grows until it's cut off. The parts have
   no indents and no comment lines. Run: npm run sql:parts */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const MAX = 15_000;

/** Whole statements: a ; ends one unless it's inside a $$ body */
export function statements(sql: string): string[] {
  const lines = sql.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('--'));
  const out: string[] = [];
  let now: string[] = [];
  let inside = false;
  for (const l of lines) {
    now.push(l);
    if ((l.split('$$').length - 1) % 2) inside = !inside;
    if (!inside && /;(\s*--.*)?$/.test(l)) {
      out.push(now.join('\n'));
      now = [];
    }
  }
  if (now.length) throw new Error('meet.sql ends in the middle of a statement: ' + now[0]);
  return out;
}

export function parts(sql: string): string[] {
  const all = statements(sql);
  // Supabase opens new functions and tables to everyone. Every part closes what it made before it ends.
  const locks = all.filter((s) => s.startsWith('do $$') && /revoke all on/.test(s));
  if (locks.length !== 2) throw new Error('expected the two blocks that close access');
  const groups: string[][] = [[]];
  for (const s of all.filter((x) => !locks.includes(x))) {
    if ([...groups.at(-1)!, s].join('\n').length > MAX) groups.push([]);
    groups.at(-1)!.push(s);
  }
  return groups.map((g, i) => [`-- Motion Dojo Meet, part ${i + 1} of ${groups.length}`, ...g, ...locks, `select 'Part ${i + 1} of ${groups.length} is done' as result;`].join('\n') + '\n');
}

if (process.argv[1]?.endsWith('split-sql.ts')) {
  mkdirSync('supabase/parts', { recursive: true });
  parts(readFileSync('supabase/meet.sql', 'utf8')).forEach((p, i) => writeFileSync(`supabase/parts/part-${i + 1}.sql`, p));
}
