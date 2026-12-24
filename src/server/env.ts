import { AppError } from './errors';

/** A required secret. Missing ones read as "not set up", and the name goes to the log only. */
export function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new AppError('setup', `${name} is not set`);
  return v;
}
export const appUrl = () => (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
