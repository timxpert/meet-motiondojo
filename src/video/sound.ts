type Now = { mic: 'off' | 'working' | 'silent'; weak: boolean };

/** Looks after the voice. Android can take the microphone away for a moment (a call, a recorder) without
 *  the room noticing: the class just hears nothing until it's started again. */
export function soundWatch({ restartMic, report }: { restartMic: () => void; report: (what: 'microphone' | 'connection') => void }) {
  let silentAt: number | null = null;
  let weakAt: number | null = null;
  let restarted = -Infinity;
  let said = -Infinity;
  return ({ mic, weak }: Now, now = Date.now()) => {
    silentAt = mic === 'silent' ? (silentAt ?? now) : null;
    if (silentAt !== null && now - silentAt >= 3000 && now - restarted >= 10_000) {
      restarted = now;
      restartMic();
      report('microphone');
    }
    weakAt = weak ? (weakAt ?? now) : null;
    if (weakAt !== null && now - weakAt >= 4000 && now - said >= 60_000) {
      said = now;
      report('connection');
    }
  };
}
