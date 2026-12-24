import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { AppError } from '../src/server/errors';
import type { Db } from '../src/server/db';

/* A real Postgres with Connect's tables and supabase/meet.sql. `rpc` calls the
   functions exactly as the app does, as the service_role user. */
const run = promisify(execFile);
const here = (f: string) => path.join(process.cwd(), f);
const HOST = process.env.MEET_PG ?? '/tmp/meet-pg';
const psql = (db: string, ...a: string[]) => ['-h', HOST, '-U', 'postgres', '-d', db, '-XqtA', '-v', 'ON_ERROR_STOP=1', ...a];
const quote = (v: unknown) =>
  v === null || v === undefined ? 'null' : typeof v === 'number' || typeof v === 'boolean' ? String(v) : `'${(typeof v === 'object' ? JSON.stringify(v) : String(v)).replace(/'/g, "''")}'`;

export function freshDb(name: string) {
  execFileSync(here('tests/pg.sh'), ['start']);
  execFileSync('psql', psql('postgres', '-c', `drop database if exists ${name}`, '-c', `create database ${name}`), { stdio: 'pipe' });
  const roles = execFileSync('psql', psql('postgres', '-c', "select count(*) from pg_roles where rolname = 'service_role'")).toString().trim();
  const load = (f: string, strip = false) => {
    const flags = strip ? [] : ['-v', 'ON_ERROR_STOP=1'];
    execFileSync('psql', [...psql(name).filter((x) => x !== 'ON_ERROR_STOP=1' && x !== '-v'), ...flags, '-f', here(f)], { stdio: 'pipe' });
  };
  load('tests/fixtures/supabase.sql', roles === '1'); // roles are shared between databases, so they may exist already
  load('tests/fixtures/connect.sql');
  load('supabase/meet.sql');

  const sql = async (q: string) => (await run('psql', psql(name, '-c', q))).stdout.trim();
  const as = (role: string) => async <T,>(fn: string, args: Record<string, unknown> = {}): Promise<T> => {
    const list = Object.entries(args).map(([k, v]) => `${k} => ${quote(v)}`).join(', ');
    try {
      const out = (await run('psql', psql(name, '-c', `set role ${role}`, '-c', `select coalesce(to_jsonb(t.x), 'null') from (select public.${fn}(${list}) as x) t`), { maxBuffer: 1 << 26 })).stdout.trim();
      const last = out.split('\n').pop() || 'null';
      return JSON.parse(last) as T;
    } catch (e) {
      const m = /ERROR:\s+(.*)/.exec(String((e as { stderr?: string }).stderr ?? e));
      throw AppError.fromDb(m?.[1] ?? String(e));
    }
  };
  const db: Db = { rpc: as('service_role') };

  /** Adds a member the way Connect does: an account, a profile, an enrolment */
  const member = async (o: { name: string; student?: boolean; sensei?: boolean; phase?: number; role?: 'admin' | 'instructor' }) => {
    const handle = o.name.toLowerCase().replace(/[^a-z]/g, '') + Math.floor(Math.random() * 1e5);
    const id = await sql(`insert into auth.users (email) values ('${handle}@test.dev') returning id`);
    await sql(`insert into public.profiles (id, handle, name, is_student, is_sensei, phase) values ('${id}', '${handle}', '${o.name}', ${o.student ?? false}, ${o.sensei ?? false}, ${o.phase ?? 'null'})`);
    if (o.student) await sql(`insert into public.enrolments (email) values ('${handle}@test.dev')`);
    if (o.role) await sql(`insert into public.meet_roles (user_id, role) values ('${id}', '${o.role}')`);
    return id;
  };
  return { db, rpc: db.rpc, as, sql, member };
}

export const inHours = (h: number) => new Date(Date.now() + h * 3600e3).toISOString();
export const aClass = (over: Record<string, unknown> = {}) => ({ title: 'Alight Motion Advanced', startsAt: inHours(24), durationMin: 90, phase: 2, audience: 'all', ...over });
export const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e as AppError).code ?? String(e));
