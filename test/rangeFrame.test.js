// Range v2 Task 6: the immutable frame snapshot and shared deformation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRangeFrame, viewportState, sceneDeformation, rangeMusicState } from '../src/world/alpine/RangeFrame.js';
import { LerpCache } from '../src/utils/color.js';
import { compileRangeNarrative } from '../src/world/alpine/RangeNarrative.js';

test('narrative frames remove all emitters and retain source activity at final heard time', () => {
  const sim = fakeSim(90);
  const schedule = compileRangeNarrative({ durationMs: 100000, timeline: [
    { tMs: 0, durMs: 100000, vel: 1, role: 'BASS', lane: 'MIDIO', src: 'midi', pitch: 72 },
  ], casting: { midio: 'lead-lane', broshi: 'melody', midasus: 'melody' } });
  sim.rangeNarrativeAt = at => schedule.sample(at);
  const f = buildRangeFrame({ frameId: 1, sim, pose, scenicViewport: vp(1280, 720, 1280, 720), groundViewport: vp(1280, 720, 1280, 720) });
  assert.equal(f.narrative.revelation, 1);
  assert.ok(f.emitters.every(e => !e.visible && e.presence === 0));
  assert.ok(f.music.source.melodicM > 0, 'lead lane transfers even when its role is BASS');
  sim.biomes.tSec = 0;
  const opening = buildRangeFrame({ frameId: 2, sim, pose });
  assert.equal(opening.narrative.revelation, 0);
  assert.equal(opening.light.sky.top, '#fff3db');
});

function fakeSim(tSec = 30, { preview = false } = {}) {
  const profile = { name: 'RAINFOREST', sky: ['#102030', '#304050', '#607080'] };
  const bars = [];
  const mgr = {
    tSec, terrainPreview: preview, durationMs: 180000, _dayNightCycleMs: 240000,
    energyCurves: { globalEnergyNorm: (t) => 0.5 + 0.4 * Math.sin(t / 4000) },
    currentBlend: { from: 'RAINFOREST', to: 'RAINFOREST', t: 1 },
    world: { response: null }, light: { colorHex: '#c8d8ff', intensity: 0.8 },
    _danceKickMs: tSec * 1000 - 120, _danceKickAmp: 0.8,
    _profile: () => profile, _rotated: (c) => c, lerpCache: new LerpCache(), _airColor: '#556677',
    _ridgeEnvelope: () => ({ groove: 0.6, sustain: 0.5, scaleMul: 1.1, kickMul: 0.7, gesture: 0.2 }),
    groundField: { visibleBars: (worldX, originX, w) => { bars.push(w); return [{ x: 0, width: 20, y: 540, glow: 0 }, { x: 20, width: 20, y: 544 }]; } },
  };
  return {
    biomes: mgr, songSeed: 42, perf: { level: 2 }, stageW: 1280,
    midio: { groundY: 540 }, broshi: { renderX: 300, groundY: 540, hopY: 12, hue: 30, burrow: { depth: 0 } },
    midasus: { p: { x: 800, y: 300 }, yFloor: 520, hue: 300, voyage: { depth: 0.5 } },
    _bars: bars,
  };
}
const pose = { worldX: 1000, midioX: 400, midioDrawX: 402, midioY: 500 };
const vp = (w, h, bw, bh) => viewportState({ logicalWidth: w, logicalHeight: h, backingWidth: bw, backingHeight: bh, overscanPx: 64 });
const scenes = new Map([['RAINFOREST', { view: { id: 'nc-ross-lake-north' }, fallbackReason: null }]]);

test('an incoming measured stage starts at the heard station during the catalog transition', () => {
  const sim = fakeSim(3);
  sim.biomes.durationMs = 101000;
  sim.heardTimeMs = 35000;
  const catalog = { id: 'catalog' };
  const inland = { id: 'watershed', songprintComposition: {},
    songRange: { plan: { inland: { song: { measured: true, durationMs: 100000 } } } } };
  const read = renderedViews => buildRangeFrame({ frameId: 1, sim, pose, renderedViews }).performance.songprintOrbit;
  const expected = { gain: 1, progress01: 35000 / 101000, timeMs: 35000, travelMs: 101000 };
  assert.deepEqual(read([catalog, inland]), expected);
  assert.deepEqual(read([inland]), expected);
  assert.equal(read([catalog]), undefined);
  sim.biomes.terrainPreview = true;
  assert.equal(read([inland]), undefined);
});

test('a failed signature stage restores catalog camera, rise and weather immediately', () => {
  const sim = fakeSim(30);
  sim.biomes.songTerrain = { signaturePerformance: { id: 'dual-summits', viewId: 'pair' },
    songRange: { stage: { signaturePerformance: 'dual-summits', principal: 'B1',
      slots: [{ slotId: 'B1', row: 'back' }, { slotId: 'B2', row: 'back' }] } } };
  const inputs = { sim, frameId: 1, pose, scenicViewport: vp(1280, 720, 1280, 720), groundViewport: vp(1280, 720, 1280, 720) };
  const pair = { id: 'pair', signaturePerformance: 'dual-summits' };
  const signature = buildRangeFrame({ ...inputs, renderedViews: [pair] });
  assert.equal(signature.performance.signature.id, 'dual-summits');
  assert.ok(signature.slotRise01.B1 > signature.slotRise01.B2);
  const fallback = buildRangeFrame({ ...inputs, renderedViews: [{ id: 'catalog' }] });
  assert.equal(fallback.performance.signature, null);
  assert.equal(fallback.slotRise01, null);
  const ordinarySim = fakeSim(30);
  const ordinary = buildRangeFrame({ ...inputs, sim: ordinarySim, renderedViews: [{ id: 'catalog' }] });
  assert.equal(fallback.rise01, ordinary.rise01);
  assert.deepEqual(fallback.storm, ordinary.storm);
  assert.deepEqual(fallback.cameraMove, ordinary.cameraMove);
  assert.deepEqual(buildRangeFrame({ ...inputs, renderedViews: [pair] }).performance.signature, signature.performance.signature);
});

test('effects share final heard time and freeze music independently of terrain motion', () => {
  const sim = fakeSim(2);
  sim.heardTimeMs = 10100;
  sim.stereoField = { balance: Float32Array.from({ length: 101 }, (_, i) => i === 100 ? .5 : 0),
    width: new Float32Array(101).fill(.75) };
  const calls = [];
  sim.biomes.ridgeMusicSession = { sample(at) {
    calls.push(at);
    return { bands: [.8, .7, .3, .4, .4, .5, .8], pressureEnergy01: .7,
      bassPressure01: .75, rhythmAccent01: .8, kick01: .9, activity01: .8, lowBurst01: .3, highBurst01: .7,
      motionPresence01: 1, motionMelody: { activity: .6, pitch01: .7 } };
  } };
  sim.biomes.conductor = { timeline: [
    { tMs: 10000, role: 'RHYTHM', kick: true, vel: 1, src: 'midi' },
    { tMs: 11000, role: 'RHYTHM', kick: true, vel: 1, src: 'midi' },
  ] };
  const first = buildRangeFrame({ frameId: 1, sim, pose });
  assert.deepEqual(first.terrainLight, { balance: .5, width: .75, lowBurst01: .3, highBurst01: .7 });
  assert.ok(Object.isFrozen(first.terrainLight));
  assert.ok(first.effects?.kick > .1);
  assert.ok(first.effects.bass > .1);
  assert.ok(first.effects.accents.every(a => a.ageSec >= 0));
  assert.ok(Object.isFrozen(first.effects) && Object.isFrozen(first.effects.accents));
  assert.ok(calls.includes(10100));
  assert.equal(first.music.kickM, 0, 'fast accents belong to the atmosphere');
  sim.biomes.tSec = 90;
  sim.biomes.calmLevel = 1;
  const repeated = buildRangeFrame({ frameId: 2, sim, pose });
  assert.deepEqual(repeated.effects, first.effects);
  sim.biomes.terrainPreview = true;
  const preview = buildRangeFrame({ frameId: 3, sim, pose });
  assert.equal(preview.terrainLight, null);
  assert.equal(preview.effects.kick, 0);
  assert.deepEqual(preview.effects.accents, []);
});

test('terrain handoffs read the heard position at every quality and restore after reverse seeking', () => {
  const sim = fakeSim(2);
  sim.stereoField = { balance: new Float32Array(101),
    width: Float32Array.from({ length: 101 }, (_, i) => i === 100 ? 1 : i === 99 ? .5 : 0) };
  sim.biomes.ridgeMusicSession = {
    sample: () => ({ register01: .5, bassPressure01: .5, pressureEnergy01: .6,
      activity01: .5, motionPresence01: 1, motionMelody: { activity: 0, pitch01: .5 } }),
    sampleEffects: () => ({ energy: .6, bass: .5, melody: .2, treble: .5, kick: 0 }),
  };
  const at = ms => {
    sim.heardTimeMs = ms;
    return buildRangeFrame({ frameId: ms, sim, pose }).terrainLight;
  };
  assert.equal(at(9900).valley, 1);
  const centre = at(10000);
  assert.equal(centre.shoulder, 1);
  assert.ok(centre.master > 0 && Object.isFrozen(centre));
  assert.equal(at(10100).crest, 1);
  sim.perf.level = 6;
  assert.deepEqual(at(10000), centre);
  sim.biomes.terrainPreview = true;
  assert.equal(at(10000), null);
});

test('frame prefers generation-owned effects to the conductor updated during analysis', () => {
  const sim = fakeSim(8);
  sim.heardTimeMs = 1050;
  const retained = Object.freeze({ energy: .5, bass: .2, treble: .7, kick: 0,
    snare: .7, melody: 0, lift: 0, accents: Object.freeze([]) });
  sim.biomes.conductor = { timeline: [{ tMs: 1000, role: 'RHYTHM', kick: true, vel: 1, src: 'midi' }] };
  sim.biomes.ridgeMusicSession = { sampleEffects(at, options) {
    assert.equal(at, 1050);
    assert.equal(options.seed, 42);
    assert.equal(options.calmLevel, undefined, 'owned calm cues remain authoritative');
    return retained;
  }, sample() { return null; } };
  assert.equal(buildRangeFrame({ frameId: 1, sim, pose }).effects, retained);
});

test('Landscape shares its bounded scenic reveal while stage pulses and preview remain neutral', () => {
  const sim = fakeSim(20);
  sim.biomes.sections = [{ startMs: 0, relEnergy01: .3 }, { startMs: 20000, role: 'chorus', relEnergy01: .9 }];
  const frame = buildRangeFrame({ frameId: 1, sim, pose });
  assert.ok(frame.cameraEffects.halfAngleScale >= .84 && frame.cameraEffects.halfAngleScale < 1);
  assert.equal(frame.cameraEffects.zoomPulse, 0);
  assert.deepEqual(frame.cameraEffects, frame.performance.lens, 'the lens is the shared score\'s');
  assert.equal(frame.cameraEffects.cueIndex, 0);
  sim.biomes.tSec = 25;
  assert.deepEqual(buildRangeFrame({ frameId: 2, sim, pose }).cameraEffects,
    { halfAngleScale: 1, zoomPulse: 0, cueIndex: -1 }, 'the completed reveal returns to the authored framing');
  sim.biomes.terrainPreview = true;
  sim.biomes.tSec = 20;
  assert.equal(buildRangeFrame({ frameId: 3, sim, pose }).cameraEffects.halfAngleScale, 1);
});

test('an untrusted boundary leaves the frame lens alone', () => {
  const sim = fakeSim(20);
  sim.biomes.sections = [{ startMs: 0, relEnergy01: .3, provenance: 'detected' },
    { startMs: 20000, role: 'chorus', relEnergy01: .9, provenance: 'decorative' }];
  assert.deepEqual(buildRangeFrame({ frameId: 1, sim, pose }).cameraEffects,
    { halfAngleScale: 1, zoomPulse: 0, cueIndex: -1 });
});

test('glacier journey spans the song and reconstructs independently of quality and DPR', () => {
  const at = (t, quality = 0) => {
    const sim = fakeSim(t); sim.perf.level = quality;
    return buildRangeFrame({ frameId: 1, sim, pose, scenicViewport: vp(1280, 720, 1280 * (quality + 1), 720), groundViewport: vp(1280, 720, 1280, 720) });
  };
  assert.equal(at(0).glacier.retreat01, 0);
  assert.equal(at(180).glacier.retreat01, 1);
  let previous = 0;
  for (let t = 0; t <= 180; t += 5) {
    const state = at(t).glacier;
    assert.ok(state.retreat01 >= previous);
    assert.deepEqual(state, at(t, 6).glacier);
    previous = state.retreat01;
  }
  at(160); at(1);
  assert.deepEqual(at(80).glacier, at(80).glacier);
});

test('the same instant yields the same frozen snapshot', () => {
  const a = buildRangeFrame({ frameId: 1, sim: fakeSim(), pose, scenicViewport: vp(1408, 848, 1920, 1080), groundViewport: vp(1408, 848, 1920, 1080), sceneAssignments: scenes });
  const b = buildRangeFrame({ frameId: 1, sim: fakeSim(), pose, scenicViewport: vp(1408, 848, 1920, 1080), groundViewport: vp(1408, 848, 1920, 1080), sceneAssignments: scenes });
  assert.deepEqual(a, b);
  assert.ok(Object.isFrozen(a) && Object.isFrozen(a.groundBars) && Object.isFrozen(a.groundBars[0]) && Object.isFrozen(a.music));
  assert.throws(() => { 'use strict'; a.progress01 = 0; });
  assert.equal(a.viewFromId, 'nc-ross-lake-north');
  assert.deepEqual(a.emitters, [], 'listening never publishes personal lights, even for legacy actor-shaped inputs');
});

test('seeking back and forth reconstructs the same frame state', () => {
  const at = (t) => buildRangeFrame({ frameId: 7, sim: fakeSim(t), pose, scenicViewport: vp(1408, 848, 1408, 848), groundViewport: vp(1408, 848, 1408, 848), sceneAssignments: scenes });
  const first = at(61.5);
  at(150); at(2);
  assert.deepEqual(at(61.5), first);
});

test('resolution, DPR and quality never move the geographic camera', () => {
  const sim = fakeSim(80);
  const low = buildRangeFrame({ frameId: 1, sim, pose, scenicViewport: vp(1408, 848, 704, 424), groundViewport: vp(1408, 848, 704, 424) });
  sim.perf.level = 6;
  const high = buildRangeFrame({ frameId: 1, sim, pose, scenicViewport: vp(1408, 848, 3840, 2160), groundViewport: vp(1408, 848, 3840, 2160) });
  assert.equal(low.progress01, high.progress01);
  assert.notEqual(low.qualityLevel, high.qualityLevel);
});

test('preview and missing assignments are explicit', () => {
  const f = buildRangeFrame({ frameId: 1, sim: fakeSim(10, { preview: true }), pose, scenicViewport: vp(1, 1, 1, 1), groundViewport: vp(1, 1, 1, 1) });
  assert.equal(f.progress01, 0.5);
  assert.equal(f.viewFromId, null);
});

test('the support curve comes from visibleBars at the ground viewport width', () => {
  const sim = fakeSim();
  const f = buildRangeFrame({ frameId: 1, sim, pose, scenicViewport: vp(1600, 900, 1600, 900), groundViewport: vp(1408, 848, 1408, 848) });
  assert.deepEqual(sim._bars, [1408]);
  assert.deepEqual(f.groundBars.map((b) => b.y), [540, 544]);
});

test('deformation is bounded, holds valleys still and is a pure function of time', () => {
  const m = rangeMusicState({ env: { groove: 1, sustain: 1, scaleMul: 1.22, kickMul: 1 }, tSec: 12, kickAgeMs: 50, kickAmp: 1 });
  const range = [400, 2800];
  const bound = m.amplitudeM + m.kickM;
  for (let i = 0; i < 200; i++) {
    const x = i * 97 - 9000, z = i * 53 - 4000, y = 400 + (i * 13) % 2400;
    assert.ok(Math.abs(sceneDeformation(m, x, z, y, range)) <= bound + 1e-9);
  }
  assert.equal(sceneDeformation(m, 100, 200, 400, range), 0, 'valley floor holds');
  assert.ok(bound < 60, `macro geology kept: ${bound} m`);
  assert.deepEqual(rangeMusicState({ env: { groove: 1, sustain: 1, scaleMul: 1.22, kickMul: 1 }, tSec: 12, kickAgeMs: 50, kickAmp: 1 }), m);
  assert.equal(sceneDeformation(null, 0, 0, 0, range), 0);
});

test('frame retains resolved approached celestial anchor and converts it through recorded ground transform', () => {
  const sim=fakeSim();
  sim.biomes.celestialState=Object.freeze({activeBody:'moon',sun:{visibility:0,directGain:0},moon:Object.freeze({xFrac:.7,yFrac:.08,altitude01:.9,visibility:1,directGain:.25,colorHex:'#ccddee',radiusFrac:.02}),night01:1,ambientMultiplier:.35});
  sim.biomes._scenicLight={x:896,y:57.6,intensity:.2,colorHex:'#ccddee',dirX:0,dirY:1};
  const scenic=viewportState({logicalWidth:1280,logicalHeight:720,transform:[1,0,0,1,-64,-64]});
  const ground=viewportState({logicalWidth:1280,logicalHeight:720,transform:[2,0,0,2,-64,20]});
  const frame=buildRangeFrame({frameId:1,sim,pose,scenicViewport:scenic,groundViewport:ground});
  assert.equal(frame.light.state,sim.biomes.celestialState);
  assert.equal(frame.light.celestial.xFrac,.7);assert.equal(frame.light.celestial.yFrac,.08);
  assert.equal(frame.light.ambientMultiplier,.35);
  assert.ok(Math.abs(frame.light.ground.x-448)<1e-9);assert.ok(Math.abs(frame.light.ground.y+13.2)<1e-9);
});
