import crypto from 'node:crypto';
import { AppError } from './errors';

/** A required setting. Missing ones read as "not set up", and the name goes to the log only. */
export function need(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new AppError('setup', `${name} is not set`);
  return v;
}

/** Vercel says what the site's main address is, so APP_URL is only for running somewhere else */
export function appUrl(): string {
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return (process.env.APP_URL?.trim() || (vercel ? `https://${vercel}` : 'http://localhost:3000')).replace(/\/$/, '');
}

/** Meet's own secrets, one per purpose, worked out from the Supabase key so nobody
 *  has to make them up. Changing that key signs everyone out and nothing worse. */
export const secretFor = (purpose: string) => crypto.createHmac('sha256', need('SUPABASE_SERVICE_ROLE_KEY')).update(`meet:${purpose}`).digest('hex');
