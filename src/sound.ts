/** Web Audio beeps (port of Opener beep/beepEnd). Failures are ignored: sound is optional. */
function tones(freqs: number[], step: number, type: OscillatorType, vol: number, len: number) {
  try {
    const c = new AudioContext();
    freqs.forEach((f, i) => {
      const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + i * step;
      o.type = type; o.frequency.value = f; o.connect(g); g.connect(c.destination);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(Math.max(0.0001, vol), t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + len);
      o.start(t); o.stop(t + len);
    });
  } catch { /* no audio device */ }
}
export const beep = (vol: number) => tones([880, 880], 0.35, "sine", vol, 0.25);
export const beepEnd = (vol: number) => tones([600, 900, 750, 1100], 0.3, "square", vol, 0.28);

/** Alarm: beeps now, then every 20 s up to 3 times, until muted. */
export function startAlarm(vol: number): () => void {
  beepEnd(vol);
  let n = 1;
  const iv = setInterval(() => { if (n >= 3) return clearInterval(iv); beepEnd(vol); n++; }, 20000);
  return () => clearInterval(iv);
}
