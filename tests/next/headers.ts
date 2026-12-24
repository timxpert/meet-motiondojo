/* Just enough of next/headers for tests: a cookie jar per request */
import { AsyncLocalStorage } from 'node:async_hooks';

export class Jar {
  readonly all = new Map<string, string>();
  get(name: string) { const value = this.all.get(name); return value === undefined ? undefined : { name, value }; }
  set(name: string, value: string, _options?: object) { this.all.set(name, value); }
  delete(name: string) { this.all.delete(name); }
}
export const scope = new AsyncLocalStorage<Jar>();
export async function cookies() {
  const jar = scope.getStore();
  if (!jar) throw new Error('cookies() outside a request');
  return jar;
}
