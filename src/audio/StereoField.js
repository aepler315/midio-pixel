import { clamp01, lerp, smoothstep } from '../utils/math.js';

// Use the actual mix on every decode, including a cache hit. Two recordings
// can have matching fingerprints and global width but different local pans.
// 10 Hz, two floats per step, no retained PCM. The input is limited to 20 min.
const STEP_MS = 100;
export function buildStereoField(buffer) {
  if (buffer.numberOfChannels !== 2) return null;
  const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
  const step = buffer.sampleRate * STEP_MS / 1000;
  const n = Math.floor(buffer.length / step);
  const balance = new Float32Array(n + 1), width = new Float32Array(n + 1);
  const glide = 1 - Math.exp(-STEP_MS / 300);
  for (let f = 1; f <= n; f++) {
    const start = Math.round((f - 1) * step), end = Math.round(f * step);
    const count = Math.min(256, end - start);
    let ll = 0, rr = 0, lr = 0;
    // One sample per stratum, staggered to avoid locking to a periodic tone.
    for (let k = 0; k < count; k++) {
      const fraction = (k * .61803398875) % 1;
      const i = start + Math.floor((k + fraction) * (end - start) / count);
      const l = Number.isFinite(left[i]) ? left[i] : 0;
      const r = Number.isFinite(right[i]) ? right[i] : 0;
      ll += l * l; rr += r * r; lr += l * r;
    }
    const l = Math.sqrt(ll / count), r = Math.sqrt(rr / count);
    const gate = smoothstep(.0001, .001, Math.max(l, r));
    const pan = l + r > 0 ? (r - l) / (l + r) : 0;
    // neon-visualize A/E: signed RMS balance. B/C/D: channel correlation.
    // After gain matching, the smaller mid/side power share is (1-|rho|)/2.
    // A panned or polarity-reversed copy is still one coherent sound.
    const coherence = ll && rr ? clamp01(Math.abs(lr) / Math.sqrt(ll * rr)) : 1;
    const spread = Math.sqrt(1 - coherence) * (1 - Math.abs(pan));
    balance[f] = lerp(balance[f - 1], gate * pan, glide);
    width[f] = lerp(width[f - 1], gate * spread, glide);
  }
  return { balance, width };
}

export function stereoFieldAt(field, timeMs) {
  if (!field || !Number.isFinite(timeMs)) return { balance: 0, width: 0 };
  // Interpolate between completed windows only. A seek must never bring a
  // rapid channel change forward into the preceding rest.
  const frame = Math.max(0, timeMs / STEP_MS - 1);
  const prev = Math.min(field.balance.length - 1, Math.floor(frame)), next = Math.min(field.balance.length - 1, prev + 1);
  const read = lane => lerp(lane[prev], lane[next], frame - prev);
  return { balance: read(field.balance), width: read(field.width) };
}
