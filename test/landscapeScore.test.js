import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileStorm } from '../src/world/alpine/RangeStorm.js';
import { compileLandscapeScore, landscapeScoreFor } from '../src/world/alpine/LandscapeScore.js';
import { FINALE_MS } from '../src/world/alpine/RangeCamera.js';
import { NEUTRAL_LENS } from '../src/render/CameraLens.js';

const sections = [0, 20000, 40000, 60000, 80000, 100000].map((startMs, i) => ({
  startMs, endMs: startMs + 20000, provenance: 'detected', motifId: i % 2 ? 'chorus' : 'verse',
}));
const energyCurves = { globalEnergyNorm: t => (t >= 20000 && t < 40000) || (t >= 60000 && t < 80000) ? .95 : .15 };
const song = { sections, energyCurves, durationMs: 120000 };

test('manager recreation after analysis and seeking keeps the admitted signature cues', () => {
  const terrain = { signaturePerformance: { id: 'dual-summits' } };
  const opening = { durationMs: 120000, tSec: 0, songTerrain: terrain,
    energyCurves: { globalEnergyNorm: () => .1 }, sections: [], analyzedThroughMs: 30000 };
  const first = landscapeScoreFor(opening);
  const reanalyzed = { ...opening, tSec: 30, energyCurves, sections, analyzedThroughMs: null };
  const adopted = landscapeScoreFor(reanalyzed);
  const seek = landscapeScoreFor({ ...reanalyzed, tSec: 0 });
  assert.equal(first.signatureScore, adopted.signatureScore);
  assert.equal(seek.signatureScore, first.signatureScore);
  for (const t of [0, 30000, 60000, 100000, 119000]) assert.deepEqual(seek.at(t).signature, first.at(t).signature);
});

test('the signature shares one deterministic cue score and independent slot rises across analysis handoff', () => {
  const signature = { id: 'dual-summits' };
  const previous = compileLandscapeScore({ ...song, signature });
  assert.equal(previous.at(0).signature.id, 'dual-summits');
  assert.ok(previous.at(0).slotRise01.B1 > previous.at(0).slotRise01.B2);
  const adopted = compileLandscapeScore({ ...song, signature, previous, committedThroughMs: 29000,
    energyCurves: { globalEnergyNorm: () => .1 } });
  for (const t of [0, 28000, 29000, 39000, 69000, 119000]) {
    assert.deepEqual(adopted.at(t).signature, previous.at(t).signature);
    assert.deepEqual(adopted.at(t).slotRise01, previous.at(t).slotRise01);
  }
  assert.equal(compileLandscapeScore(song).at(29000).signature, null);
  assert.equal(previous.at(0, { preview: true }).signature, null);
});

test('two separated sustained musical peaks produce two weather episodes and a quiet recovery', () => {
  const score = compileStorm(song);
  assert.equal(score.episodes?.length, 2);
  assert.ok(score.at(28000).amount > .9);
  assert.equal(score.at(50000).amount, 0);
  assert.ok(score.at(50000).break01 > .5);
  assert.ok(score.at(68000).amount > .9);
});

test('quiet recordings and flat unsegmented drones do not acquire an obligatory storm', () => {
  for (const energy of [.0, .2, .8]) {
    const score = compileStorm({ durationMs: 120000, energyCurves: { globalEnergyNorm: () => energy } });
    assert.equal(score.at(60000).amount, 0, `flat activity ${energy}`);
    assert.equal(score.section, null);
  }
});

test('normalized background noise cannot become storm weather when physical power is negligible', () => {
  const score = compileStorm({ ...song, energyCurves: { ...energyCurves, rmsBands: [new Float32Array(2)], sampleRms: () => .00001 } });
  assert.equal(score.at(28000).amount, 0);
});

test('weather, musical phrasing and camera moves share a deterministic heard-time score', () => {
  const storm = compileStorm(song);
  assert.ok(storm.landscape, 'the shared performance schedule must be exposed');
  const a = storm.landscape.at(29000), b = storm.landscape.at(29000);
  assert.deepEqual(a, b);
  assert.equal(a.motifId, 'chorus');
  assert.equal(storm.landscape.at(69000).motifId, a.motifId);
  assert.ok(a.energy01 > .9);
  assert.ok(Object.isFrozen(storm.landscape.phrases));
  assert.ok(Object.values(a.camera).filter(v => typeof v === 'number').every(Number.isFinite));
});

test('analysis adoption preserves the active phrase and weather, then admits future episodes', () => {
  const previous = compileStorm(song);
  assert.ok(previous.landscape);
  const replacement = compileStorm({ ...song, energyCurves: { globalEnergyNorm: t => t >= 80000 && t < 100000 ? .9 : .1 },
    previous: previous.landscape, committedThroughMs: 29000 });
  for (const t of [28000, 29000, 30000, 39000]) {
    assert.deepEqual(replacement.at(t), previous.at(t), `active weather at ${t}`);
    assert.deepEqual(replacement.landscape.at(t), previous.landscape.at(t), `active camera at ${t}`);
  }
  assert.ok(replacement.at(88000).amount > .8);
  const a = replacement.landscape.at(40000).camera, b = replacement.landscape.at(40001).camera;
  for (const key of ['dolly', 'yaw', 'crane', 'truck']) assert.ok(Math.abs(a[key] - b[key]) < .0001);
});

test('seeking does not accumulate or replay flashes from another weather episode', () => {
  const storm = compileStorm({ ...song, timeline: [28000, 68000].map(tMs => ({ tMs, pitch: 36, role: 'RHYTHM', vel: .95 })) });
  assert.ok(storm.at(68000).flash > .5);
  assert.equal(storm.at(50000).flash, 0);
  assert.deepEqual(storm.at(28000), storm.at(28000));
});

test('late analysis cannot rewrite a flash already heard or consume its restrike', () => {
  const previous = compileStorm({ ...song, timeline: [{ tMs: 29000, pitch: 36, role: 'RHYTHM', vel: .9 }] });
  const next = compileStorm({ ...song, timeline: [{ tMs: 29050, pitch: 36, role: 'RHYTHM', vel: 1 }],
    previous: previous.landscape, committedThroughMs: 29020 });
  for (const t of [29000, 29020, 29050, 29150]) assert.deepEqual(next.at(t), previous.at(t));
});

test('an unsegmented final build closes at the exact decoded duration between weather samples', () => {
  const storm = compileStorm({ durationMs: 30001, sections: [], timeline: [],
    energyCurves: { globalEnergyNorm: t => t < 15000 ? .1 : .9 } });
  assert.equal(storm.landscape.episodes.length, 1);
  assert.equal(storm.landscape.episodes[0].startMs, 15000);
  assert.equal(storm.landscape.episodes[0].endMs, 30001);
});

test('analysis adoption inside a lens accent holds it, then plays it out without a jump', () => {
  // Boundaries without phrase ends and a quiet song: nothing extends the
  // freeze past the committed time, so the handoff lands mid-pulse.
  const part = (startMs, role, level, extra = {}) => ({ startMs, role, relEnergy01: level, meanEnergy: level,
    provenance: 'detected', confidence: .8, ...extra });
  const song = { energyCurves: { globalEnergyNorm: () => .2 }, durationMs: 120000 };
  const first = compileLandscapeScore({ ...song, sections: [part(0, 'verse', .3), part(20000, 'chorus', .9),
    part(40000, 'verse', .3), part(60000, 'chorus', .9)] });
  assert.ok(first.at(20800).lens.zoomPulse > .3, 'the handoff lands inside a pulse');
  // The full analysis moves the first chorus and the second one later.
  const next = compileLandscapeScore({ ...song, sections: [part(0, 'verse', .3), part(21000, 'chorus', .9),
    part(40000, 'verse', .3), part(61000, 'chorus', .9)], previous: first, committedThroughMs: 20800 });
  assert.equal(next.freezeThroughMs, 20800);
  assert.deepEqual(next.at(20800), first.at(20800));
  for (let t = 20800; t < 24000; t += 16) {
    assert.deepEqual(next.at(t).lens, first.at(t).lens, `held accent at ${t}`);
    assert.ok(Math.abs(next.at(t + 16).lens.halfAngleScale - next.at(t).lens.halfAngleScale) < .035, `jump at ${t}`);
  }
  assert.equal(next.at(21500).lens.cueIndex, 0, 'the refined boundary cannot restart the accent mid-pulse');
  assert.equal(next.at(30000).lens, NEUTRAL_LENS);
  assert.ok(next.at(61000).lens.zoomPulse > .9, 'later accents follow the new analysis');
  assert.equal(next.at(61000).lens.cueIndex, 1);
  assert.equal(next.at(60000).lens, NEUTRAL_LENS, 'the superseded later boundary is gone');
  assert.equal(next.at(61000, { preview: true }).lens, NEUTRAL_LENS);
});

test('the closing camera move arrives on the music\'s cadence, not the file\'s padding', () => {
  const rate = 50, n = 120 * rate + 1;
  const audible = i => i * 20 < 100000;
  const energyCurves = { rateHz: rate, n, globalEnergyNorm: t => t < 100000 ? .5 : 0,
    bands: Array.from({ length: 7 }, () => Float32Array.from({ length: n }, (_, i) => audible(i) ? .5 : 0)) };
  const score = compileLandscapeScore({ energyCurves, sections, durationMs: 120000 });
  assert.equal(score.cadenceMs, 100000);
  assert.equal(score.at(100000).camera.kind, 'hold', 'arrived');
  assert.deepEqual(score.at(110000).camera, score.at(100000).camera, 'holds through the silent tail');
  assert.equal(score.at(100000 - FINALE_MS + 500).camera.kind, 'finale');
});

const composedStage = { principal: 'B1', companion: 'H1',
  slots: [{ slotId: 'B1', row: 'back' }, { slotId: 'H1', row: 'horizon' }] };
const print = { version: 1, passages: [] };

test('the composed camera travels with song activity and comes to rest on its audible cadence', () => {
  const n = 120 * 50 + 1;
  const bands = [Float32Array.from({ length: n }, (_, i) => i * 20 < 100000 ? .5 : 0)];
  const score = compileLandscapeScore({ ...song, energyCurves: { ...energyCurves, rateHz: 50, n, bands },
    stage: composedStage, songprint: print });
  const orbit = t => score.at(t).songprintOrbit;
  const distance = (a, b) => orbit(b).progress01 - orbit(a).progress01;
  assert.deepEqual(orbit(0), { progress01: 0, gain: 1 });
  assert.deepEqual(orbit(2000), orbit(0));
  assert.ok(distance(26000, 32000) > 1.3 * distance(46000, 52000));
  assert.ok(distance(98000, 100000) < distance(90000, 92000));
  assert.deepEqual(orbit(100000), { progress01: 1, gain: 1 });
  assert.deepEqual(orbit(110000), orbit(100000));
  for (let t = 2000; t < 100000; t += 217) assert.ok(distance(t, t + 217) > 0);
  for (const t of [90000, 25000, 60000, 68000]) assert.deepEqual(orbit(t), score.songprintOrbit.at(t));
  assert.equal(score.at(28000, { preview: true }).songprintOrbit, undefined);
  assert.equal(score.at(28000, { songprintStage: false }).songprintOrbit, undefined);
});

test('a strong harmonic return advances the physical route without changing its endpoint', () => {
  const options = { durationMs: 120000, stage: composedStage, energyCurves: { globalEnergyNorm: () => .4 } };
  const quiet = compileLandscapeScore({ ...options, songprint: print });
  const returnPrint = { ...print, passages: [{ timeMs: 60000, landmark01: .7, strength: .95 }] };
  const recurring = compileLandscapeScore({ ...options, songprint: returnPrint });
  const distance = (score, a, b) => score.at(b).songprintOrbit.progress01 - score.at(a).songprintOrbit.progress01;
  assert.ok(distance(recurring, 58000, 62000) > distance(quiet, 58000, 62000));
  assert.deepEqual(recurring.at(120000).songprintOrbit, quiet.at(120000).songprintOrbit);
});

test('catalog framing opens on visible relief and leaves composed camera keys intact', () => {
  const score = compileLandscapeScore({ durationMs: 90000, sections: [], seed: 12 });
  const normal = score.at(6000);
  assert.ok(score.at(0, { catalog: true }).rise01 > .54);
  assert.ok(Math.abs(score.at(6000, { catalog: true }).camera.truck) > 0);
  assert.deepEqual(score.at(6000), normal);
  assert.equal(score.at(90000, { catalog: true }).rise01, 1);
  assert.equal(compileLandscapeScore({ durationMs: 90000, riseOverride: .2 }).at(0, { catalog: true }).rise01, .2);
});

test('inland terrain has relief from the opening and its route guides land on music cues', () => {
  const passages = [26000, 58000, 90000].map(timeMs => ({ timeMs, landmark01: .6, strength: .95 }));
  const options = { durationMs: 120000, energyCurves: { globalEnergyNorm: () => .5 },
    stage: { ...composedStage, inland: true }, songprint: { ...print, passages } };
  const score = compileLandscapeScore(options);
  assert.ok(score.at(0).rise01 >= .80);
  assert.equal(score.at(120000).rise01, 1);
  assert.ok(score.at(0, { songprintStage: false }).rise01 < .1);
  const { guides, travelMs } = score.at(0).songprintOrbit;
  assert.deepEqual(guides.map(g => g.timeMs), passages.map(cue => cue.timeMs));
  assert.ok(travelMs > 100000);
  for (const guide of guides) assert.equal(score.at(guide.timeMs).songprintOrbit.progress01, guide.progress01);
  assert.deepEqual(compileLandscapeScore(options).at(58000), score.at(58000));
  const late = compileLandscapeScore({ ...options, songprintAdmittedMs: 40000 });
  assert.ok(late.at(40000).rise01 < score.at(40000).rise01);
});

test('late Songprint admission fades from the rail and later score updates keep the route clock', () => {
  const options = { ...song, sections: [], stage: composedStage, songprint: print };
  const preview = compileLandscapeScore({ ...options, wholeSong: false });
  assert.equal(preview.at(60000).songprintOrbit, undefined);
  const admitted = compileLandscapeScore({ ...options, songprintAdmittedMs: 40000,
    previous: preview, committedThroughMs: 40000 });
  const seek = compileLandscapeScore({ ...options, songprintAdmittedMs: 40000 });
  assert.equal(admitted.at(39000).songprintOrbit, undefined);
  assert.deepEqual(admitted.at(40001).songprintOrbit, seek.at(40001).songprintOrbit);
  assert.ok(admitted.at(43000).songprintOrbit.gain > .1 && admitted.at(43000).songprintOrbit.gain < .9);
  assert.equal(admitted.at(52000).songprintOrbit.gain, 1, 'the hand-off takes ORBIT_FRAME.handoffMs');
  const revised = compileLandscapeScore({ ...options, sections, previous: admitted, committedThroughMs: 52000 });
  for (const t of [43000, 52001, 90000, 120000]) assert.deepEqual(revised.at(t).songprintOrbit, admitted.at(t).songprintOrbit);
  assert.equal(compileLandscapeScore({ ...options, songprintAdmittedMs: 113000 }).at(115000).songprintOrbit, undefined);
});
