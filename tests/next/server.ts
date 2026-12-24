/* after(): keeps the work so a test can wait for it with settle() */
let running: Promise<unknown>[] = [];
export function after(job: () => Promise<unknown>) { running.push(job()); }
export async function settle() { while (running.length) { const r = running; running = []; await Promise.all(r); } }
