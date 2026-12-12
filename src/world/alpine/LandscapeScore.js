// A song's phrase, camera and weather decisions share one heard-time score.
// Nothing here advances on draw, dispatches notes or owns graphics resources.
import { rangeCameraMoveAt, FINALE_MS } from './RangeCamera.js';
import { compileSongprintReveal, songprintEstablishAt } from './SongprintReveal.js';
import { compileSongprintOrbitScore } from './SongprintOrbitScore.js';
import { compileSongprintWeather, songprintWeatherAt } from './SongprintAtmosphere.js';
import { compileLandRise, compileStageRise } from './LandRise.js';
import { compileCinematicPulse } from './CinematicPulse.js';
import { cloudSeaFor } from './CloudSea.js';
import { compileDualSummitsPerformance } from './DualSummitsPerformance.js';
import { compileDualSummitsMusic } from './DualSummitsMusic.js';
import { lastAudibleMs, sectionTrust } from './EffectsMusic.js';
import { formLabelled } from '../terrain/SectionRoles.js';
import { compileLensCues, lensFromCues, revealLensFromCues, REVEAL_GATHER_MS, LENS_MIN_GAP_MS } from '../../render/CameraLens.js';
import { settingValue } from '../../config/appSettings.js';

const unit = x => Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0;
const ease = x => { const t = unit(x); return t * t * (3 - 2 * t); };
const mean = (read, start, end) => {
  let sum = 0, count = 0;
  for (let t = start; t < end; t += 250) { sum += unit(read(t)); count++; }
  return sum / Math.max(1, count);
};

/**
 * Diagnostic `?rangeRise=<0..1>`: hold the land at one height for review
 * captures (song range composition, Phase 1). Absent or invalid means the
 * music decides, as always. Evidence taken with it is not production playback.
 */
export function riseOverrideFrom(search) {
  return settingValue('rangeRise', search);
}

/**
 * `stage` ({ slots: [{ slotId, row }], principal }) is a composed home
 * stage's slots (song range composition, Phase 4): each slot then rises on
 * its own schedule (compileStageRise), states carry `slotRise01`
 * (slotId -> rise01), and `rise01` is their mean, so catalog views in other
 * chapters rise at the song's average pace. `wholeSong` is false while the
 * sections come from the opening analysis alone.
 */
export function compileLandscapeScore({ energyCurves, sections = [], timeline = [], durationMs = 0,
  seed = 0, previous = null, committedThroughMs = -1, riseOverride = riseOverrideFrom(), stage = null, wholeSong = true,
  signature = null, signatureHistory = null, songprint = null, songprintAdmittedMs = 0,
  songprintAtmosphere = false, songprintWeatherPrint = songprint, songprintWeatherAdmittedMs = songprintAdmittedMs } = {}) {
  const duration = Math.max(0, Number(durationMs) || 0);
  const signatureScore = signature?.id === 'dual-summits' ? compileDualSummitsPerformance({ durationMs: duration,
    energyCurves, sections, previous: previous?.signatureScore || signatureHistory,
    music: compileDualSummitsMusic({ signature: signature.id, durationMs: duration,
      sourceSha256: signature.sourceSha256, energyCurves }) }) : null;
  const read = energyCurves?.globalEnergyNorm?.bind(energyCurves) || energyCurves?.globalEnergy?.bind(energyCurves) || (() => 0);
  const trusted = sections.filter(s => sectionTrust(s) > 0
    && Number.isFinite(s.startMs) && Number.isFinite(s.endMs) && s.endMs > s.startMs);
  const phrases = Object.freeze(trusted.map((s, i) => Object.freeze({
    startMs: Math.max(0, s.startMs), endMs: Math.min(duration, s.endMs),
    motifId: String(s.motifId ?? s.label ?? s.role ?? `phrase:${i}`),
    role: s.role || s.kind || null, relEnergy01: mean(read, s.startMs, Math.min(duration, s.endMs)),
  })));
  let low = 1, high = 0;
  for (let t = 0; t < duration; t += 500) { const e = unit(read(t)); low = Math.min(low, e); high = Math.max(high, e); }
  const attacks = timeline.filter(e => Number.isFinite(e.tMs) && (e.role === 'RHYTHM' || e.channel === 9)
    && [35, 36, 38, 40, 49, 52, 55, 57].includes(e.pitch) && unit(e.vel ?? e.velocity) >= .45);
  const dynamic = high - low >= .12 || attacks.length >= Math.max(4, duration / 15000);
  let candidates = phrases.map(p => ({ startMs: Math.max(8000, p.startMs), endMs: p.endMs, energy01: p.relEnergy01 }));
  if (!phrases.length && dynamic) {
    candidates = [];
    let start = null;
    for (let t = 8000; t <= duration; t += 250) {
      const active = t < duration && unit(read(t)) >= .55;
      if (active && start == null) start = t;
      if (!active && start != null) {
        candidates.push({ startMs: start, endMs: Math.min(t, duration), energy01: mean(read, start, t) });
        start = null;
      }
    }
    if (start != null) candidates.push({ startMs: start, endMs: duration,
      energy01: mean(read, start, duration) });
  }
  const audible = episode => {
    if (!energyCurves?.rmsBands || typeof energyCurves.sampleRms !== 'function') return true;
    let power = 0, n = 0;
    for (let t = episode.startMs; t < episode.endMs; t += 1000) {
      for (let band = 0; band < energyCurves.rmsBands.length; band++) { power += (energyCurves.sampleRms(band, t) || 0) ** 2; n++; }
    }
    return power / Math.max(1, n) >= .000009;
  };
  const episodes = [];
  for (const c of candidates.filter(c => dynamic && c.energy01 >= .55 && c.endMs - c.startMs >= 3000 && audible(c))) {
    const last = episodes.at(-1);
    if (last && c.startMs - last.endMs < 8000) {
      last.endMs = Math.max(last.endMs, c.endMs); last.energy01 = Math.max(last.energy01, c.energy01);
    } else episodes.push({ ...c });
  }
  // Keep the phrase and weather already underway when full analysis arrives.
  // Future banks get their full six-second build, never an instantaneous deck.
  const activePhrase = previous?.phrases.find(p => p.startMs <= committedThroughMs && p.endMs > committedThroughMs);
  const activeWeather = previous?.episodes.find(e => e.startMs - 6000 <= committedThroughMs && e.endMs + 4000 > committedThroughMs);
  const freezeThroughMs = previous ? Math.max(committedThroughMs, activePhrase?.endMs || 0, activeWeather?.endMs || 0) : -1;
  const sea = cloudSeaFor({ energyCurves, durationMs: duration });
  // Weather is sampled separately from lens/pose. A late correction
  // consults just the retained cloud curve, never the entire previous score.
  const cloudSeaAt = (timeMs) => {
    if (!previous?.cloudSeaAt || timeMs >= freezeThroughMs + 18000) return sea.at(timeMs);
    const prior = previous.cloudSeaAt(timeMs);
    if (timeMs <= freezeThroughMs) return prior;
    return prior + (sea.at(timeMs) - prior) * ease((timeMs - freezeThroughMs) / 18000);
  };
  const strikesFor = episode => {
    const attacks = timeline.filter(e => (e.role === 'RHYTHM' || e.channel === 9)
      && [35, 36, 38, 40, 49, 52, 55, 57].includes(e.pitch)
      && Number.isFinite(e.tMs) && e.tMs >= episode.startMs && e.tMs < episode.endMs)
      .map(e => ({ tMs: e.tMs, amp: unit(e.vel ?? e.velocity ?? .8) ** 2 * (.65 + .35 * unit(read(e.tMs))) }))
      .sort((a, b) => a.tMs - b.tMs);
    const peak = Math.max(0, ...attacks.map(e => e.amp)), strikes = [];
    for (const strike of attacks) {
      if (!(strike.amp > 0) || strike.amp < peak * .25) continue;
      const last = strikes.at(-1);
      if (!last || strike.tMs - last.tMs >= 700) strikes.push(strike);
      else if (strike.tMs === last.tMs && strike.amp > last.amp) strikes[strikes.length - 1] = strike;
    }
    return Object.freeze(strikes.map(s => Object.freeze(s)));
  };
  // Lens cues come from the raw sections (the phrases above carry no
  // provenance or level steps). A cue heard, or underway, at the handoff
  // plays out from the previous score; a new cue never starts mid-pulse.
  const heldCues = previous ? (previous.lensCues || []).filter(c => c.timeMs - REVEAL_GATHER_MS <= freezeThroughMs) : [];
  const lastHeldMs = heldCues.at(-1)?.timeMs ?? -Infinity;
  const lensCues = Object.freeze([...heldCues, ...compileLensCues(sections, duration).filter(c => !previous
    || (c.timeMs - REVEAL_GATHER_MS > freezeThroughMs && c.timeMs - lastHeldMs >= LENS_MIN_GAP_MS))]
    .map((c, index) => c.index === index ? c : Object.freeze({ ...c, index })));
  // The music's own end: the closing camera move arrives on it, not on padding.
  const cadenceMs = lastAudibleMs(energyCurves, duration);
  // A print arriving after playback began can only change future framing.
  const previousPrint = previous?.songprint;
  const admittedMs = Math.max(songprintAdmittedMs, previous && previousPrint !== songprint
    ? freezeThroughMs : previous?.songprintAdmittedMs || 0);
  const songprintReveal = compileSongprintReveal(songprint, cadenceMs - FINALE_MS, admittedMs, stage);
  const songprintWeatherGestures = songprintAtmosphere && wholeSong && !signatureScore
    ? compileSongprintWeather(songprintWeatherPrint?.phraseFamilies, {
      read, curves: energyCurves, admittedMs: songprintWeatherAdmittedMs, throughMs: cadenceMs - FINALE_MS,
      previous: previous?.songprintWeatherGestures, committedThroughMs: freezeThroughMs,
    }) : null;
  // One heard-time pulse for the camera and the build alike. It stops at the
  // closing move, and cues already heard at a re-analysis keep their side.
  const pulse = compileCinematicPulse({ sections: phrases, read, durationMs: duration,
    throughMs: Math.max(0, cadenceMs - FINALE_MS), previous: previous?.pulse || null, freezeThroughMs });
  // Once admitted, finishing analysis or adding labels must not change the
  // route's position or speed under a camera already traveling it.
  const songprintOrbit = songprint && stage?.companion && wholeSong && !signatureScore
    ? previous?.songprintOrbit || compileSongprintOrbitScore({
      songprint, admittedMs, cadenceMs, finaleMs: FINALE_MS, read, pulse, inland: stage.inland === true,
    }) : null;
  // The range rises with the song and stands complete before the closing
  // move (LandRise.js); a re-analysis continues the climb from where it is.
  const rise = compileLandRise({ read, durationMs: duration, cadenceMs, finaleMs: FINALE_MS,
    previous: previous?.riseProgressAt || null, freezeThroughMs, paceAt: pulse.paceAt });
  // A composed stage's slots each climb with their part of the song.
  // Its form comes from every section with a meaningful label, as
  // SectionRoles reads it (a weak boundary still carries its label), and
  // only from a whole-song analysis: an opening's sections stop short of the
  // song, so its slots rise staggered until the whole song is in.
  const formed = wholeSong ? sections.filter((s) => formLabelled(s)
    && Number.isFinite(s.startMs) && Number.isFinite(s.endMs) && s.endMs > s.startMs) : [];
  const stageRise = stage?.slots?.length ? compileStageRise({ slots: stage.slots, principal: stage.principal, companion: stage.companion,
    sections: formed, read, durationMs: duration, cadenceMs, finaleMs: FINALE_MS,
    previous: previous?.stageRise?.progressAt || null, paceAt: pulse.paceAt,
    previousScalar: previous && !previous.stageRise ? previous.riseProgressAt || null : null, freezeThroughMs }) : null;
  const heldSlots = (value) => Object.freeze(Object.fromEntries(stageRise.slotIds.map((id) => [id, value])));
  const protectedEpisodes = previous ? previous.episodes.filter(e => e.startMs - 6000 <= freezeThroughMs) : [];
  const weather = Object.freeze([...protectedEpisodes, ...episodes.filter(e => !previous || e.startMs - 6000 > freezeThroughMs)]
    .sort((a, b) => a.startMs - b.startMs).map(e => Object.freeze({ ...e, strikes: e.strikes || strikesFor(e) })));
  const stateAt = (timeMs, options = {}) => {
    const t = Math.max(0, Number(timeMs) || 0);
    if (previous && t <= freezeThroughMs) return previous.at(t, options);
    const signature = !options.preview && options.signature !== false ? signatureScore?.at(t) ?? null : null;
    const phrase = phrases.find(p => t >= p.startMs && t < p.endMs);
    const energy01 = unit(read(t));
    const camera = { ...rangeCameraMoveAt({ timeMs: t, sections: phrases, durationMs: duration, seed,
      cadenceMs, preview: !!options.preview, pulse, catalog: options.catalog }) };
    if (previous && t < freezeThroughMs + 6000) {
      const old = previous.at(t, options).camera, k = ease((t - freezeThroughMs) / 6000);
      for (const key of ['dolly', 'yaw', 'crane', 'truck']) camera[key] = old[key] + (camera[key] - old[key]) * k;
    }
    return Object.freeze({ energy01, motifId: phrase?.motifId || 'quiet',
      intensity01: phrase?.relEnergy01 ?? energy01, camera: Object.freeze(camera),
      lens: lensFromCues(lensCues, t, !!options.preview),
      revealLens: revealLensFromCues(lensCues, t, !!options.preview),
      ...riseState(t, options), signature,
      ...(songprintWeatherGestures?.length ? {
        songprintWeather: options.preview || signature ? null : songprintWeatherAt(songprintWeatherGestures, t),
      } : {}),
      ...(songprintReveal ? { songprintCue: !options.preview && !signature ? songprintReveal.cueAt(t) : null } : {}),
      ...(songprint && stage?.companion && !options.preview && !signature && options.songprintStage !== false ? {
        songprintEstablish01: songprintEstablishAt(t, admittedMs, cadenceMs - FINALE_MS),
      } : {}),
      ...(songprintOrbit && !options.preview && !signature && options.songprintStage !== false ? {
        songprintOrbit: songprintOrbit.at(t),
      } : {}),
      ...(signature && riseOverride == null ? { rise01: signature.rise01, slotRise01: signature.slotRise01 } : {}) });
  };
  const riseState = (t, options) => {
    const held = options.preview ? 1 : riseOverride;
    // A catalog rail looks across the lake at a narrow viewing angle. At
    // raw opening height that crop can land entirely above the skyline.
    // Keep relief visible from the start and converge on the same peaks.
    if (options.catalog) {
      const natural = rise.at(t);
      return { rise01: held ?? natural + .56 * (1 - natural) ** 2, slotRise01: null };
    }
    if (!stageRise || (stage?.signaturePerformance === 'dual-summits' && options.signature === false))
      return { rise01: held ?? rise.at(t), slotRise01: null };
    if (held != null) return { rise01: held, slotRise01: heldSlots(held) };
    const natural = stageRise.slotsAt(t);
    const composed = options.songprintStage !== false;
    const revealed = composed ? songprintReveal?.raiseSlots?.(t, natural) ?? natural : natural;
    // The inland region has an established valley floor and foothills at
    // the opening. Its remaining relief still follows the shared slot rise.
    const ground01 = composed && stage.inland ? .80 * (admittedMs > 0 ? ease((t - admittedMs) / 6000) : 1) : 0;
    const slotRise01 = ground01 ? Object.freeze(Object.fromEntries(stageRise.slotIds.map(id =>
      [id, ground01 + (1 - ground01) * revealed[id]]))) : revealed;
    let sum = 0;
    for (const id of stageRise.slotIds) sum += slotRise01[id];
    return { rise01: sum / stageRise.slotIds.length, slotRise01 };
  };
  return Object.freeze({ durationMs: duration, songprint, songprintAdmittedMs: admittedMs, phrases, episodes: weather, freezeThroughMs, lensCues, cadenceMs,
    ...(songprintWeatherGestures?.length ? { songprintWeatherGestures } : {}),
    cloudSeaAt, pulse, riseEndMs: rise.endMs, riseProgressAt: rise.progressAt, stageRise, signatureScore, songprintOrbit, at: stateAt });
}

const cache = new WeakMap();
// The terrain identity survives the manager teardown on seek and Replay.
// Keep admitted cues there by identity, without serializing executable readers
// or retaining old songs after their terrain has been released.
const signaturePlans = new WeakMap();
/** The composed home stage's slots for the score, from the song's terrain
 *  (RangeLibrary.prepareSongTerrain): null for songs without one. */
export function scoreStage(mgr) {
  const stage = mgr?.songTerrain?.songRange?.stage;
  return stage?.slots?.length ? stage : null;
}

export function landscapeScoreFor(mgr) {
  let hit = cache.get(mgr);
  const timeline = mgr.conductor?.timeline;
  const songprint = mgr.songTerrain?.songprint ?? null;
  const songprintAdmittedMs = mgr.songprintAdmittedMs || 0;
  const songprintAtmosphere = mgr.songprintAtmosphere === true;
  const songprintWeatherAdmittedMs = songprintAtmosphere ? mgr.songprintWeatherAdmittedMs ?? songprintAdmittedMs : 0;
  const songprintWeatherPrint = songprintAtmosphere ? mgr.songprintWeatherPrint ?? songprint : null;
  const signature = mgr.songTerrain?.signaturePerformance || null;
  const stage = scoreStage(mgr), wholeSong = !Number.isFinite(mgr.analyzedThroughMs);
  if (!hit || hit.curves !== mgr.energyCurves || hit.sections !== mgr.sections || hit.timeline !== timeline || hit.duration !== mgr.durationMs
    || hit.stage !== stage || hit.wholeSong !== wholeSong || hit.signature !== signature || hit.songprint !== songprint || hit.songprintAdmittedMs !== songprintAdmittedMs
    || hit.songprintAtmosphere !== songprintAtmosphere || hit.songprintWeatherPrint !== songprintWeatherPrint
    || hit.songprintWeatherAdmittedMs !== songprintWeatherAdmittedMs) {
    const previous = hit?.score || mgr.landscapeHistory?.previous || null;
    const committedThroughMs = hit ? (mgr.tSec || 0) * 1000 : mgr.landscapeHistory?.committedThroughMs ?? -1;
    const score = compileLandscapeScore({ energyCurves: mgr.energyCurves, sections: mgr.sections, timeline,
      durationMs: mgr.durationMs, seed: mgr.songSeed || 0, previous, committedThroughMs, stage, wholeSong, signature, songprint, songprintAdmittedMs,
      songprintAtmosphere, songprintWeatherPrint, songprintWeatherAdmittedMs, signatureHistory: signature && signaturePlans.get(signature) });
    if (signature && score.signatureScore) signaturePlans.set(signature, score.signatureScore);
    hit = { curves: mgr.energyCurves, sections: mgr.sections, timeline, duration: mgr.durationMs, stage, wholeSong, signature, songprint, songprintAdmittedMs,
      songprintAtmosphere, songprintWeatherPrint, songprintWeatherAdmittedMs, score };
    cache.set(mgr, hit);
    mgr.landscapeScore = score;
  }
  return hit.score;
}
