import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { assembleStage, pieceBlock, songRangeView, songRangeViewErrors, stageHash, STAGE_KIND, stageReliefScale, reliefScaleFrom, STAGE_RELIEF,
  INLAND_SURFACE_STRIDE, stageRiseSlots, stageTemplate } from '../src/world/alpine/StageAssembly.js';
import { decodeTerrain, makeTerrainMeshHeightSampler, terrainHeightAt } from '../src/world/alpine/TerrainMesh.js';
import { compileInlandFlight, inlandFlightPose } from '../src/world/alpine/InlandFlight.js';
import { songprintComposition } from '../src/world/alpine/SongprintViewpoints.js';
import { INLAND_RIVER_FLOW, WATER_FLOW } from '../src/world/alpine/TerrainPackage.js';
import { RIVER_BANK_MAX_BYTES, riverBankDistanceAt } from '../src/world/terrain/RiverBankAtlas.js';
import { planSongRange, songRangeKey, songReliefJitter } from '../src/world/terrain/SongRangePlan.js';
import { planDualSummitsScene } from '../src/world/terrain/DualSummitsScene.js';
import { terrainLyricCue } from '../src/world/alpine/RangeFrame.js';
import { measuredRange } from '../src/world/terrain/MeasuredRange.js';
import { aimTurn } from '../src/world/terrain/ShotPath.js';
import { makeInlandTerrain } from '../src/world/terrain/InlandTerrain.js';
import MASSIF_CATALOG from '../src/world/terrain/massifCatalogData.js';
import SCENE_CATALOG from '../src/world/terrain/sceneCatalogData.js';
import { PROFILE_VERSION } from '../src/audio/SongProfile.js';

const ASSETS = new URL('../src/assets/range/v2/', import.meta.url);

test('authored slot placement is bounded, immutable and part of stage identity', () => {
  const plan = planDualSummitsScene('CONIFER');
  const original = MASSIF_CATALOG.templates.find(t => t.id === plan.templateId);
  const t = stageTemplate(MASSIF_CATALOG, plan);
  assert.equal(t.slots.find(s => s.id === 'B2').tiles[0], original.slots.find(s => s.id === 'B2').tiles[0] - 5);
  assert.equal(original.slots.find(s => s.id === 'B2').tiles[0], 17, 'catalog stays untouched');
  assert.notEqual(songRangeKey(plan), songRangeKey({ ...plan, slotOffsets: {} }));
  assert.notEqual(songRangeKey(plan), songRangeKey({ ...plan, camera: { ...plan.camera, fovYDeg: 42 } }));
  for (const slotOffsets of [{ B2: [-100, 0] }, { missing: [0, 0] }, { B2: [.5, 0] }])
    assert.throws(() => stageTemplate(MASSIF_CATALOG, { ...plan, slotOffsets }), /stage slot/);
});
const pilot = JSON.parse(fs.readFileSync(new URL('../data/terrain/song-range-pilot.json', import.meta.url), 'utf8'));
const sha = (b) => createHash('sha256').update(b).digest('hex');

function loadPackage(url) {
  const manifestBytes = fs.readFileSync(new URL(url, ASSETS));
  const manifest = JSON.parse(manifestBytes);
  const decoded = new Uint8Array(gunzipSync(fs.readFileSync(new URL(manifest.payload.url, new URL(url, ASSETS)))));
  return { manifest, manifestSha256: sha(manifestBytes), data: decodeTerrain(manifest, decoded) };
}
const pieceById = new Map(MASSIF_CATALOG.pieces.map((p) => [p.id, p]));
const blockCache = new Map();
const blockOf = (id) => {
  if (!blockCache.has(id)) blockCache.set(id, pieceBlock(loadPackage(pieceById.get(id).manifestUrl).data));
  return blockCache.get(id);
};
const planOf = (layout) => ({ version: 1, family: 'dry-conifer', biome: 'CONIFER', templateId: pilot.template, baseM: 2050,
  principal: { slotId: 'B2', pieceId: layout.slots.B2.piece, name: pieceById.get(layout.slots.B2.piece).name },
  slots: MASSIF_CATALOG.templates[0].slots.map((s) => ({ slotId: s.id, pieceId: layout.slots[s.id].piece, mirrored: !!layout.slots[s.id].mirrored })) });
const blocksFor = (plan) => new Map(plan.slots.map((s) => [s.pieceId, blockOf(s.pieceId)]));

test('every catalog piece has a pinned package that decodes as a stride-1 massif piece', () => {
  for (const p of MASSIF_CATALOG.pieces) {
    assert.ok(p.manifestUrl, `${p.id} has no package`);
    const pkg = loadPackage(p.manifestUrl);
    assert.equal(pkg.manifestSha256, p.manifestSha256, `${p.id} pin`);
    const b = pieceBlock(pkg.data);
    assert.equal(b.id, p.id);
    assert.deepEqual(b.tiles, p.tiles);
    let peak = 0;
    for (const v of b.relief) peak = Math.max(peak, v);
    assert.ok(Math.abs(peak - p.peakReliefM) <= 1, `${p.id} peak ${peak} vs ${p.peakReliefM}`);
  }
});

test('runtime assembly reproduces the published Phase 1 stage at every stored sample within 0.09 m', (t) => {
  for (const layout of pilot.layouts) {
    const plan = planOf(layout);
    const run = assembleStage(plan, blocksFor(plan), { catalog: MASSIF_CATALOG, forceStride: 1 });
    const runtime = decodeTerrain(run.manifest, run.decoded);
    const offline = loadPackage(`terrain/${layout.id}.terrain.json`).data;
    let compared = 0, worst = 0;
    for (const t of offline.tiles.values()) {
      const r = runtime.byIndex.get(`${t.ix},${t.iz}`);
      assert.ok(r, `${layout.id}: runtime lacks tile ${t.id}`);
      for (let v = 0; v < t.samples; v++) for (let u = 0; u < t.samples; u++) {
        const a = t.heightsM[v * t.samples + u], b = r.heightsM[(v * t.stride) * r.samples + u * t.stride];
        worst = Math.max(worst, Math.abs(a - b));
        compared++;
      }
    }
    assert.ok(compared > 100000, `${layout.id}: ${compared} samples`);
    assert.ok(worst <= 0.09, `${layout.id}: worst difference ${worst.toFixed(3)} m`);
    t.diagnostic(`${layout.id}: ${compared} samples, worst ${worst.toFixed(4)} m`);
  }
});

test('an assembled stage is a complete, deterministic terrain package with the lake as water', () => {
  const plan = planOf(pilot.layouts[0]);
  const a = assembleStage(plan, blocksFor(plan), { catalog: MASSIF_CATALOG });
  const b = assembleStage(plan, blocksFor(plan), { catalog: MASSIF_CATALOG });
  assert.equal(sha(a.decoded), sha(b.decoded));
  assert.deepEqual(a.manifest, b.manifest);
  assert.equal(a.manifest.kind, STAGE_KIND);
  const t = MASSIF_CATALOG.templates[0];
  assert.equal(a.manifest.tiles.length, ((t.grid.width - 1) / 64) * ((t.grid.height - 1) / 64), 'every tile kept: no holes');
  assert.ok(a.manifest.tiles.every((x) => x.visible && x.lod.desktop >= x.stride && x.lod.mobile >= x.stride));
  const data = decodeTerrain(a.manifest, a.decoded);
  // Lake tiles are stored coarse, so count area (whole tiles), not samples.
  let wetTiles = 0;
  for (const tile of data.tiles.values()) if (tile.flowBytes.every((f) => f === WATER_FLOW)) wetTiles++;
  assert.ok(wetTiles / data.tiles.size > 0.4, `all-water tile share ${wetTiles / data.tiles.size}`);
  // The rail-only rule spends detail near the camera and little far away.
  const strides = a.manifest.tiles.map((x) => x.lod.desktop);
  assert.ok(Math.min(...strides) <= 4 && Math.max(...strides) >= 32, JSON.stringify([Math.min(...strides), Math.max(...strides)]));
});

test('an inland song stage doubles the existing axes and carries the region and its rivers', () => {
  const base = planOf(pilot.layouts[0]);
  const inland = makeInlandTerrain({ version: 1, skyline: Array.from({ length: 16 }, (_, i) => i / 15) });
  // Inland plans keep the returning pair only; the region supplies the rest.
  const plan = { ...base, inland, companionSlot: 'H2', slots: base.slots.filter(s => s.slotId === 'B2' || s.slotId === 'H2') };
  const original = stageTemplate(MASSIF_CATALOG, base);
  const extended = stageTemplate(MASSIF_CATALOG, plan);
  const { grid } = extended;
  const tileMetres = 64 * grid.cellSizeM;
  assert.equal((grid.width - 1) * grid.cellSizeM, 89600);
  assert.equal((grid.height - 1) * grid.cellSizeM, 89600);
  for (const [i, slot] of extended.slots.entries()) {
    for (const axis of [0, 1]) assert.equal(grid.originM[axis] + slot.tiles[axis] * tileMetres,
      original.grid.originM[axis] + original.slots[i].tiles[axis] * tileMetres);
  }
  assert.equal(stageRiseSlots(plan, MASSIF_CATALOG).inland, true);
  assert.notEqual(stageHash(plan), stageHash(base));

  const stage = assembleStage(plan, blocksFor(plan), { catalog: MASSIF_CATALOG });
  const data = decodeTerrain(stage.manifest, stage.decoded);
  assert.equal(data.tiles.size, 70 * 70);
  const banks = data.riverBankAtlas;
  assert.ok(banks && banks.data.byteLength && banks.pageTable.byteLength);
  assert.equal(banks.byteLength, banks.data.byteLength + banks.pageTable.byteLength);
  assert.ok(banks.byteLength <= RIVER_BANK_MAX_BYTES);
  assert.ok(stage.decoded.byteLength - banks.byteLength < 3.5 * 1024 * 1024, 'heights and flow stay within the terrain payload budget');
  assert.ok(stage.manifest.estimatedBytes.mobile.meshBytes < 8 * 1024 * 1024, 'mobile mesh stays within the inland allowance');
  assert.equal(stage.manifest.estimatedBytes.mobile.surfaceTextureBytes,
    Math.round(((grid.width - 1) / INLAND_SURFACE_STRIDE + 1) ** 2 * 16 / 3));
  // Rivers are a terrain surface class; massifs stay dry.
  const { hydrology } = stage.manifest;
  assert.equal(banks.version, 2);
  assert.ok(hydrology.region.falls.length > 0 && hydrology.region.islands.length > 0);
  assert.equal(banks.pageChannels, 4);
  const corruptFall = stage.decoded.slice();
  const firstFallSlot = hydrology.riverBankAtlas.byteOffset + banks.data.byteLength + 2;
  corruptFall[firstFallSlot] = corruptFall[firstFallSlot + 1] = 255;
  assert.throws(() => decodeTerrain(stage.manifest, corruptFall), /river bank page outside atlas/);
  const fall = hydrology.region.falls[0];
  for (const budget of ['desktop', 'mobile']) {
    const ground = makeTerrainMeshHeightSampler(data, budget);
    const drawnDrop = ground(fall.x, fall.z) - ground(fall.footX, fall.footZ);
    assert.ok(drawnDrop > fall.dropM * .5, `${budget} keeps the actual waterfall lip and foot`);
  }
  assert.ok(hydrology.region.islands.some(i => riverBankDistanceAt(banks, i.x, i.z) < -1), 'exposed sediment stays dry in the packed atlas');
  assert.equal(hydrology.riverFlow, INLAND_RIVER_FLOW);
  assert.ok(hydrology.region.rivers.some(r => r.trunk && r.flown));
  const trunk = hydrology.region.rivers.find(r => r.trunk);
  assert.ok(trunk.course.some(([x, z]) => riverBankDistanceAt(banks, x, z) > 10), 'decoded banks follow the flown river');
  for (const piece of stage.placed) {
    const [x, z] = piece.peakLocalM;
    assert.ok(riverBankDistanceAt(banks, x, z) <= 0, 'measured summits stay dry');
  }
  const bad = { ...hydrology.riverBankAtlas, byteOffset: stage.decoded.byteLength };
  assert.throws(() => decodeTerrain({ ...stage.manifest, hydrology: { ...hydrology, riverBankAtlas: bad } }, stage.decoded), /river bank atlas/);
  let wet = 0;
  for (const tile of data.tiles.values()) for (const f of tile.flowBytes) if (f === INLAND_RIVER_FLOW) wet++;
  assert.ok(wet > 500);
  for (const tile of data.tiles.values()) assert.ok(tile.flowBytes.every(f => f !== WATER_FLOW), 'no lake water and no mirror receivers');
  assert.equal(data.byIndex.get('0,0').stride, 32);
  const [ix, iz] = stage.placed[0].tileOrigin;
  assert.equal(data.byIndex.get(`${ix},${iz}`).stride, 2);
  // A flown valley tile is drawn finely; the core stores atlas spacing.
  assert.ok([...data.tiles.values()].some(t => t.lod.desktop === 2 && !stage.placed.some(p => p.tileOrigin[0] === t.ix && p.tileOrigin[1] === t.iz)));
  assert.ok([...data.tiles.values()].filter(t => t.lod.desktop >= 4 && t.lod.desktop <= 16).every(t => t.stride <= 4));
  for (const tile of data.tiles.values()) {
    const right = data.byIndex.get(`${tile.ix + 1},${tile.iz}`);
    const bottom = data.byIndex.get(`${tile.ix},${tile.iz + 1}`);
    if (right) for (let z = 0; z <= 64; z += Math.max(tile.stride, right.stride))
      assert.equal(tile.heightsM[z / tile.stride * tile.samples + tile.samples - 1], right.heightsM[z / right.stride * right.samples]);
    if (bottom) for (let x = 0; x <= 64; x += Math.max(tile.stride, bottom.stride))
      assert.equal(tile.heightsM[(tile.samples - 1) * tile.samples + x / tile.stride], bottom.heightsM[x / bottom.stride]);
  }
  // Repeatable: the same plan assembles the same bytes, sliced or not.
  assert.deepEqual(assembleStage(plan, blocksFor(plan), { catalog: MASSIF_CATALOG }).decoded, stage.decoded);
});

test('mirroring a slot mirrors its massif about the block centre', () => {
  const plan = planOf(pilot.layouts[0]);
  const flip = { ...plan, slots: plan.slots.map((s) => s.slotId === 'B2' ? { ...s, mirrored: !s.mirrored } : s) };
  const a = decodeTerrain(...Object.values((({ manifest, decoded }) => ({ manifest, decoded }))(assembleStage(plan, blocksFor(plan), { catalog: MASSIF_CATALOG, forceStride: 1 }))));
  const b = decodeTerrain(...Object.values((({ manifest, decoded }) => ({ manifest, decoded }))(assembleStage(flip, blocksFor(flip), { catalog: MASSIF_CATALOG, forceStride: 1 }))));
  assert.notEqual(stageHash(plan), stageHash(flip));
  const slot = MASSIF_CATALOG.templates[0].slots.find((s) => s.id === 'B2');
  const piece = blockOf(plan.slots.find((s) => s.slotId === 'B2').pieceId);
  const at = [slot.tiles[0] + Math.floor((slot.tiles[2] - piece.tiles[0]) / 2), slot.tiles[1] + Math.floor((slot.tiles[3] - piece.tiles[1]) / 2)];
  const heightAt = (data, gi, gj) => { const t = data.byIndex.get(`${Math.min(34, Math.floor(gi / 64))},${Math.min(34, Math.floor(gj / 64))}`); return t.heightsM[(gj - t.iz * 64) * 65 + (gi - t.ix * 64)]; };
  const i0 = at[0] * 64, j = at[1] * 64 + Math.floor(piece.height / 2), w = piece.width - 1;
  for (const u of [10, 50, Math.floor(w / 2), w - 50]) {
    const ra = heightAt(a, i0 + u, j) - heightAt(a, i0 + u, at[1] * 64);
    const rb = heightAt(b, i0 + (w - u), j) - heightAt(b, i0 + (w - u), at[1] * 64);
    assert.ok(Math.abs(ra - rb) < 2, `column ${u}: ${ra} vs ${rb}`);
  }
});

test('a planned song gets a valid view record that pins its pieces and material', () => {
  let plan = null, seed = 1;
  for (; !plan && seed < 5000; seed++) plan = planSongRange({ version: PROFILE_VERSION, watch: { drive: .5, onset: .3, texture: .4, arc: .5, contrast: .5 } }, seed * 7919);
  assert.ok(plan, 'some seed plans a range');
  const view = songRangeView(plan, { catalog: MASSIF_CATALOG, sceneCatalog: SCENE_CATALOG });
  assert.deepEqual(songRangeViewErrors(view), []);
  assert.equal(view.experimental, true);
  assert.equal(view.biome, plan.biome);
  assert.equal(view.songRange.pieces.length, plan.slots.length);
  assert.equal(view.materialManifestSha256, sha(fs.readFileSync(new URL(view.materialManifestUrl, ASSETS))));
  assert.match(view.id, /^song-range-[0-9a-f]{16}$/);
  assert.deepEqual(songRangeViewErrors({ ...view, songRange: { ...view.songRange, pieces: [] } }), ['songRange pieces']);
});

test('a composed range ends looming: its relief scales until the tallest peak reaches the framing target', () => {
  const plan = planOf(pilot.layouts[0]);
  const measured = assembleStage(plan, blocksFor(plan), { catalog: MASSIF_CATALOG, forceStride: 1 });
  const framed = assembleStage(plan, blocksFor(plan), { catalog: MASSIF_CATALOG, forceStride: 1, reliefScale: 'frame' });
  const s = framed.reliefScale;
  assert.ok(s > 1 && s <= STAGE_RELIEF.maxScale, `scale ${s}`);
  assert.equal(framed.manifest.source.provenance.composition.reliefScale, s);
  assert.equal(measured.reliefScale, 1);
  // Relief scales about the floor; the floor and the lake do not move.
  const a = decodeTerrain(measured.manifest, measured.decoded), b = decodeTerrain(framed.manifest, framed.decoded);
  const t = stageTemplate(MASSIF_CATALOG, plan);
  let checked = 0;
  for (const [key, ta] of a.byIndex) {
    const tb = b.byIndex.get(key);
    for (let k = 0; k < ta.heightsM.length; k += 97) {
      // The template lake (piece tarns sit on scaled relief and move with it).
      const flat = ta.flowBytes?.[k] === WATER_FLOW && Math.abs(ta.heightsM[k] - t.lake.levelM) <= measured.manifest.quantization.stepM;
      // Within the two packages' quantization steps (the step grows with the relief).
      const tol = 2 * Math.max(measured.manifest.quantization.stepM, framed.manifest.quantization.stepM);
      if (flat) { assert.ok(Math.abs(ta.heightsM[k] - tb.heightsM[k]) <= tol, `lake unchanged: ${ta.heightsM[k]} vs ${tb.heightsM[k]}`); continue; }
      checked++;
    }
  }
  assert.ok(checked > 1000);
  for (const [i, p] of framed.placed.entries()) {
    const q = measured.placed[i];
    assert.ok(Math.abs(p.peakReliefM - s * q.peakReliefM) < 1e-6);
    assert.ok(Math.abs((p.stagePeakM - q.stagePeakM) - (s - 1) * q.peakReliefM) < 1e-6, 'peaks rise by the scaled relief above the same floor');
  }
  const peaks = measured.placed.map((p) => ({ x: p.peakLocalM[0], z: p.peakLocalM[1], floorM: p.stagePeakM - p.peakReliefM, reliefM: p.peakReliefM }));
  assert.equal(stageReliefScale(t, peaks), s, 'a pure function of the plan');
  assert.equal(stageReliefScale(t, peaks, { targetY: -1 }), 1, 'a range already tall enough keeps its relief');
  assert.equal(stageReliefScale(t, peaks, { targetY: 5 }), STAGE_RELIEF.maxScale, 'never past the cap');
  const lower = stageReliefScale(t, peaks, { targetY: STAGE_RELIEF.targetY - 0.1 });
  assert.ok(lower < s, 'a lower target needs less stretch');
});

test('two songs with the same layout stand in different terrain', () => {
  const base = planOf(pilot.layouts[0]);
  const a = assembleStage({ ...base, songSeed: 11 }, blocksFor(base), { catalog: MASSIF_CATALOG, forceStride: 1 });
  const b = assembleStage({ ...base, songSeed: 12 }, blocksFor(base), { catalog: MASSIF_CATALOG, forceStride: 1 });
  assert.notEqual(a.reliefScale, b.reliefScale, 'the seed varies the relief');
  assert.notEqual(sha(a.decoded), sha(b.decoded), 'the assembled terrain differs');
  assert.notEqual(songRangeKey({ ...base, songSeed: 11 }), songRangeKey({ ...base, songSeed: 12 }));
  assert.equal(assembleStage(base, blocksFor(base), { catalog: MASSIF_CATALOG, forceStride: 1 }).reliefScale,
    assembleStage({ ...base, songSeed: 11 }, blocksFor(base), { catalog: MASSIF_CATALOG, forceStride: 1 }).reliefScale / songReliefJitter(11),
    'a layout without a song seed keeps measured relief');
});

test('?rangeRelief fixes the scale for review captures; invalid values are ignored', () => {
  assert.equal(reliefScaleFrom(''), null);
  assert.equal(reliefScaleFrom('?rangeRelief=2.5'), 2.5);
  assert.equal(reliefScaleFrom('?rangeRelief=1'), 1);
  for (const bad of ['?rangeRelief=0', '?rangeRelief=-1', '?rangeRelief=99', '?rangeRelief=big']) assert.equal(reliefScaleFrom(bad), null, bad);
});

test('returning lyric families cast the same surveyed massif and the stage renders a separate watershed', () => {
  const series = Array.from({ length: 90 }, (_, i) => (i % 8) / 7);
  const timeline = { version: 1, stepMs: 2000, key: { tonic: 3, major: true, confidence: .9 },
    dynamics: .6, loudness: series, brightness: series, tension: series, novelty: series, major: series };
  const field = makeInlandTerrain({ version: 1, skyline: series.slice(0,16), passages: [], timeline });
  const sections = [20000, 110000].map(startMs => ({ startMs, endMs: startMs + 10000,
    kind: 'chorus', confidence: .8, familyId: 0 }));
  const planFor = lyrics => measuredRange(MASSIF_CATALOG.templates[0], MASSIF_CATALOG, field, lyrics, 'CONIFER', 'dry-conifer');
  const plan = planFor(sections);
  const chorus = plan.slots.filter(slot => slot.kind === 'chorus');
  assert.equal(chorus.length, 2);
  assert.equal(chorus[0].pieceId, chorus[1].pieceId);
  assert.notDeepEqual(chorus[0].tiles, chorus[1].tiles);
  assert.ok(new Set(plan.slots.map(s => s.pieceId)).size >= 2);
  assert.deepEqual(planFor([{ kind: 'chorus', confidence: .4 }]), planFor(null));
  const { manifest, decoded } = assembleStage(plan, blocksFor(plan), { catalog: MASSIF_CATALOG });
  assert.equal(manifest.landmarks.length, plan.slots.length);
  assert.ok(manifest.hydrology.region.rivers.length > 1);
  assert.ok(manifest.hydrology.region.spine.course.length > 1);
  const view = songRangeView(plan, { catalog: MASSIF_CATALOG, sceneCatalog: SCENE_CATALOG });
  assert.equal(songRangeViewErrors(view).length, 0);
  const data = decodeTerrain(manifest, decoded), heightAt = (x, z) => terrainHeightAt(data, x, z);
  view.songprintComposition = songprintComposition(data, view);
  const flight = compileInlandFlight(data, view, { travelMs: field.song.durationMs });
  assertDrawnSummitsVisible(data, flight, field.song.durationMs, heightAt);
});

function assertDrawnSummitsVisible(data, flight, durationMs, heightAt) {
  for (const budget of ['desktop', 'mobile']) {
    const drawn = makeTerrainMeshHeightSampler(data, budget);
    for (const { timeMs, point: [px,,pz] } of flight.summits) for (const offset of [-1000, 0, 1000]) {
      const now = timeMs + offset, camera = inlandFlightPose({ eyeM: [0,0,0], targetM: [0,0,0] }, flight,
        { gain: 1, timeMs: now, progress01: now / durationMs }, { heightAt });
      const [x, y, z] = camera.eyeM, crown = drawn(px, pz);
      for (let i = 1; i < 500; i++) {
        const t = i / 500, ground = drawn(x + t * (px - x), z + t * (pz - z));
        assert.ok(ground <= y + t * (crown - y) + 1, `${budget} foothill hides the surveyed crown at ${now} ms`);
      }
    }
  }
}

test('the STEPPE summit encounters leave its mid-song river shot low and looking down the valley', () => {
  // Numeric output of the player’s analysis of the synthetic 100s STEPPE recording.
  const songprint = JSON.parse(fs.readFileSync(new URL('fixtures/steppe-river-flight-songprint.json', import.meta.url)));
  const plan = planSongRange(null, 0, { songprint });
  assert.equal(plan.biome, 'STEPPE');
  assert.deepEqual(plan.slots.map(s => s.timeMs), [13000, 65000]);
  const { manifest, decoded } = assembleStage(plan, blocksFor(plan), { catalog: MASSIF_CATALOG });
  const data = decodeTerrain(manifest, decoded), heightAt = (x, z) => terrainHeightAt(data, x, z);
  const view = songRangeView(plan, { catalog: MASSIF_CATALOG, sceneCatalog: SCENE_CATALOG });
  view.songprintComposition = songprintComposition(data, view);
  const durationMs = plan.inland.song.durationMs;
  const flight = compileInlandFlight(data, view, { travelMs: durationMs });
  assertDrawnSummitsVisible(data, flight, durationMs, heightAt);
  const mobile = makeTerrainMeshHeightSampler(data, 'mobile'), desktop = makeTerrainMeshHeightSampler(data, 'desktop');
  let last, peakClearance = 0;
  for (let timeMs = 0; timeMs <= durationMs; timeMs += 100) {
    const frame = inlandFlightPose({ eyeM: [0,0,0], targetM: [0,0,0] }, flight,
      { gain: 1, timeMs, progress01: timeMs / durationMs }, { heightAt });
    const [x, y, z] = frame.eyeM;
    const agl = y - Math.max(mobile(x, z), desktop(x, z), heightAt(x, z));
    peakClearance = Math.max(agl, peakClearance);
    assert.ok(agl > 50, `terrain clearance at ${timeMs} ms is ${agl} m`);
    if (!last) assert.ok(agl < 160, 'the song opens close to the river');
    else {
      const turn = aimTurn(last.eyeM, last.targetM, frame.eyeM, frame.targetM) * 1800 / Math.PI;
      const speed = Math.hypot(x - last.eyeM[0], z - last.eyeM[2]) * 10;
      assert.ok(speed > 20 && speed < 350, `ground speed ${speed} m/s at ${timeMs} ms`);
      assert.ok(Math.abs(y - last.eyeM[1]) < 9, `sudden climb at ${timeMs} ms`);
      assert.ok(turn < 24, `abrupt pan of ${turn} degrees/s at ${timeMs} ms`);
    }
    last = frame;
  }
  assert.ok(peakClearance > 320, 'a musical change clears the inversion');
  for (let now = 34000; now <= 38000; now += 500) {
    const { eyeM, targetM } = inlandFlightPose({ eyeM: [0,0,0], targetM: [0,0,0] }, flight,
      { gain: 1, timeMs: now, progress01: now / durationMs }, { heightAt });
    const agl = eyeM[1] - heightAt(eyeM[0], eyeM[2]);
    assert.ok(agl > 55 && agl <= 160, `river shot at ${now} ms flies ${agl} m above ground`);
    assert.ok(targetM[1] <= eyeM[1], 'the next lookout must not lift the river shot’s aim');
    const lead = Math.hypot(targetM[0] - eyeM[0], targetM[2] - eyeM[2]);
    assert.ok(lead > 800 && lead < 1250, `river shot uses its valley look-ahead (${lead} m)`);
  }
});

test('terrain camera cues use only the active timed lyric line', () => {
  const manager = { _lyricLineCursor: 1, _syncedLyrics: [{ tMs: 1000, text: 'cross the creek' },
    { tMs: 4000, text: 'over the ridge' }] };
  assert.equal(terrainLyricCue(manager, 2300).subject, 'river');
  assert.equal(terrainLyricCue(manager, 4500), null);
  manager._lyricLineCursor = 2;
  assert.equal(terrainLyricCue(manager, 5700).subject, 'peak');
  assert.equal(terrainLyricCue(manager, 11000), null);
  assert.equal(terrainLyricCue({}, 2300), null);
});
