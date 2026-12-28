export type Cut = { seconds: number; frozen: number; behind: boolean };

/** Notices when someone drops out of class, and whether their phone froze the page (its clock stopped) or only the
 *  connection went. Call `tick` every second. Told once, after they've been back for 10 seconds. */
export function cutWatch(report: (c: Cut) => void) {
  let before = 0;
  let from = 0; // when it began
  let back = 0;
  let frozen = 0;
  let behind = false;
  let lastBehind = false; // at the last tick: the phone wakes the page as they come back
  let wasBehind = false;
  return {
    behind: (is: boolean) => void (behind = is),
    tick(connected: boolean, now: number) {
      const gap = before ? now - before : 0;
      before = now;
      if (gap > 10_000) {
        frozen += gap;
        from ||= now - gap;
        wasBehind ||= lastBehind;
        back = 0;
      }
      lastBehind = behind;
      if (!connected) {
        from ||= now;
        wasBehind ||= behind;
        back = 0;
      }
      if (!from || !connected) return;
      back ||= now;
      if (now - back < 10_000) return;
      const seconds = Math.round((back - from) / 1000);
      if (seconds >= 5) report({ seconds, frozen: Math.round(frozen / 1000), behind: wasBehind });
      from = back = frozen = 0;
      wasBehind = false;
    },
  };
}
