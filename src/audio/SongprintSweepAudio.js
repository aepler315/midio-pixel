import { Role } from '../core/NoteEvent.js';
import { clamp01, lerp } from '../utils/math.js';

const IMPACT_WINDOW_MS = 1200;
const MAX_IMPACTS = 4;
// Heard milliseconds pass through seconds in the sweep. Preserve an exact
// sample or score boundary across that floating-point round trip.
const TIME_EPSILON_MS = 1e-7;

function analysisFrame(ms, rate) {
  const frame = ms * rate / 1000, nearest = Math.round(frame);
  return Math.abs(frame - nearest) < TIME_EPSILON_MS * rate / 1000 ? nearest : frame;
}

// Playback and export both seek this evidence by absolute media time. Offline
// filter-bank RMS preserves rests, including stereo that cancels in a mono mix.
function recordedEnvelope(curves) {
  const bands = curves?.rmsBands;
  if (!bands?.length || !(curves.rateHz > 0) || !bands[0].length) return null;
  const power = new Float32Array(bands[0].length);
  const treble = new Float32Array(power.length);
  let peakPower = 0, peakTreble = 0;
  for (let i = 0; i < power.length; i++) {
    let total = 0, high = 0;
    for (let b = 0; b < bands.length; b++) {
      const p = bands[b][i] ** 2;
      total += p;
      if (b >= 4) high += p;
    }
    power[i] = Math.sqrt(total);
    treble[i] = Math.sqrt(high);
    peakPower = Math.max(peakPower, power[i]);
    peakTreble = Math.max(peakTreble, treble[i]);
  }
  function reference(values) {
    const ordered = values.slice().sort();
    return Math.max(1e-8, ordered[Math.floor(.97 * (ordered.length - 1))], .08 * ordered.at(-1));
  }
  const ceiling = reference(power), brightCeiling = Math.max(reference(treble), .16 * ceiling);
  const attack = new Float32Array(power.length);
  // Each treble sample is consumed once below. Reuse its storage for the
  // slower envelope so the 2D analysis keeps the same peak array count.
  const sustained = treble;
  const gather = 1 - Math.exp(-1 / (curves.rateHz * .65));
  const settle = 1 - Math.exp(-1 / (curves.rateHz * 1.3));
  // A recording can open halfway through a sustained tone. Its first
  // measured level is the baseline for detecting a rise.
  let slow = power[0] / ceiling, brightSlow = treble[0] / brightCeiling;
  const attackGain = 1 - Math.exp(-1 / (curves.rateHz * .02));
  const releaseGain = 1 - Math.exp(-1 / (curves.rateHz * .065));
  let peakAttack = 0;
  for (let i = 0; i < power.length; i++) {
    const rms = power[i] / ceiling, bright = treble[i] / brightCeiling;
    attack[i] = .65 * Math.max(0, rms - 1.1 * slow) + .35 * Math.max(0, bright - 1.15 * brightSlow);
    peakAttack = Math.max(peakAttack, attack[i]);
    slow += (rms > slow ? attackGain : releaseGain) * (rms - slow);
    brightSlow += (bright > brightSlow ? attackGain : releaseGain) * (bright - brightSlow);
    power[i] = rms > .001 ? Math.min(1, rms ** .85) : 0;
    const previous = i ? sustained[i - 1] : 0;
    sustained[i] = previous + (power[i] - previous) * (power[i] > previous ? gather : settle);
  }
  const transientCeiling = reference(attack), decay = Math.exp(-1 / (curves.rateHz * .045));
  // Leave quieter strikes distinguishable even when impulses occupy less
  // than three percent of the track and the percentile falls into silence.
  const impactReference = Math.max(transientCeiling, .65 * peakAttack);
  const rises = [];
  let armed = true;
  for (let i = 0; i < attack.length; i++) {
    const strength = power[i] > .005 ? clamp01(attack[i] / transientCeiling) : 0;
    // A rise crosses once. Its decaying envelope and a held note cannot
    // repeatedly launch waves. A calibrated track still needs audible flux.
    if (armed && strength >= .3 && attack[i] >= .035 && power[i] >= .035) {
      rises.push({ time: i * 1000 / curves.rateHz, strength: clamp01(attack[i] / impactReference) });
      armed = false;
    }
    if (strength < .12 || attack[i] < .015) armed = true;
    attack[i] = power[i] > .005 ? Math.max(strength, i ? attack[i - 1] * decay : 0) : 0;
  }
  const bassReference = Math.max(ceiling, .65 * peakPower);
  return { power, attack, sustained, rises, rate: curves.rateHz, bassReference,
    trebleReference: Math.max(brightCeiling, .65 * peakTreble, .16 * bassReference) };
}

// A falling envelope can ease between samples. A fresh rise starts at its
// measured timestamp: interpolating up to the next frame makes isolated
// kicks light up during the silence immediately before them.
function levelAt(values, frame) {
  const lo = Math.floor(frame);
  const now = values[lo], next = values[Math.min(lo + 1, values.length - 1)];
  return lerp(now, Math.min(now, next), frame - lo);
}

// Equal-time chords become one physical accent. Midio adds synthetic pad
// events at estimated bar boundaries; those carry no observed attack.
function measuredOnsets(timeline, curves, envelope) {
  const onsets = [];
  for (const e of timeline ?? []) {
    if (!Number.isFinite(e.tMs) || !(e.vel > 0) || e.pitchProvenance === 'synthetic'
      || (e.src !== 'midi' && e.role === Role.PAD)) continue;
    if (envelope) {
      const frame = analysisFrame(e.tMs, envelope.rate);
      if (frame < 0 || frame >= envelope.power.length || levelAt(envelope.power, frame) <= .005) continue;
    } else if (e.src === 'audio' && curves?.globalEnergy?.(e.tMs) <= .005) continue;
    const previous = onsets.at(-1);
    if (previous?.time === e.tMs) previous.strength = Math.max(previous.strength, e.vel);
    else onsets.push({ time: e.tMs, strength: e.vel });
  }
  return onsets;
}

// The filter-bank rise and the note detector can report the same recorded
// accent a few analysis frames apart. Keep its first observed timestamp.
function mergeImpacts(onsets, rises) {
  if (!rises?.length) return onsets;
  if (!onsets.length) return rises;
  const merged = [];
  let a = 0, b = 0;
  while (a < onsets.length && b < rises.length) {
    const note = onsets[a], rise = rises[b], noteFirst = note.time <= rise.time;
    const first = noteFirst ? note : rise, other = noteFirst ? rise : note;
    const following = noteFirst ? onsets[a + 1] : rises[b + 1];
    const gap = other.time - first.time;
    // Each detector may match the other once. If a following strike from
    // the same detector is closer, leave this earlier strike independent.
    if (gap < 70 && (!following || gap <= Math.abs(following.time - other.time))) {
      merged.push(gap === 0 && other.strength > first.strength ? other : first);
      a++; b++;
    } else {
      merged.push(first);
      if (noteFirst) a++; else b++;
    }
  }
  while (a < onsets.length) merged.push(onsets[a++]);
  while (b < rises.length) merged.push(rises[b++]);
  return merged;
}

function lastOnsetAt(onsets, ms) {
  let lo = 0, hi = onsets.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (onsets[mid].time <= ms + TIME_EPSILON_MS) lo = mid + 1; else hi = mid;
  }
  return lo - 1;
}

function recentAttack(onsets, ms, windowMs = 180) {
  let strength = 0;
  for (let i = lastOnsetAt(onsets, ms); i >= 0 && onsets[i].time >= ms - windowMs; i--) {
    strength = Math.max(strength, onsets[i].strength * Math.exp(-Math.max(0, ms - onsets[i].time) / 55));
  }
  return strength;
}

function sampleImpacts(out, impacts, ms) {
  let count = 0;
  for (let i = lastOnsetAt(impacts, ms); i >= 0 && count < MAX_IMPACTS; i--) {
    const age = Math.max(0, ms - impacts[i].time);
    if (age >= IMPACT_WINDOW_MS - TIME_EPSILON_MS) break;
    const mark = out[count] ??= {};
    mark.ageSec = age / 1000;
    mark.strength = clamp01(impacts[i].strength);
    count++;
  }
  out.length = count;
}

function bandAmplitude(bands, from, to, frame, reference) {
  let power = 0;
  for (let b = from; b < Math.min(to, bands.length); b++) {
    const band = bands[b];
    if (band && frame < band.length) power += levelAt(band, frame) ** 2;
  }
  return clamp01(Math.sqrt(power) / reference);
}

function localPhaseAt(segments, ms) {
  let lo = 0, hi = segments.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (segments[mid].tMs <= ms) lo = mid + 1; else hi = mid;
  }
  return segments[lo - 1];
}

export function createSweepAudio(sim, descriptor) {
  const curves = sim.energyCurves;
  const envelope = recordedEnvelope(curves);
  const onsets = measuredOnsets(sim.conductor?.timeline, curves, envelope);
  const impacts = mergeImpacts(onsets, envelope?.rises);
  const bands = envelope ? curves.rmsBands : curves?.bands;
  const authored = !envelope && sim.conductor?.timeline?.some(event => event.src === 'midi');
  const through = sim.biomes?.analyzedThroughMs ?? Infinity;
  const metadata = sim.conductor?.beatMetadata;
  // The app's transport integrates local tempo. Audio analysis can also
  // measure a local phase anchor, so a tempo change needn't accumulate drift.
  const anchors = (metadata?.localTempo ?? []).map(segment => {
    const beat = Number.isFinite(segment.firstBeatMs) ? sim.songBeat?.snapshotAt(segment.firstBeatMs) : null;
    const position = beat ? beat.beatIndex + beat.phase01 : 0;
    return { tMs: segment.tMs, confidence: segment.phaseConfidence,
      correction: Number.isFinite(segment.phaseConfidence) ? Math.round(position) - position : 0 };
  });
  return (out, ms, withinPrint, slice) => {
    out.attack = 0; out.energy = 0; out.audible = 0; out.sustained = 0;
    out.beatPosition = null; out.beatConfidence = 0; out.bass = 0; out.treble = 0;
    out.impacts ??= [];
    if (ms > through || !(ms >= 0)) { out.impacts.length = 0; return; }
    sampleImpacts(out.impacts, impacts, ms);
    const beat = sim.songBeat?.snapshotAt(ms);
    const anchor = localPhaseAt(anchors, ms);
    const confidence = Math.min(beat?.confidence ?? 0, anchor?.confidence ?? metadata?.phaseConfidence ?? 1);
    if (!beat?.freeTime && confidence >= .25 && Number.isFinite(beat.beatIndex + beat.phase01)) {
      out.beatPosition = beat.beatIndex + beat.phase01 + (anchor?.correction ?? 0);
      out.beatConfidence = confidence;
    }
    let onset = 0;
    if (envelope) {
      const frame = analysisFrame(ms, envelope.rate);
      if (frame >= envelope.power.length) return;
      out.energy = levelAt(envelope.power, frame);
      out.sustained = levelAt(envelope.sustained, frame);
      onset = levelAt(envelope.attack, frame);
    } else if (curves) {
      // MIDI and old caches can have calibrated band activity only.
      out.energy = clamp01(curves.globalEnergy?.(ms) ?? curves.globalEnergyNorm?.(ms));
      // MIDI curves already have an envelope. Average causal positions so a
      // single note can catch a seam without jerking the whole print sideways.
      for (let i = 0; i < 8; i++) {
        const at = ms - i * 160;
        if (at < 0) continue;
        const raw = curves.globalEnergy?.(at);
        if (raw <= .005) continue;
        const relative = clamp01(curves.globalEnergyNorm?.(at) ?? raw);
        out.sustained += lerp(raw ?? relative, relative, .7) / 8;
      }
    } else if (withinPrint && descriptor.version === 2) {
      out.energy = clamp01(10 ** (descriptor.tone[slice * 3 + 2] / 20));
      out.sustained = out.energy;
    }
    // A MIDI attack is scored at its exact timestamp. Its synthesized
    // activity curve can still be zero until the following envelope frame.
    if (authored && out.energy <= .005)
      out.energy = .18 * recentAttack(onsets, ms, 1000 / (curves?.rateHz || 50));
    if (out.energy <= .005) return;
    if (bands && curves.rateHz > 0) {
      const frame = analysisFrame(ms, curves.rateHz);
      out.bass = bandAmplitude(bands, 0, 2, frame, envelope?.bassReference ?? 1);
      out.treble = bandAmplitude(bands, 4, 7, frame, envelope?.trebleReference ?? 1);
    }
    out.audible = clamp01(out.energy / .18);
    out.attack = out.audible * Math.max(onset, recentAttack(onsets, ms));
  };
}
