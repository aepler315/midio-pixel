import { SongprintReducer } from '../../audio/SongprintReducer.js';
import { analyzeSongprintPCM } from '../../audio/Songprint.js';
import { growthField } from '../../render/SongprintFable.js';
import { createSongprintSweep } from '../../render/SongprintSweep.js';

const TAU = 2 * Math.PI;
const clip = x => Math.min(1, Math.max(0, x));
const round = x => Math.round(x * 1e6) / 1e6;

function songprint(channels, rate) {
  const len = channels[0].length;
  const read = fable => {
    const r = new SongprintReducer(rate, len, channels.length, { fable });
    const block = 65536;
    do {
      const source = r.singleChannel === null ? channels : [channels[r.singleChannel]];
      for (let i = 0; i < len; i += block) r.push(source.map(plane => plane.subarray(i, i + block)));
    } while (!r.finished);
    return r;
  };
  const broad = read(false), full = read(true);
  return analyzeSongprintPCM(broad.output, { phrases: true, fable: true, fableInput: full });
}

// The date of a phrase is the centre of a twelve-second window. Locate
// the actual instrumental pickup inside that window at five-ms resolution.
// Measure stereo power before averaging, so out-of-phase attacks survive.
function attacksIn(channels, rate) {
  const hop = Math.max(1, Math.round(.005 * rate));
  const frames = Math.ceil(channels[0].length / hop);
  const power = new Float32Array(frames), edge = new Float32Array(frames);
  for (const plane of channels) {
    let last = plane[0];
    for (let f = 0; f < frames; f++) {
      const end = Math.min(plane.length, (f + 1) * hop);
      let low = 0, high = 0;
      for (let i = f * hop; i < end; i++) {
        const sample = plane[i];
        low += sample * sample;
        high += (sample - last) ** 2;
        last = sample;
      }
      power[f] += low;
      edge[f] += high;
    }
  }
  const divisor = hop * channels.length;
  let powerPeak = 0, edgePeak = 0;
  for (let f = 0; f < frames; f++) {
    power[f] = Math.sqrt(power[f] / divisor);
    edge[f] = Math.sqrt(edge[f] / divisor);
    powerPeak = Math.max(powerPeak, power[f]);
    edgePeak = Math.max(edgePeak, edge[f]);
  }
  if (powerPeak < .00003 || !frames) return [];
  const flux = new Float32Array(frames);
  let lowFloor = power[0], highFloor = edge[0];
  for (let f = 0; f < frames; f++) {
    const low = Math.max(0, power[f] - 1.15 * lowFloor) / powerPeak;
    const high = Math.max(0, edge[f] - 1.15 * highFloor) / Math.max(.04 * powerPeak, edgePeak);
    flux[f] = .27 * low + .73 * high;
    lowFloor += .18 * (power[f] - lowFloor);
    highFloor += .18 * (edge[f] - highFloor);
  }
  const hits = [];
  for (let i = 1; i < frames - 1; i++) {
    if (flux[i] < .052) continue;
    let local = true;
    for (let j = Math.max(0, i - 7); j < Math.min(frames, i + 8); j++) {
      if (flux[j] > flux[i] || (j < i && flux[j] === flux[i])) { local = false; break; }
    }
    if (!local) continue;
    // Move a flux maximum back to the rising edge of the very same attack.
    let start = i;
    while (start > i - 4 && start > 0 && flux[start - 1] >= .18 * flux[i]) start--;
    hits.push({ time: round(start * hop / rate), strength: round(flux[i]),
      brightness: round(edge[i] / Math.max(.0001, power[i])), level: round(power[i]) });
  }
  return hits;
}

function anchorsIn(occurrences, hits) {
  const anchors = occurrences.slice(0, 3).map(o => o.timeMs / 1000);
  const windows = anchors.map(center => hits.filter(hit => hit.time >= center - 6.15 && hit.time <= center + 6));
  let best = null, bestWeight = 0;
  for (const first of windows[0]) {
    const offset = first.time - anchors[0];
    let score = first.strength, group = [first];
    for (let i = 1; i < windows.length; i++) {
      let weight = 0, match;
      for (const hit of windows[i]) {
        const error = Math.abs(hit.time - anchors[i] - offset);
        if (error > .52) continue;
        const shade = Math.abs(Math.log((hit.brightness + .02) / (first.brightness + .02)));
        const rank = hit.strength * Math.exp(-4 * error - 1.4 * shade);
        if (rank > weight) { match = hit; weight = rank; }
      }
      if (!match) break;
      group.push(match);
      score += weight;
    }
    if (group.length !== anchors.length) continue;
    const weakest = Math.min(...group.map(hit => hit.strength));
    const earlier = 1 - .22 * clip((offset + 6) / 12);
    const weight = earlier * (score / group.length + weakest) * .5;
    if (weight > bestWeight) { bestWeight = weight; best = group; }
  }
  return best;
}

/**
 * Construct a finite score from decoded channels. The portable result can
 * play without analysis at runtime. Seeking needs no stored simulation.
 */
export function buildTowerScore({ channels, sampleRate }) {
  if (!(sampleRate > 0) || !channels?.[0]?.length || channels.some(p => p.length !== channels[0].length))
    throw new Error('The study needs decoded audio channels of equal length.');
  const duration = channels[0].length / sampleRate;
  const print = songprint(channels, sampleRate);
  const hits = attacksIn(channels, sampleRate);
  const families = [...(print?.phraseFamilies?.families ?? [])];
  const confidence = family => Math.min(...family.occurrences.slice(0, 3).map(o => o.strength));
  families.sort((a, b) => Math.min(3, b.occurrences.length) - Math.min(3, a.occurrences.length)
      || confidence(b) - confidence(a));
  let anchors = [], family = null;
  for (const candidate of families) {
    const matches = anchorsIn(candidate.occurrences, hits);
    if (!matches) continue;
    anchors = matches; family = candidate; break;
  }
  if (!anchors.length && hits.length) {
    const strongest = hits.reduce((m, hit) => Math.max(m, hit.strength), 0);
    anchors = [hits.find(hit => hit.strength >= .5 * strongest)];
  }
  const descriptor = print?.fable;
  const sweep = descriptor && createSongprintSweep(descriptor, growthField(descriptor, { rays: 180 }), { durationMs: duration * 1000 });
  const bays = ['near', 'far', 'outside'];
  const events = [];
  for (const [i, hit] of anchors.entries()) {
    const scan = sweep?.(hit.time, { withAudio: false });
    const row = scan?.rows[Math.min(scan.rows.length - 1, Math.floor(scan.activeIndex))];
    const gap = row?.gap ?? 1;
    // A wider crossing gives the borrowed ridge a longer excursion. The
    // third occurrence registers to precisely the original displacement.
    const amount = i === 2 ? events[0].amount : .66 + .34 * gap / (.6 + gap);
    const rise = i === 2 ? .17 + .14 * (1 - clip(hit.strength)) : .052 + .048 * (1 - clip(hit.strength));
    events.push({ time: hit.time, bay: bays[i], amount: round(amount), rise: round(rise),
      gap: round(gap), phase: round(scan?.phase ?? TAU * hit.time / duration), strength: hit.strength });
  }
  return { version: 1, duration, events, analysis: {
    fableSlices: descriptor?.slices ?? 0, detectedAttacks: hits.length,
    phraseCenters: (family?.occurrences.slice(0, 3) ?? []).map(o => round(o.timeMs / 1000)),
    phraseMatch: (family?.occurrences.slice(0, 3) ?? []).map(o => round(o.strength)),
  } };
}

export function sampleTower(score, seconds) {
  const t = Math.max(0, Math.min(score.duration, Number.isFinite(seconds) ? seconds : 0));
  const state = { near: 0, far: 0, outside: 0, phase: TAU * t / score.duration };
  for (const { time, bay, rise, amount } of score.events) {
    if (t < time) break;
    const f = clip((t - time) / rise);
    state[bay] = amount * f * f * (3 - 2 * f);
  }
  return state;
}
