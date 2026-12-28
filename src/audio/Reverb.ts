/**
 * Synthetic reverb impulse response: a handful of early reflections followed by
 * a decorrelated stereo noise tail that decays exponentially and gets darker
 * over time (high frequencies die first, like a real room).
 *
 * @param seconds  tail length
 * @param decay    curve steepness (higher = dies away faster)
 * @param bright   0..1: how much top end the tail keeps
 */
export function makeImpulse(ctx: BaseAudioContext, seconds: number, decay: number, bright: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * seconds);
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const x = i / len;
      // One-pole lowpass whose cutoff falls as the tail ages
      const damp = Math.min(0.97, (1 - bright) * 0.5 + x * 0.6);
      lp += (Math.random() * 2 - 1 - lp) * (1 - damp);
      d[i] = lp * Math.pow(1 - x, decay) * 0.5;
    }
    // Early reflections (different per ear for width)
    for (let r = 0; r < 8; r++) {
      const at = Math.floor(rate * (0.006 + Math.random() * 0.05 * Math.min(1, seconds)));
      if (at < len) d[at] += (Math.random() < 0.5 ? -1 : 1) * (0.5 - r * 0.05);
    }
  }
  return buf;
}
