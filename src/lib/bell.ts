const AGAIN = 15_000;

/** Decides when to ring: for each new person asking to join, then every 15 seconds while anyone is unanswered */
export function doorbell(ring: () => void) {
  let known = new Set<string>();
  let last = 0;
  return (waiting: string[], now = Date.now()) => {
    if (waiting.some((id) => !known.has(id)) || (waiting.length && now - last >= AGAIN)) {
      last = now;
      ring();
    }
    known = new Set(waiting);
  };
}

let sound: AudioContext | undefined;
/** Two soft notes, made here so there's no file to load */
export function chime() {
  sound ??= new AudioContext();
  void sound.resume();
  [[784, 0], [1047, 0.16]].forEach(([pitch, wait]) => {
    const at = sound!.currentTime + wait;
    const note = sound!.createOscillator();
    const volume = sound!.createGain();
    note.frequency.value = pitch;
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(0.35, at + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.7);
    note.connect(volume).connect(sound!.destination);
    note.start(at);
    note.stop(at + 0.75);
  });
}
