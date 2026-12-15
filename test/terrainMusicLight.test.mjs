import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../src/vendor/range/three-range.module.js';
import { sceneUniforms } from '../src/world/alpine/TerrainMaterial.js';
import { syncTerrainMusicLights } from '../src/world/alpine/TerrainMusicLight.js';

function landscape() {
  const eye = [0, 750, 0], target = [0, 370, -3000];
  const camera = { eyeStartM: eye, eyeEndM: eye, targetStartM: target, targetEndM: target, fovYDeg: 56 };
  // Oblique ridges at 620 m, valley floors at 220 m.
  const groundAt = (x, z) => 420 + 200 * Math.sin((z + .22 * x + 2700) / 340);
  return { data: { groundAt }, view: { camera }, uniforms: sceneUniforms(THREE, {}) };
}

const music = { energy: .6, bass: .4, melody: .5, atmosphere: .72 };
function lights(p, timeMs, overrides = {}) {
  syncTerrainMusicLights(p, { seed: 444, timeMs, effects: music, ...overrides });
  return ['uCrestLight', 'uValleyLight', 'uCrestWake'].map(k => p.uniforms[k].value.toArray());
}

test('music travels across terrain, staying on the measured divide and in the gully', () => {
  const p = landscape();
  const a = lights(p, 2200), b = lights(p, 4400);
  for (const [crest, valley] of [a, b]) {
    assert.ok(p.data.groundAt(...crest) > 610);
    assert.ok(p.data.groundAt(...valley) < 230);
    for (const [, , inverseRadius, power] of [crest, valley]) {
      assert.ok(inverseRadius > 0 && power > 0);
    }
  }
  assert.ok(b[0][0] - a[0][0] > 400);
  assert.ok(a[1][0] - b[1][0] > 80);
});

test('terrain lighting is stable on seek, independent of draw cadence and bounded to one passage', () => {
  const p = landscape();
  const first = lights(p, 3200), plan = p.terrainLights;
  lights(p, 3500);
  assert.equal(p.terrainLights, plan);
  lights(p, 600000);
  assert.notEqual(p.terrainLights, plan);
  assert.deepEqual(lights(p, 3200), first);
  assert.deepEqual(lights(landscape(), 3200), first);
  assert.notDeepEqual(lights(p, 3200, { seed: 445 }), first);
  assert.deepEqual(lights(p, 3200), first);
});

test('melody and bass drive distinct receivers, and loudness alone never ignites a ridge', () => {
  const p = landscape();
  const [divide, valley] = lights(p, 3300);
  const [melody, low] = lights(p, 3300, { effects: { ...music, melody: 1, bass: 0 } });
  assert.ok(melody[3] > divide[3] && low[3] < valley[3]);
  const peak = { effects: { energy: 1, bass: 1, melody: 1, atmosphere: 1, kick: 1 } };
  assert.equal(lights(p, 3300, peak)[2][2], 0);
  const event = { music: { landMoment01: .96 } };
  assert.ok(lights(p, 3300, event)[2][2] > .9);
  assert.equal(lights(p, 3300, { ...event, storm: { flash: 1 } })[2][2], 0);
  assert.ok(lights(p, 3300, { performance: { songprintWeather: { summitLight01: .9 } } })[2][2] > .9);
  assert.ok(lights(p, 3300, { ...event, effects: { atmosphere: 1 } }).flat().every(v => v === 0));
});

test('tempo changes preserve the route and continuous phase across the beat', () => {
  const p = landscape();
  const before = lights(p, 3250, { beatTransport: { phase01: .99999, periodMs: 520 } });
  const prior = p.terrainLights;
  const after = lights(p, 3250, { beatTransport: { phase01: .00001, periodMs: 410 } });
  assert.equal(p.terrainLights, prior);
  assert.ok(Math.abs(before[0][0] - after[0][0]) < .01);
  const upbeat = lights(p, 3250, { beatTransport: { phase01: .22 } });
  assert.ok(upbeat[0][0] > after[0][0]);
  assert.ok(upbeat[1][0] < after[1][0]);
});

test('both terrain lights follow the same pan across oppositely surveyed paths', () => {
  const p = landscape();
  const at = balance => lights(p, 3200, { terrainLight: { balance } });
  const centre = at(0), left = at(-1), right = at(1);
  for (const i of [0, 1]) {
    assert.ok(left[i][0] < centre[i][0] && right[i][0] > centre[i][0]);
    assert.equal(left[i][3], right[i][3]);
  }
  assert.ok(p.data.groundAt(...left[0]) > 610 && p.data.groundAt(...right[1]) < 230);
  lights(p, 10000);
  assert.deepEqual(at(-1), left);
  assert.deepEqual(at(0), lights(p, 3200));
});

test('diffuse audio broadens both lights and band-local bursts focus one without triggering a discharge', () => {
  const p = landscape();
  const at = terrainLight => lights(p, 3300, { terrainLight });
  const plain = at({}), broad = at({ width: 1 });
  const low = at({ lowBurst01: .8 }), high = at({ highBurst01: .8 });
  for (const i of [0, 1]) {
    assert.ok(broad[i][2] < plain[i][2], 'smaller inverse radius is wider');
    assert.equal(broad[i][3], plain[i][3]);
    assert.equal(low[i][3], high[i][3]);
  }
  assert.ok(low[1][2] > plain[1][2] && high[0][2] > plain[0][2]);
  assert.deepEqual(low[0], plain[0]);
  assert.deepEqual(high[1], plain[1]);
  assert.deepEqual(high[2], [0, 0, 0, 0]);
  const silent = lights(p, 3300, { effects: {}, terrainLight: { balance: .8, width: .9, highBurst01: 1 } });
  assert.ok(silent.flat().every(v => v === 0));
});

test('unavailable terrain, a silent frame or a passage transition clears the old light', () => {
  const p = landscape();
  const beatTransport = { periodMs: 500 };
  lights(p, 3100, { beatTransport });
  assert.equal(lights(p, 6400, { beatTransport })[0][3], 0);
  lights(p, 8400);
  assert.ok(lights(p, 0).flat().every(v => v === 0));
  p.data.groundAt = () => NaN;
  assert.ok(lights(p, 20000).flat().every(v => v === 0));
});
