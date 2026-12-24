import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parts } from '../scripts/split-sql';

test('the parts for pasting match meet.sql (npm run sql:parts updates them)', () => {
  parts(readFileSync('supabase/meet.sql', 'utf8')).forEach((p, i) => assert.equal(readFileSync(`supabase/parts/part-${i + 1}.sql`, 'utf8'), p));
});
