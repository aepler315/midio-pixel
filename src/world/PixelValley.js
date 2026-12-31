import { clamp01, lerp, smoothstep, hashSeed } from '../utils/math.js';
import { outlineDistance, songprintOutline } from './terrain/SongprintTerrain.js';
import { viewSkylines, massifSkylines } from './terrain/songprintSkylines.js';

const entries = Object.entries(massifSkylines);
const views = Object.values(viewSkylines);

// One horizontal coordinate per place. A return can light up a crest still
// on screen. Never scroll backwards or teleport to a second copy.
const SPEED = 1.65;
const SEPARATION = 176;
export function planPixelValley(print, seed = 0, defaultSeed = seed) {
  const song = songprintOutline(print);
  // Normal plays share a musical identity across recordings. Only explicit
  // replay variations change the foreground, sky and supporting peaks.
  const variation = seed ^ defaultSeed;
  const identity = song ? (hashSeed(song.map(v => Math.round(24 * v)).join(',')) ^ variation) >>> 0 : seed;
  const distance = ({ outline }) => song ? outlineDistance(song, outline) : 0;
  const rank = entries.map(([id, scan]) => ({ id, outline: scan.outline, error: distance(scan) }))
    .sort((a, b) => a.error - b.error);
  const horizon = views.slice().sort((a, b) => distance(a) - distance(b));
  const pairs = [];
  for (const family of print?.phraseFamilies?.families ?? []) {
    for (let i = 1; i < family.occurrences.length; i++) {
      const first = family.occurrences[i - 1], last = family.occurrences[i];
      const strength = Math.min(first.strength, last.strength);
      if (strength < .6 || (last.timeMs - first.timeMs) * SPEED > 110000) continue;
      pairs.push({ first: first.timeMs / 1000, last: last.timeMs / 1000, strength, family });
    }
  }
  const landmarks = [];
  for (const pair of pairs.sort((a, b) => b.strength - a.strength)) {
    const center = pair.last * SPEED + 155;
    if (landmarks.some(other => Math.abs(other.center - center) < SEPARATION * .8)) continue;
    const scan = rank[Math.round(pair.family.landmark01 * 7)];
    landmarks.push({ center, scan, ...pair });
  }
  const peaks = new Map();
  function visible(seconds) {
    const left = seconds * SPEED;
    const result = [];
    // A centre can move beyond the edge while its shoulder is still visible.
    const start = Math.floor((left - 206 - 159) / SEPARATION);
    for (let i = start; i < start + 6; i++) {
      const center = i * SEPARATION + 206;
      if (landmarks.some(other => Math.abs(other.center - center) < SEPARATION * .78)) continue;
      if (!peaks.has(i)) {
        const index = ((identity + i * 19) >>> 0) % (song ? 12 : rank.length);
        peaks.set(i, { center, scan: rank[index] });
      }
      result.push(peaks.get(i));
    }
    for (const item of landmarks) if (Math.abs(item.center - left - 160) < 340) result.push(item);
    return result.map(item => {
      const glint = item.family ? Math.max(0,
        1 - Math.min(Math.abs(seconds - item.first), Math.abs(seconds - item.last)) / 5) : 0;
      return { ...item, x: item.center - left, glint: smoothstep(0, 1, glint) };
    });
  }
  return { identity, horizon: horizon[song ? 0 : (identity >>> 0) % horizon.length].outline, visible };
}

// The ridge line reaches full height before the closing measures.
export function valleyRise(ms = 0, duration = 1) {
  return smoothstep(0, .92, clamp01(ms / Math.max(1, duration)));
}

export function relativeHeight(profile, index) {
  const k = Math.max(0, Math.min(14, Math.floor(index)));
  return lerp(profile[k], profile[k + 1], clamp01(index - k)) / 255;
}
