import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppError } from './errors';

/* The database, as the server sees it: call a meet_ function by name. All
   reads and writes go through those functions (supabase/meet.sql), because
   that is where the permission checks are. */
export interface Db {
  rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T>;
}

let client: SupabaseClient | null = null;
export function supabaseAdmin(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new AppError('setup', 'Supabase keys are missing');
  return (client ??= createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }));
}

export const supabaseDb: Db = {
  async rpc<T>(fn: string, args: Record<string, unknown> = {}) {
    const { data, error } = await supabaseAdmin().rpc(fn, args);
    if (error) throw AppError.fromDb(error.message);
    return data as T;
  },
};
