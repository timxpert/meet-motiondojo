/** Black Belt in Motion Design, in order (joinmotiondojo: src/data/blackbelt.ts) */
export const PHASES = ['Foundations', 'Alight Motion mastery', 'Creative execution', 'Portfolio & mastery'];
export const phaseName = (n: number | null) => (n ? `Phase ${n}: ${PHASES[n - 1]}` : 'Not tied to a phase');

export const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
export function duration(seconds: number) {
  const m = Math.round(seconds / 60);
  if (seconds > 0 && m < 1) return 'under a minute';
  const h = Math.floor(m / 60);
  return h ? `${h} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
}
/** 1:02:05, for video lengths */
export function clock(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const rest = [Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60].map((n) => String(n).padStart(2, '0')).join(':');
  return h ? `${h}:${rest}` : rest.replace(/^0/, '');
}
export function bytes(n: number) {
  const gb = n / 1e9;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return n > 0 && n < 1e6 ? 'under 1 MB' : `${Math.round(n / 1e6)} MB`;
}
