import { after } from 'next/server';
import { deliver } from './deliver';

/** Runs after the answer has been sent, so nobody waits for it. Failures are
 *  logged; anything unfinished is picked up by the timer (/api/cron). */
export function later(name: string, job: () => Promise<unknown>) {
  after(async () => {
    try {
      await job();
    } catch (e) {
      console.error(`[meet] ${name}:`, (e as Error).message, (e as { detail?: string }).detail ?? '');
    }
  });
}
export const sendAlerts = () => later('alerts', () => deliver(20_000));
