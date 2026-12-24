import { AppError } from './errors';

/* Checks what a browser sends before it goes anywhere. The database has its
   own limits as well; these give a clear answer early and drop unknown fields. */
export type Raw = Record<string, unknown>;
const bad = (why: string): never => {
  throw new AppError('bad_input', why);
};
export const str = (v: unknown, max: number, min = 0): string => {
  const s = typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : bad('text expected');
  return s.length < min || s.length > max ? bad(`text must be ${min} to ${max} long`) : s;
};
export const uuid = (v: unknown): string => (typeof v === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v) ? v : bad('id expected'));
export const optional = <T>(v: unknown, f: (v: unknown) => T): T | null => (v === undefined || v === null || v === '' ? null : f(v));
export const int = (v: unknown, min: number, max: number): number => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max ? n : bad(`whole number from ${min} to ${max} expected`);
};
export const bool = (v: unknown): boolean => (typeof v === 'boolean' ? v : bad('true or false expected'));
export const oneOf = <T extends string>(v: unknown, ...all: T[]): T => (all.includes(v as T) ? (v as T) : bad(`one of ${all.join(', ')} expected`));
export const list = <T>(v: unknown, max: number, f: (v: unknown) => T): T[] => (v === undefined ? [] : Array.isArray(v) && v.length <= max ? v.map(f) : bad(`list of up to ${max} expected`));
export const date = (v: unknown): string => {
  const d = new Date(typeof v === 'string' ? v : NaN);
  return Number.isNaN(d.getTime()) ? bad('date expected') : d.toISOString();
};
export const email = (v: unknown): string => {
  const s = str(v, 200).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : bad('email expected');
};
/** http(s) only, so a saved link can never run script */
export const link = (v: unknown): string => {
  const s = str(v, 500, 1);
  try {
    const u = new URL(s);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {}
  return bad('web address expected');
};

export const classInput = (b: Raw) => ({
  title: str(b.title, 120, 3),
  description: str(b.description, 4000),
  instructorId: optional(b.instructorId, uuid),
  startsAt: date(b.startsAt),
  durationMin: int(b.durationMin, 10, 480),
  phase: optional(b.phase, (v) => int(v, 1, 4)),
  lessonId: optional(b.lessonId, uuid),
  audience: oneOf(b.audience, 'all', 'phases', 'selected'),
  audiencePhases: list(b.audiencePhases, 4, (v) => int(v, 1, 4)),
  students: list(b.students, 500, uuid),
  waitingRoom: bool(b.waitingRoom),
  guestsAllowed: bool(b.guestsAllowed),
  recordingEnabled: bool(b.recordingEnabled),
  objectives: list(b.objectives, 12, (v) => str(v, 200, 1)),
  resources: list(b.resources, 20, (v) => ({ title: str((v as Raw)?.title, 120, 1), url: link((v as Raw)?.url) })),
});
export const mediaInput = (b: unknown) => {
  const out: Partial<Record<'mic' | 'cam' | 'screen', boolean>> = {};
  for (const k of ['mic', 'cam', 'screen'] as const) if ((b as Raw)?.[k] !== undefined) out[k] = bool((b as Raw)[k]);
  return Object.keys(out).length ? out : bad('nothing to change');
};
