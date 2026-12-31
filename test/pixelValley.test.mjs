import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SettingsStore } from '../src/config/appSettings.js';
import { planPixelValley, valleyRise } from '../src/world/PixelValley.js';
import { paintValley, PixelValley } from '../src/render/PixelValley.js';
import { GraphicsResidency } from '../src/render/GraphicsResidency.js';
import { createPresentingRenderer } from '../src/render/PresentingRenderer.js';

const print = {
  version: 1,
  skyline: Array.from({ length: 16 }, (_, i) => (i * 7 % 16) / 15),
  phraseFamilies: { families: [{ landmark01: .6, occurrences: [
    { timeMs: 98000, strength: .88 }, { timeMs: 132000, strength: .88 },
  ] }] },
};

test('Pixel Valley is the initial scene and existing visualization choices remain usable', () => {
  const storage = { getItem: () => null, setItem() {} };
  assert.equal(new SettingsStore({ storage }).get('songVisualization'), 'pixel2d');
  for (const id of ['off', 'songprint2d', 'pixel2d']) {
    assert.equal(new SettingsStore({ storage, search: '?songVisualization=' + id }).get('songVisualization'), id);
  }
});

test('one measured peak remains in frame and catches the light twice without resetting travel', () => {
  const plan = planPixelValley(print);
  const at = t => plan.visible(t).filter(p => p.family);
  const [first] = at(98), [last] = at(132);
  assert.equal(first.scan, last.scan);
  assert.equal(first.center, last.center);
  assert.equal(first.glint, 1);
  assert.equal(last.glint, 1);
  assert.equal(at(110)[0].glint, 0);
  assert.ok(last.x > 0 && last.x < first.x && first.x < 320);
  assert.ok(valleyRise(98000, 520000) < valleyRise(132000, 520000));
  assert.deepEqual(at(98), [first]);
});

test('the normal print survives a change of recording seed and the player can request a variation', () => {
  const original = planPixelValley(print, 12, 12);
  assert.equal(planPixelValley(print, 88, 88).identity, original.identity);
  const remix = planPixelValley(print, 100, 12);
  assert.notEqual(remix.identity, original.identity);
  const summit = plan => plan.visible(98).find(p => p.family).scan.id;
  assert.equal(summit(remix), summit(original));
});

function canvas() {
  const ctx = {
    createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: image => { ctx.frame = image.data.slice(); },
  };
  return { width: 320, height: 180, getContext: () => ctx };
}
const bytes = 320 * 180 * 4;
const createSim = () => ({ heardTimeMs: 5000, songSeed: 71, durationMs: 120000,
  biomes: { world: { kind: 'alpine' }, songprintWeatherPrint: print } });

test('a native grid is ready for export, including a cold start, with no 3D draw', () => {
  const out = canvas(), residency = new GraphicsResidency();
  const renderer = createPresentingRenderer({ canvas: out, residency,
    presentation: { songVisualization: 'pixel2d', rangePipeline: 'native', grid: { id: 'classic' } },
    rendererFactory: () => ({ draw() { assert.fail('unexpected inner frame'); }, dispose() {} }) });
  const sim = createSim();
  for (const ms of [0, 60000, 119990, 0]) {
    sim.heardTimeMs = ms;
    assert.ok(renderer.draw(sim, 1).presented);
    assert.equal(renderer.getCaptureSource().width, 320);
    assert.equal(renderer.diagnostics.effectiveLook, 'pixel2d');
    assert.equal(residency.usedBytes, bytes);
    const data = new Uint32Array(out.getContext().frame.buffer);
    assert.ok(data.every(c => (c >>> 24) === 255));
    assert.ok(new Set(data).size > 32);
  }
  assert.equal(renderer.drawCount, 4);
  renderer.dispose();
  assert.equal(residency.usedBytes, 0);
});

test('late analysis blends from the opening and a seek recovers the same pixels and releases scratch', () => {
  const res = new GraphicsResidency(), view = new PixelValley(res), out = canvas(), sim = createSim();
  const frame = ms => { sim.heardTimeMs = ms; assert.ok(view.draw(out, sim)); return out.getContext().frame; };
  sim.songSeed = 17;
  sim.biomes.songprintWeatherPrint = null;
  const opening = frame(5000);
  Object.assign(sim.biomes, { valleyOpeningSeed: 17, songprintWeatherPrint: print, songprintAdmittedMs: 5000 });
  sim.songSeed = 71;
  assert.deepEqual(frame(5000), opening);
  const during = frame(6400);
  assert.equal(res.usedBytes, bytes * 2);
  const after = frame(9000);
  assert.equal(res.usedBytes, bytes);
  assert.notDeepEqual(after, opening);
  assert.deepEqual(frame(6400), during);
  view.dispose();
  assert.equal(res.usedBytes, 0);
});

test('denied image memory falls back without creating an untracked raster', () => {
  const out = canvas(), res = new GraphicsResidency({ budgetBytes: bytes - 1 });
  const view = new PixelValley(res);
  assert.equal(view.draw(out, createSim()), false);
  assert.equal(out.getContext().frame, undefined);
  assert.equal(res.usedBytes, 0);
  view.dispose();
});

for (const s of [1, 2]) test(`the sun-facing shoulder stays brighter across the summit at ${320 * s}px`, () => {
  const w = 320 * s, buf = new Uint32Array(w * 180 * s);
  const outline = Array.from({ length: 16 }, (_, i) => Math.max(0, 255 - 48 * Math.abs(i - 8)));
  const plan = { identity: 71, horizon: outline, visible: () => [
    { x: 210, scan: { id: 'summit', outline }, glint: 0 },
  ] };
  paintValley(buf, w, 180 * s, plan, 0, 0, { attack: 0, treble: 0, sustained: 0, bass: 0 });
  function meanRed(side) {
    let total = 0;
    for (let y = 70 * s; y < 85 * s; y++) {
      for (let dx = 4 * s; dx < 18 * s; dx++) {
        total += buf[y * w + 210 * s + side * dx] & 255;
      }
    }
    return total / (15 * 14 * s * s);
  }
  // The sun is on the left. With the old projection both sides sampled
  // the opposite slope below the summit, washing out the warm/cool split.
  assert.ok(meanRed(-1) - meanRed(1) > 90);
});
