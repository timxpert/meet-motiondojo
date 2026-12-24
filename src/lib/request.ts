/** Calls Meet's own API from the browser. Throws an Error whose message can be shown. */
export class RequestError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}
export async function api<T = unknown>(path: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET', body?: unknown): Promise<T> {
  let res: Response;
  try {
    const raw = body instanceof Blob;
    res = await fetch(`/api/${path}`, { method, headers: body === undefined ? undefined : { 'Content-Type': raw ? body.type : 'application/json' }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  } catch {
    throw new RequestError('offline', 'You’re offline. Check your connection and try again.');
  }
  const out = (await res.json().catch(() => null)) as (T & { error?: string; message?: string }) | null;
  if (!res.ok) throw new RequestError(out?.error ?? 'unknown', out?.message ?? 'Something went wrong. Try again in a minute.');
  return out as T;
}
