import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { drawSongprintFaultline } from '../src/render/SongprintFaultline.js';
import { drawSongprintResonance } from '../src/render/SongprintResonance.js';
import { createSongprintSweep } from '../src/render/SongprintSweep.js';

function scoreFor(slices) {
  const rays = 24, stride = slices + 1;
  const field = new Float32Array(rays * stride);
  for (let j = 0; j < rays; j++) {
    let distance = 0;
    for (let i = 0; i < slices; i++) {
      distance += (.61 + .28 * Math.cos(j * 2 * Math.PI / rays - .6 * i)) / slices;
      field[j * stride + i + 1] = distance;
    }
  }
  return { growth: { field, rays, stride, slices }, descriptor: { sliceSeconds: 1, slices },
    inks: Array.from({ length: slices }, (_, i) => [80, 70 + i * 3, 149]) };
}

const scan = { phase: 1.31, activeIndex: .48, withAudio: true, audible: 1, attack: 0, bass: 0, treble: 0,
  sustained: 0, beatConfidence: .8, beatPosition: 2, impacts: [] };
const hit = { attack: .81, sustained: .44, bass: .76, treble: .58, impacts: [{ ageSec: .37, strength: .85, layerIndex: 7.63 }] };

function impression(score, reading, options, draw = drawSongprintFaultline) {
  const digest = createHash('sha256');
  function record(...items) {
    for (const value of items) {
      if (typeof value === 'number') assert.ok(Number.isFinite(value), 'finite path coordinates');
      else if (typeof value === 'string') assert.ok(!value.includes('NaN'), 'finite colour channels');
    }
    digest.update(JSON.stringify(items));
  }
  const ctx = {
    save() {}, restore() {}, beginPath() {}, closePath() {}, clip() {}, rect: record, fillRect: record,
    translate: record, scale: record, arc: record, moveTo: record, lineTo: record,
    fill() { record(this.fillStyle); }, stroke() { record(this.strokeStyle, this.lineWidth); },
    createLinearGradient(...points) { record(...points); return { addColorStop: record }; },
    createRadialGradient(...points) { record(...points); return { addColorStop: record }; },
  };
  draw(ctx, { w: 509, h: 317 }, score, reading, options);
  return digest.digest('hex');
}

test('raw Faultline follows the source field and sweep angle alone and closes on a full turn', () => {
  const score = scoreFor(18), raw = { ...scan, phase: 0, withAudio: false };
  const start = impression(score, raw);
  assert.equal(impression(score, { ...raw, ...hit, phase: 2 * Math.PI, time: 127, activeIndex: 12, beatPosition: 55 }), start);
  assert.equal(impression(score, raw, { entities: false }), start);
  assert.notEqual(impression(score, { ...raw, phase: 1.4 }), start);
  score.growth.field[8 * score.growth.stride + 2] *= .8;
  assert.notEqual(impression(score, raw), start);
});

test('Faultline restores a held frame after transient waves expire and places marks on beat', () => {
  const score = scoreFor(18);
  const quiet = impression(score, scan);
  const struck = impression(score, { ...scan, ...hit });
  assert.notEqual(struck, quiet);
  assert.notEqual(impression(score, { ...scan, impacts: hit.impacts }), quiet);
  assert.equal(impression(score, { ...scan, impacts: [{ ageSec: 1.2, strength: 1 }] }), quiet);
  assert.notEqual(impression(score, scan, { entities: false }), quiet);
  assert.equal(impression(score, { ...scan, ...hit }), struck);
});

test('a real onset continues down the cut through a digital rest', () => {
  const score = scoreFor(18), rest = { ...scan, audible: 0, impacts: hit.impacts };
  assert.notEqual(impression(score, rest), impression(score, { ...rest, impacts: [] }));
  const opts = { entities: false };
  assert.equal(impression(score, rest, opts), impression(score, { ...rest, audible: 1 }, opts));
});

test('numeric raw sweeps repeat Faultline at identical subsecond offsets', () => {
  const score = scoreFor(18), slices = score.growth.slices;
  const descriptor = { slices, sliceSeconds: 1, tone: new Float32Array(slices * 3) };
  const sample = createSongprintSweep(descriptor, score.growth, { durationMs: 18000 });
  const opts = { periodSec: 7.4, withAudio: false };
  const early = impression(score, sample(1.234, opts));
  assert.equal(impression(score, sample(1.234 + 2 * opts.periodSec, opts)), early);
});

test('a single measured layer opens at both endpoints and through its interior', () => {
  const score = scoreFor(1);
  const frames = [0, .48, 1].map(activeIndex => impression(score, { ...scan, activeIndex }));
  assert.equal(new Set(frames).size, frames.length);
});

test('Resonance responds independently to low sound, high sound, a held phrase, and an aging strike', () => {
  const score = scoreFor(18), at = { ...scan, activeIndex: 8 };
  const draw = extra => impression(score, { ...at, ...extra }, { entities: false }, drawSongprintResonance);
  const still = draw({});
  const responses = [still, draw({ bass: .8 }), draw({ treble: .8 }), draw({ sustained: .8 }),
    draw({ impacts: [{ ageSec: .1, strength: .85, layerIndex: 7.9 }] }), draw({ audible: 0, impacts: hit.impacts })];
  assert.equal(new Set(responses).size, responses.length);
  assert.equal(draw({}), still, 'a seek from a ringing or held surface restores the frame exactly');
  assert.notEqual(impression(score, at, { entities: true }, drawSongprintResonance), still);
});

test('raw Resonance reads the actual field, uses the ink inside each band and repeats at the same angle', () => {
  const score = scoreFor(18);
  const sample = createSongprintSweep(score.descriptor, score.growth, { durationMs: 18000 }, null, score.inks);
  const raw = sample(1.234, { periodSec: 7.4, withAudio: false });
  const draw = (material, reading) => impression(material, reading, {}, drawSongprintResonance);
  const initial = draw(score, raw);
  assert.deepEqual(score.resonance.inks.slice(1), score.inks);
  assert.equal(draw(score, { ...raw, ...hit, time: 32, activeIndex: 16, beatPosition: 24 }), initial);
  assert.equal(draw(score, sample(16.034, { periodSec: 7.4, withAudio: false })), initial);
  assert.notEqual(draw(score, { ...raw, phase: 2 }), initial);
  const other = scoreFor(18);
  other.growth.field[8 * other.growth.stride + 9] *= .8;
  assert.notEqual(draw(other, raw), initial);
  const short = scoreFor(1);
  draw(short, { ...raw, phase: 2 * Math.PI });
  assert.equal(short.resonance.rings / short.resonance.subdivisions, 1, 'one audible slice has a single etched rim');
});
