// Music-timed flight through an inland region (InlandRegion.js). The route
// follows the region's own drainage: low runs along the trunk valley and
// its largest tributaries, where valley walls, stands and the river give
// close parallax; climbs over a pass or spur, where the camera rises far
// enough to show how the valleys connect; and a closing reveal facing the
// returning summits. The song's transitions fix the arrival at each stage
// boundary and its smoothed energy paces the travel between them. The lens
// stays fixed: the camera moves, it does not zoom.
import { pathPoseAt, samplePath, samplePathSteps } from '../terrain/ShotPath.js';
import { scenePoseAt } from '../terrain/SceneTravel.js';
import { clamp, clamp01, lerp, smoothstep } from '../../utils/math.js';
import { DEFORM_PAD_M } from './RangeCamera.js';
import { makeTerrainMeshHeightSampler, terrainHeightAt } from './TerrainMesh.js';
import { finishPreparation, prepareInSlices } from './PreparationSteps.js';

// Low runs: eye height above the river bed, and the least clearance over
// any ground the eye passes (tree crowns included).
const LOW_AGL_M = 95;
const LOW_CLEAR_M = 62;
const REVEAL_CLEAR_M = 330;
// Ground speeds (m/s at the song's average pace). Low runs stay slow enough
// for the near slopes to read; reveals cover more ground at altitude.
const LOW_SPEED = 82, CLIMB_SPEED = 140, REVEAL_SPEED = 170;
const LOOK_AHEAD_M = 900;
const BOUNDS_MARGIN_M = 2500;
const PATH_SPACING_M = 40;
const GRADE = .34;
const distanceXZ = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const blend = (a, b, t) => a.map((value, i) => lerp(value, b[i], t));

function inside(bounds, x, z) {
  return x >= bounds.min[0] + BOUNDS_MARGIN_M && x <= bounds.max[0] - BOUNDS_MARGIN_M
    && z >= bounds.min[2] + BOUNDS_MARGIN_M && z <= bounds.max[2] - BOUNDS_MARGIN_M;
}

/** Travel time and stage boundaries (progress01) from the score. Up to
 *  three transitions give four stages; short songs get fewer. */
function scoreStations(movement) {
  const travelMs = movement.travelMs ?? 140000;
  const separated = [];
  for (const guide of movement.guides ?? []) {
    if (guide.progress01 >= .12 && guide.progress01 <= .88 && guide.progress01 - (separated.at(-1)?.progress01 ?? 0) >= .12)
      separated.push(guide);
  }
  const limit = travelMs < 22000 ? 0 : travelMs < 54000 ? 1 : travelMs < 115000 ? 2 : 3;
  const chosen = separated.slice(0, limit);
  const defaults = limit === 0 ? [] : limit === 1 ? [{ progress01: .5 }] : limit === 2 ? [{ progress01: .38 }, { progress01: .7 }]
    : [{ progress01: .26 }, { progress01: .52 }, { progress01: .77 }];
  const guides = chosen.length ? chosen : defaults;
  const times = [0, ...guides.map(g => g.progress01), 1];
  // Share of the song's time in each stage: from the guides' heard times
  // where known, otherwise in proportion to progress.
  const known = guides.every(g => Number.isFinite(g.timeMs)) && guides.length >= 2;
  const span = known ? (guides.at(-1).timeMs - guides[0].timeMs) / Math.max(.05, guides.at(-1).progress01 - guides[0].progress01) : 0;
  const shares = times.slice(1).map((t, i) => {
    if (known && i > 0 && i < guides.length) return (guides[i].timeMs - guides[i - 1].timeMs) / travelMs;
    if (known && span > 0) return (t - times[i]) * span / travelMs;
    return t - times[i];
  });
  const total = shares.reduce((a, b) => a + b, 0) || 1;
  // Energy of a stage: progress made per unit of heard time.
  const energy = times.slice(1).map((t, i) => (t - times[i]) / (shares[i] / total));
  return { travelMs, times, shares: shares.map(s => s / total), energy };
}

function courseOf(river) {
  return river.course.map(([x, z, bed, area, gorge, broad]) => ({ x, z, bed, area, gorge, broad }));
}

/** Walk a course from index `i` in direction `dir` for `lengthM`. */
function walk(course, i, dir, lengthM) {
  const out = [course[i]];
  let k = i, done = 0;
  while (done < lengthM && k + dir >= 0 && k + dir < course.length) {
    done += Math.hypot(course[k + dir].x - course[k].x, course[k + dir].z - course[k].z);
    k += dir;
    out.push(course[k]);
  }
  return { points: out, end: k, lengthM: done };
}

function groundMax(data, x, z, radius) {
  let top = -Infinity;
  for (const [dx, dz] of [[0, 0], [radius, 0], [-radius, 0], [0, radius], [0, -radius]]) {
    const y = terrainHeightAt(data, x + dx, z + dz);
    if (Number.isFinite(y)) top = Math.max(top, y);
  }
  return top;
}

/** The direction along a course that runs longest over new ground. */
function bestDirection(points, index, want, keys) {
  const visited = keys.map(k => k.eyeM);
  const score = dir => {
    const run = walk(points, index, dir, want);
    return Math.min(1, run.lengthM / want) - 1.5 * overlap(run.points, visited);
  };
  return score(1) >= score(-1) ? 1 : -1;
}

/** Eye and aim keyframes for a low run along a course: a little to one side
 *  of the river, looking ahead down the valley to the water. */
function lowKeys(data, points, side) {
  const keys = [];
  for (let k = 0; k < points.length; k++) {
    const p = points[k], q = points[Math.min(points.length - 1, k + 1)], r = points[Math.max(0, k - 1)];
    let dx = q.x - r.x, dz = q.z - r.z;
    const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
    const offset = side * 45;
    const x = p.x - dz * offset, z = p.z + dx * offset;
    // Find the aim LOOK_AHEAD_M further along the course.
    let ahead = k, run = 0;
    while (ahead < points.length - 1 && run < LOOK_AHEAD_M) {
      run += Math.hypot(points[ahead + 1].x - points[ahead].x, points[ahead + 1].z - points[ahead].z);
      ahead++;
    }
    const a = points[ahead];
    const extra = run < LOOK_AHEAD_M ? LOOK_AHEAD_M - run : 0;
    const tx = a.x + dx * extra, tz = a.z + dz * extra;
    const ty = (terrainHeightAt(data, tx, tz) || a.bed) + 30;
    keys.push({ eyeM: [x, p.bed + LOW_AGL_M, z], targetM: [tx, ty, tz], low: true });
  }
  return keys;
}

/** Share of a run's points within `radius` of where the flight has been. */
function overlap(points, visited, radius = 1400) {
  if (!visited.length) return 0;
  let near = 0;
  for (const p of points) if (visited.some(v => Math.hypot(v[0] - p.x, v[2] - p.z) < radius)) near++;
  return near / points.length;
}

function nearestIndex(course, x, z) {
  let best = 0, bestD = Infinity;
  for (let i = 0; i < course.length; i++) {
    const d = Math.hypot(course[i].x - x, course[i].z - z);
    if (d < bestD) { bestD = d; best = i; }
  }
  return { index: best, distanceM: bestD };
}

/**
 * Plan the stages: the opening runs low up the trunk; a pass or spur climb
 * reveals the network; a second low run follows another flown river (a
 * gorge where the region has one); the finale rises to face the returning
 * summits. Quiet stages take the reveals, energetic ones the low runs.
 */
function planStages(data, region, pair, stations, bounds) {
  const { times, travelMs, shares, energy } = stations;
  const legs = times.length - 1;
  const rivers = region.rivers.map(r => ({ ...r, points: courseOf(r) }))
    .filter(r => r.points.length >= 3);
  const trunk = rivers.find(r => r.trunk);
  if (!trunk) return null;
  const flown = rivers.filter(r => r.flown && r !== trunk).sort((a, b) => b.areaKm2 - a.areaKm2);
  const legSec = shares.map(s => s * travelMs / 1000);
  const mean = energy.reduce((a, b) => a + b, 0) / legs;
  const pace = energy.map(e => clamp(e / mean, .6, 1.6));
  const summit = pair.principal.pointM, companion = pair.companion.pointM;
  const summitsMid = blend(summit, companion, .5);
  // Stage kinds: the opening runs low and the close reveals the summits.
  // Middle stages alternate between valley runs and pass climbs; the music
  // decides the order, sending the quieter stage up for the wide view.
  const kinds = Array.from({ length: legs }, (_, i) => legs === 1 || i === 0 ? 'low' : i === legs - 1 ? 'finale' : null);
  const middle = kinds.map((k, i) => k ? -1 : i).filter(i => i >= 0);
  if (middle.length) {
    const quietFirst = middle.length === 1 || pace[middle[0]] <= pace[middle[1]];
    middle.forEach((leg, j) => { kinds[leg] = (j % 2 === 0) === quietFirst ? 'climb' : 'low'; });
  }
  const keys = [], boundaries = [0];
  // Opening: a stretch of the trunk inside the travelled area, flown
  // upstream so the valley and the ranges open ahead.
  const want0 = LOW_SPEED * legSec[0] * pace[0];
  const tPts = trunk.points;
  let start = -1, best = -Infinity;
  for (let i = 0; i < tPts.length; i++) {
    const p = tPts[i];
    if (!inside(bounds, p.x, p.z)) continue;
    const run = walk(tPts, i, -1, want0);
    const endP = run.points.at(-1);
    if (!inside(bounds, endP.x, endP.z)) continue;
    const toSummit = Math.hypot(summitsMid[0] - endP.x, summitsMid[2] - endP.z);
    const broad = run.points.reduce((s, q) => s + q.broad, 0) / run.points.length;
    const score = Math.min(run.lengthM, want0) / want0 * 3 + broad - toSummit / 30000;
    if (score > best) { best = score; start = i; }
  }
  if (start < 0) return null;
  let at = { river: trunk, index: start, dir: -1, next: null };
  const used = new Set([trunk.id]);
  for (let leg = 0; leg < legs; leg++) {
    const kind = kinds[leg];
    const speed = kind === 'low' ? LOW_SPEED : kind === 'climb' ? CLIMB_SPEED : REVEAL_SPEED;
    const want = Math.max(1500, speed * legSec[leg] * pace[leg]);
    const last = keys.at(-1);
    if (kind === 'low') {
      let { river, index, dir } = at;
      if (leg > 0 && at.entered) {
        ({ river, index, dir } = at);
        used.add(river.id);
      } else if (leg > 0 && at.next) {
        // Descend from the pass into the valley it looks over.
        river = at.next.river; index = at.next.index; used.add(river.id);
        dir = bestDirection(river.points, index, want, keys);
      } else if (leg > 0) {
        // Join a nearby flown river, favouring a gorge.
        const from = last ? last.eyeM : [tPts[start].x, 0, tPts[start].z];
        const options = [];
        for (const g of region.gorges ?? []) {
          const r = rivers.find(x => x.id === g.river);
          if (r && (!used.has(r.id) || r === trunk)) options.push({ r, index: nearestIndex(r.points, g.from[0], g.from[1]).index, bonus: 5000, dir: 1 });
        }
        for (const r of [...flown, trunk]) {
          if (used.has(r.id) && r !== trunk) continue;
          options.push({ r, index: nearestIndex(r.points, from[0], from[2]).index, bonus: r === trunk ? -2000 : 0, dir: 0 });
        }
        let pick = null, pickScore = Infinity;
        for (const o of options) {
          const q = o.r.points[o.index];
          const score = Math.hypot(q.x - from[0], q.z - from[2]) - o.bonus;
          if (inside(bounds, q.x, q.z) && score < pickScore) { pickScore = score; pick = o; }
        }
        if (!pick) pick = { r: trunk, index: at.index, dir: at.dir };
        river = pick.r; used.add(river.id); index = pick.index;
        dir = pick.dir || bestDirection(river.points, index, want, keys);
      }
      const run = walk(river.points, index, dir, want);
      const side = leg % 2 ? -1 : 1;
      const runKeys = lowKeys(data, run.points, side);
      // Skip keys behind the previous end when joining from a climb.
      keys.push(...runKeys);
      at = { river, index: run.end, dir, next: null };
    } else if (kind === 'climb') {
      // Rise over a pass ahead and look over the next valley: a pass with a
      // flown river close beneath its far side, so the descent stays short.
      const from = last.eyeM;
      const passes = (region.passes ?? []).filter(p => inside(bounds, p.x, p.z));
      let pass = null, next = null, score = Infinity;
      for (const p of passes) {
        const d = Math.hypot(p.x - from[0], p.z - from[2]);
        if (d > want * 1.4 || d < want * .3) continue;
        let below = null;
        for (const r of rivers) {
          if (!r.flown) continue;
          const near = nearestIndex(r.points, p.x, p.z);
          const q = r.points[near.index];
          if (near.distanceM > 4200 || !inside(bounds, q.x, q.z)) continue;
          // A new valley, not the stretch just flown.
          const fresh = 1 - Math.min(overlap(walk(r.points, near.index, 1, want * .7).points, keys.map(k => k.eyeM)),
            overlap(walk(r.points, near.index, -1, want * .7).points, keys.map(k => k.eyeM)));
          if (fresh < .5) continue;
          if (!below || near.distanceM < below.distanceM) below = { river: r, index: near.index, distanceM: near.distanceM };
        }
        const s = Math.abs(d - want * .8) + (below ? below.distanceM * .6 : 6000)
          + .1 * Math.hypot(p.x - summitsMid[0], p.z - summitsMid[2]);
        if (s < score) { score = s; pass = p; next = below; }
      }
      // Without a pass in reach, climb the nearest spur towards the summits.
      const toward = Math.min(1, want * .8 / Math.max(1, distanceXZ(from, summitsMid)));
      const target = pass ? [pass.x, pass.heightM, pass.z]
        : [lerp(from[0], summitsMid[0], toward), 0, lerp(from[2], summitsMid[2], toward)];
      const crest = groundMax(data, target[0], target[2], 400);
      const climb = [target[0], (Number.isFinite(crest) ? crest : target[1]) + REVEAL_CLEAR_M, target[2]];
      const midway = blend(from, climb, .45);
      midway[1] = Math.max(from[1] + 120, groundMax(data, midway[0], midway[2], 300) + REVEAL_CLEAR_M * .6);
      // Look past the crest: to the summits, or down the far valley.
      const lookTo = blend(climb, summitsMid, .55);
      lookTo[1] = lerp(climb[1] - 250, summitsMid[1], .5);
      keys.push({ eyeM: midway, targetM: blend(last.targetM, lookTo, .5) });
      keys.push({ eyeM: climb, targetM: lookTo });
      // Over the top and down into the valley beyond, so the next stage
      // opens low with the new river ahead.
      if (next && kinds[leg + 1] === 'low') {
        const q = next.river.points[next.index];
        const dir = bestDirection(next.river.points, next.index, LOW_SPEED * legSec[leg + 1] * pace[leg + 1], keys);
        const run = walk(next.river.points, next.index, dir, 1200);
        const entry = lowKeys(data, run.points, 1);
        const down = blend(climb, entry[0].eyeM, .55);
        down[1] = Math.max(lerp(climb[1], entry[0].eyeM[1], .7), groundMax(data, down[0], down[2], 300) + REVEAL_CLEAR_M * .5);
        keys.push({ eyeM: down, targetM: blend(lookTo, entry[0].targetM, .6) });
        keys.push(entry[0]);
        at = { river: next.river, index: next.index, dir, next: null, entered: true };
        void q;
      } else at = { ...at, next };
    } else {
      // Finale: rise to face the returning summits across the region.
      const from = last.eyeM;
      let bestEye = null, bestScore = -Infinity;
      for (let k = 0; k < 16; k++) {
        const angle = k * Math.PI / 8;
        for (const radius of [9000, 12500, 16000]) {
          const x = summitsMid[0] + radius * Math.cos(angle), z = summitsMid[2] + radius * Math.sin(angle);
          if (!inside(bounds, x, z)) continue;
          const d = Math.hypot(x - from[0], z - from[2]);
          const s = -Math.abs(d - want) / want - .4 * Math.abs(radius - 12500) / 12500;
          if (s > bestScore) { bestScore = s; bestEye = [x, z]; }
        }
      }
      if (!bestEye) bestEye = [lerp(from[0], summitsMid[0], .3), lerp(from[2], summitsMid[2], .3)];
      const ground = groundMax(data, bestEye[0], bestEye[1], 600);
      const eyeM = [bestEye[0], Math.max(ground + REVEAL_CLEAR_M + 250, lerp(ground, summitsMid[1], .55)), bestEye[1]];
      const midway = blend(from, eyeM, .5);
      midway[1] = Math.max(lerp(from[1], eyeM[1], .6), groundMax(data, midway[0], midway[2], 400) + REVEAL_CLEAR_M);
      keys.push({ eyeM: midway, targetM: blend(last.targetM, summitsMid, .6) });
      keys.push({ eyeM, targetM: summitsMid, summits: true });
    }
    boundaries.push(keys.length - 1);
  }
  return { keys, boundaries, kinds };
}

/** Per-sample clearance and a smooth altitude envelope. Low stretches keep
 *  close to their planned height; anything under the clearance lifts. */
function* clearPath(path, data, bounds, heightRange, radiusM = 55, relocated = false) {
  const n = path.s.length;
  const minimum = new Float64Array(n), envelope = new Float64Array(n);
  const [h0, h1] = heightRange;
  const pad = g => DEFORM_PAD_M * (h1 > h0 ? clamp01((g - h0) / (h1 - h0)) ** 2 : 1);
  const inset = { min: [bounds.min[0] - BOUNDS_MARGIN_M * .6, 0, bounds.min[2] - BOUNDS_MARGIN_M * .6],
    max: [bounds.max[0] + BOUNDS_MARGIN_M * .6, 0, bounds.max[2] + BOUNDS_MARGIN_M * .6] };
  for (let i = 0; i < n; i++) {
    if ((i & 63) === 63) yield;
    const x = path.eye[i * 3], z = path.eye[i * 3 + 2];
    if (!inside(inset, x, z)) return false;
    const g = groundMax(data, x, z, radiusM);
    if (!Number.isFinite(g)) return false;
    minimum[i] = g + LOW_CLEAR_M + pad(g);
    envelope[i] = relocated ? minimum[i] : Math.max(minimum[i], path.eye[i * 3 + 1]);
  }
  // Limit climb and descent rates in both directions, then smooth.
  const run = i => relocated ? Math.hypot(path.eye[3 * i] - path.eye[3 * i - 3], path.eye[3 * i + 2] - path.eye[3 * i - 1])
    : path.s[i] - path.s[i - 1];
  for (let i = 1; i < n; i++) envelope[i] = Math.max(envelope[i], envelope[i - 1] - GRADE * run(i));
  for (let i = n - 2; i >= 0; i--) envelope[i] = Math.max(envelope[i], envelope[i + 1] - GRADE * run(i + 1));
  const smoothed = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0, weight = 0;
    for (let k = -6; k <= 6; k++) {
      const j = clamp(i + k, 0, n - 1), w = 7 - Math.abs(k);
      sum += envelope[j] * w; weight += w;
    }
    smoothed[i] = Math.max(minimum[i], sum / weight);
  }
  for (let i = 0; i < n; i++) path.eye[i * 3 + 1] = relocated ? Math.max(path.eye[i * 3 + 1], smoothed[i]) : smoothed[i];
  return true;
}

// A measured course is completely specified by the assembled stage. Plan it
// alongside the terrain, never inside the first GPU frame. Neither the
// temporary camera survey nor the stage survives eviction through this map.
const measuredFlights = new WeakMap();
export async function prepareInlandFlight(data, view) {
  const { boundsM: bounds, hydrology } = data.manifest;
  const spine = hydrology?.region?.spine, pair = view.songprintComposition;
  if (!spine || !pair || !bounds || !view.songRange?.plan?.inland) return null;
  const route = await prepareInSlices(spineFlightSteps(data, spine, bounds, pair, view), { sliceMs: 5 });
  measuredFlights.set(data, { id: view.id, route });
  return route;
}

/** Build the flight before any movement. Returns null when the region or
 *  the score cannot carry one (the bounded orbit then takes over). */
export function compileInlandFlight(data, view, movement) {
  const bounds = data?.manifest?.boundsM, pair = view.songprintComposition;
  const region = data?.manifest?.hydrology?.region;
  if (region?.spine && view.songRange?.plan?.inland && bounds && pair) {
    const preflight = measuredFlights.get(data);
    return preflight && preflight.id === view.id ? preflight.route
      : finishPreparation(spineFlightSteps(data, region.spine, bounds, pair, view));
  }
  if (!view.songRange?.plan?.inland || !bounds || !pair || !movement || !region?.rivers?.length) return null;
  const stations = scoreStations(movement);
  const home = scenePoseAt(view, { progress01: .5 });
  const plan = planStages(data, region, pair, stations, bounds);
  if (!plan || plan.keys.length < 2) return null;
  // Drop keyframes that fall on top of each other.
  const eyes = [], aims = [], keyAt = [];
  for (const [i, key] of plan.keys.entries()) {
    if (eyes.length && distanceXZ(eyes.at(-1), key.eyeM) < 60 && !plan.boundaries.includes(i)) { keyAt[i] = eyes.length - 1; continue; }
    eyes.push(key.eyeM); aims.push(key.targetM); keyAt[i] = eyes.length - 1;
  }
  if (eyes.length < 2) return null;
  const path = samplePath({ eyes, aims, fovs: home.fovYDeg, spacingM: PATH_SPACING_M, minSamples: 64 });
  const heightRange = [bounds.min[1], bounds.max[1]];
  if (!finishPreparation(clearPath(path, data, bounds, heightRange))) return null;
  // Path distance at each stage boundary: the nearest sample to its eye.
  const marks = plan.boundaries.map(b => {
    const target = eyes[keyAt[b]];
    let best = 0, bestD = Infinity;
    for (let i = 0; i < path.s.length; i++) {
      const d = Math.hypot(path.eye[i * 3] - target[0], path.eye[i * 3 + 2] - target[2]);
      if (d < bestD) { bestD = d; best = i; }
    }
    return path.s[best];
  });
  marks[0] = 0; marks[marks.length - 1] = path.s[path.s.length - 1];
  for (let i = 1; i < marks.length; i++) marks[i] = Math.max(marks[i], marks[i - 1] + 1);
  const { times } = stations;
  const slopes = marks.slice(1).map((mark, i) => (mark - marks[i]) / (times[i + 1] - times[i]));
  const speeds = times.map((_, i) => i === 0 ? slopes[0] : i === times.length - 1 ? slopes.at(-1)
    : 2 / (1 / slopes[i - 1] + 1 / slopes[i]));
  const labels = { low: 'Valley run', climb: 'Pass reveal', finale: 'Returning summits' };
  const landmarks = times.map((progress01, i) => ({ id: i === 0 ? 'start' : `${plan.kinds[i - 1]}-${i}`,
    label: i === 0 ? 'Valley' : labels[plan.kinds[i - 1]], progress01 }));
  return { path, marks, kind: 'inland', times, speeds, kinds: plan.kinds, landmarks, heightRange,
    anchors: landmarks.map(l => ({ ...l, kind: 'route' })),
    pivotM: blend(pair.principal.pointM, pair.companion.pointM, .5),
    principalSlot: pair.principal.slotId, companionSlot: pair.companion.slotId };
}

// Song spine flight. The region laid the song's heard time out along one
// spine; the camera is where the song is. Low through the slots between
// the song's peaks, over each col at a change, looking down the line.
const SPINE_AGL_M = 120, SPINE_LOOK_M = 1000;

function* spineFlightSteps(data, spine, bounds, pair, view) {
  const course = spine.course;
  if (course.length < 8) return null;
  const home = scenePoseAt(view, { progress01: .5 });
  const eyes = [], aims = [], keyTimes = [];
  for (const [x, z, bed, timeMs] of course) {
    const altitude = lerp(88, SPINE_AGL_M, smoothstep(1500, 9000, timeMs));
    eyes.push([x, bed + altitude, z]);
    // Parameterise by eye distance alone. An irregular final course
    // interval must not inject artificial aim rotation into the speed.
    aims.push([x, bed + altitude, z + SPINE_LOOK_M]);
    keyTimes.push(timeMs);
  }
  // The spine already has a key about every 240 m. Two intermediate
  // samples per 40 m interval are sufficient to measure its arc length.
  const path = yield* samplePathSteps({ eyes, aims, fovs: home.fovYDeg, spacingM: PATH_SPACING_M, minSamples: 64, subdivisions: 12 });
  const heightRange = [bounds.min[1], bounds.max[1]];
  const surfaces = [(x, z) => terrainHeightAt(data, x, z)];
  if (!data.groundAt) surfaces.push(makeTerrainMeshHeightSampler(data, 'mobile'), makeTerrainMeshHeightSampler(data, 'desktop'));
  const ground = data.groundAt ? data : { groundAt: (x, z) => Math.max(surfaces[0](x, z), surfaces[1](x, z), surfaces[2](x, z)) };
  yield;
  if (!(yield* clearPath(path, ground, bounds, heightRange, 95))) return null;
  yield;
  // Path distance at each key: the nearest sample, searched forward.
  const keyMarks = [];
  let j = 0;
  for (const target of eyes) {
    let best = j, bestD = Infinity;
    for (let k = j; k < Math.min(path.s.length, j + 400); k++) {
      const d = Math.hypot(path.eye[k * 3] - target[0], path.eye[k * 3 + 2] - target[2]);
      if (d < bestD) { bestD = d; best = k; }
      else if (k > best + 3) break;
    }
    // Project onto the two adjacent segments. Rounding a timed key to the
    // nearest 40 m sample steps the speed, visibly so on a lateral approach.
    let mark = path.s[best];
    for (let k = Math.max(0, best - 1); k <= Math.min(best, path.s.length - 2); k++) {
      const x = path.eye[k * 3], z = path.eye[k * 3 + 2];
      const dx = path.eye[k * 3 + 3] - x, dz = path.eye[k * 3 + 5] - z;
      const u = clamp01(((target[0] - x) * dx + (target[2] - z) * dz) / (dx * dx + dz * dz || 1));
      const error = Math.hypot(x + u * dx - target[0], z + u * dz - target[2]);
      if (error <= bestD) { bestD = error; mark = lerp(path.s[k], path.s[k + 1], u); }
    }
    keyMarks.push(Math.max(keyMarks.at(-1) ?? 0, mark)); j = best;
  }
  const rates = keyTimes.slice(1).map((t, i) => (keyMarks[i + 1] - keyMarks[i]) / Math.max(1, t - keyTimes[i]));
  const keyRates = keyTimes.map((_, i) => i === 0 ? rates[0] : i === rates.length ? rates.at(-1)
    : rates[i - 1] && rates[i] ? 2 / (1 / rates[i - 1] + 1 / rates[i]) : 0);
  const clock = { keyTimes, keyMarks, keyRates };
  const landmarks = [{ id: 'start', label: 'Song range', progress01: 0 }, { id: 'end', label: 'Song range', progress01: 1 }];
  const summits = (view.songRange.plan.slots ?? []).flatMap((slot, i) => {
    const mark = data.manifest.landmarks?.[i];
    return Number.isFinite(slot.timeMs) && mark?.localM ? [{ timeMs: slot.timeMs, tiles: slot.tiles,
      point: [mark.localM[0], mark.demGroundM, mark.localM[1]] }] : [];
  });
  // A cue owns only its side of the interval between two summits. A close
  // pair can still have two arrivals without overlapping camera moves.
  for (const [i, summit] of summits.entries()) {
    const previous = summits[i - 1], next = summits[i + 1];
    summit.gatherMs = Math.min(10800, previous ? (summit.timeMs - previous.timeMs) / 2 : Infinity);
    summit.releaseMs = Math.min(11400, next ? (next.timeMs - summit.timeMs) / 2 : Infinity);
  }
  const valleyEye = path.eye.slice();
  const region = data.manifest.hydrology.region;
  const encounters = yield* planEncounters(region, path, clock, summits, surfaces[0]);
  yield;
  if (!(yield* clearSummitViews(path, clock, summits, data, bounds, heightRange, ground, surfaces, encounters))) return null;
  // Look along the flight's own cleared line, a little below it, so the
  // camera crests each col with the next slot in view.
  const n = path.s.length, lead = Math.round(SPINE_LOOK_M / PATH_SPACING_M);
  for (let i = 0; i < n; i++) {
    const k = Math.min(n - 1, i + lead), over = i + lead - k;
    // Look along the valley even on a lateral excursion. Looking along
    // the relocated path instead can point the camera backwards as the
    // eye rejoins the valley and push its aim through the eye itself.
    for (const axis of [0, 2]) {
      const at = k * 3 + axis, end = (n - 1) * 3 + axis;
      const valley = valleyEye[at] + over * (valleyEye[end] - valleyEye[end - 3]);
      path.aim[i * 3 + axis] = valley + path.eye[i * 3 + axis] - valleyEye[i * 3 + axis];
    }
    const y = i * 3 + 1, lift = path.eye[y] - valleyEye[y];
    const pitchM = clamp(valleyEye[k * 3 + 1] - valleyEye[y], -70, 105) - 54 - Math.min(138, .33 * lift);
    path.aim[y] = path.eye[y] + pitchM;
  }
  for (const summit of summits) {
    const { eyeM, targetM } = pathPoseAt(path, spineTravel(clock, summit.timeMs));
    summit.turn = bearingDelta(eyeM, targetM, summit.point);
  }
  const riverPoints = (region.rivers ?? []).flatMap(r => r.course);
  const riverLooks = [];
  for (const [i, mark] of keyMarks.entries()) {
    const { eyeM, targetM } = pathPoseAt(path, mark);
    let nearest = 2500 ** 2, point = null;
    for (const r of riverPoints) {
      const distance = (r[0] - targetM[0]) ** 2 + (r[1] - targetM[2]) ** 2;
      if (distance < nearest) { nearest = distance; point = r; }
    }
    const turn = point ? bearingDelta(eyeM, targetM, [point[0], point[2], point[1]]) : 0;
    riverLooks.push(turn * smoothstep(1.3, .45, Math.abs(turn)));
    if ((i & 15) === 15) yield;
  }
  const passMarks = (spine.passes ?? []).map(p => ({ id: `pass-${p.timeMs}`, label: 'Change', timeMs: p.timeMs }));
  return { path, kind: 'inland', spine: true, summits, riverLooks, encounters, ...clock, heightRange, kinds: ['spine'], landmarks,
    times: [0, 1], anchors: [...landmarks.map(l => ({ ...l, kind: 'route' })), ...passMarks.map(m => ({ ...m, kind: 'pass' })), ...encounters],
    pivotM: blend(pair.principal.pointM, pair.companion.pointM, .5),
    principalSlot: pair.principal.slotId, companionSlot: pair.companion.slotId };
}

function bearingDelta(eye, forward, point) {
  const ax = forward[0] - eye[0], az = forward[2] - eye[2];
  const bx = point[0] - eye[0], bz = point[2] - eye[2];
  return Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
}

// Look at the land before we reach it. Pick the approach in metres so a
// waterfall doesn't swing behind the eye during the look. Avoid holding any
// one valley at the expense of a timed summit, and keep idle gaps between
// panoramas so the viewer comes back into the forest.
function* planEncounters(region, path, clock, summits, heightAt) {
  const encounters = [];
  const open = (t, gap) => summits.every(s => Math.abs(s.timeMs - t) > gap)
    && encounters.every(s => Math.abs(s.timeMs - t) > gap);
  const steps = region.spine.course;
  for (const [kind, group, range] of [
    ['lake', region.lakes, 3900], ['volcano', region.volcanoes, 13500],
    ['falls', region.falls, 2100], ['gorge', region.gorges, 2450], ['confluence', region.confluences, 2400],
  ]) {
    for (const f of group ?? []) {
      yield;
      const point = [f.x, f.waterM ?? f.rimM ?? f.lipM ?? f.bedM, f.z];
      if (!point.every(Number.isFinite)) continue;
      const lead = kind === 'volcano' ? 7600 : kind === 'lake' ? 1550 : 950;
      let best = Infinity, approach;
      for (let i = 0; i < steps.length - 1; i++) {
        const [x, z, , timeMs] = steps[i];
        const dx = point[0] - x, dz = point[2] - z, distance = Math.hypot(dx, dz);
        if (distance > range || distance < lead * .6 || !open(timeMs, 11600)) continue;
        const ahead = steps[Math.min(steps.length - 1, i + 4)];
        const angle = bearingDelta([x, 0, z], [ahead[0], 0, ahead[1]], point);
        if (Math.abs(angle) > (kind === 'volcano' ? 1.3 : .85)) continue;
        const score = Math.abs(distance - lead) / lead + .45 * Math.abs(angle);
        if (score >= best) continue;
        const eye = pathPoseAt(path, clock.keyMarks[i]).eyeM;
        // Ignore distant landmarks behind an intervening ridge. Leave a
        // little room for river banks, lip rocks and shoreline vegetation.
        let visible = true;
        for (let d = 90; d < distance; d += 90) {
          const t = d / distance;
          if (heightAt(x + dx * t, z + dz * t) > lerp(eye[1], point[1] + 14, t)) { visible = false; break; }
        }
        if (visible) { best = score; approach = { id: f.id, kind, timeMs, point, turn: angle }; }
      }
      if (approach) encounters.push(approach);
    }
  }
  // The spine's passes are local maxima of musical novelty. Prefer those
  // where the far side actually drops away. Space wide views out, with a
  // last chance on the closing passage.
  const end = clock.keyTimes.at(-1);
  const dropAt = timeMs => {
    const mark = spineTravel(clock, timeMs);
    return pathPoseAt(path, mark).eyeM[1] - pathPoseAt(path, mark + 2400).eyeM[1];
  };
  const wide = (timeMs, liftM) => encounters.push({ kind: 'panorama', id: 'vista-' + timeMs, timeMs, liftM });
  const candidates = (region.spine.passes ?? []).map(p => ({ timeMs: p.timeMs, drop: dropAt(p.timeMs) }));
  candidates.sort((a, b) => b.drop - a.drop);
  for (const { timeMs, drop } of candidates) {
    if (timeMs < 18000 || !open(timeMs, 14700)) continue;
    if (encounters.some(e => e.kind === 'panorama' && Math.abs(timeMs - e.timeMs) < 42000)) continue;
    wide(timeMs, clamp(310 + .6 * drop, 250, 430));
  }
  // Strong changes can coincide with a timed summit. In this case climb
  // above the best remaining valley drop, with enough time either side to
  // see it open. A closing vista should arrive before the song fades.
  if (end >= 48000 && !encounters.some(e => e.kind === 'panorama')) {
    let best = -Infinity, when;
    for (const timeMs of clock.keyTimes) {
      if (timeMs < 17000 || timeMs > end - 4000 || !open(timeMs, 12200)) continue;
      const drop = dropAt(timeMs);
      const score = drop - .003 * Math.abs(timeMs - end * .72);
      if (score > best) { best = score; when = timeMs; }
    }
    if (when) wide(when, 380);
  }
  if (end > 50000 && open(end - 4000, 14700)
    && !encounters.some(e => e.kind === 'panorama' && e.timeMs > end - 55000)) {
    wide(end - 4000, 400);
  }
  return encounters.sort((a, b) => a.timeMs - b.timeMs);
}

// A nearby crest can hide the tagged summit after a measured massif is placed
// on the stage floor. Prefer that summit, then its visible crown.
const SUMMIT_LIFT_LIMIT_M = 450;

function sightlineLift(surfaces, eyes, point, limit) {
  let lift = 0;
  const above = Math.max(0, point[1] - surfaces[0](point[0], point[2]));
  for (const heightAt of surfaces) {
    // A coarse mesh can lower the crown as well as raise its foreground.
    const targetY = heightAt(point[0], point[2]) + above;
    for (const eye of eyes) {
      const samples = Math.min(800, Math.ceil(distanceXZ(eye, point) / 20));
      for (let i = 1; i < samples; i++) {
        const t = i / samples;
        const ground = heightAt(lerp(eye[0], point[0], t), lerp(eye[2], point[2], t));
        if (!Number.isFinite(ground)) return Infinity;
        const excess = ground - lerp(eye[1], targetY, t);
        lift = Math.max(lift, 24 + excess / (1 - t));
        if (lift > limit) return lift;
      }
    }
  }
  return lift;
}

// An upland floor can make a different spur the highest point of the
// *same surveyed block*. Survey its high ground before sending the eye
// kilometres sideways. Rank by angular prominence, then validate the
// approach on the actual desktop and mobile triangles.
function* visibleSpur(data, surfaces, eyes, { tiles, point }) {
  if (!tiles || !data.byIndex || !data.grid) return null;
  const [x0, z0, width, depth] = tiles, { cellSizeM, originM } = data.grid;
  const candidates = [], eye = eyes[2];
  for (let iz = z0; iz < z0 + depth; iz++) {
    for (let ix = x0; ix < x0 + width; ix++) {
      const tile = data.byIndex.get(ix + ',' + iz);
      if (!tile || tile.maxY < point[1] - 240) continue;
      const step = Math.max(1, Math.round(80 / (tile.stride * cellSizeM)));
      let best = null;
      for (let v = 0; v < tile.samples; v += step) for (let u = 0; u < tile.samples; u += step) {
        const y = tile.heightsM[v * tile.samples + u];
        if (y < point[1] - 240) continue;
        const x = originM[0] + (ix * data.cells + u * tile.stride) * cellSizeM;
        const z = originM[1] + (iz * data.cells + v * tile.stride) * cellSizeM;
        const distance = Math.hypot(x - eye[0], z - eye[2]);
        if (distance < 1600) continue;
        const score = (y - eye[1]) / distance - .000004 * Math.hypot(x - point[0], z - point[2]);
        if (!best || score > best.score) best = { point: [x, y, z], score };
      }
      if (best) candidates.push(best);
    }
    yield;
  }
  let best = null;
  for (const candidate of candidates.sort((a, b) => b.score - a.score).slice(0, 12)) {
    const lift = sightlineLift(surfaces, eyes, candidate.point, best?.lift ?? SUMMIT_LIFT_LIMIT_M);
    if (lift <= SUMMIT_LIFT_LIMIT_M && (!best || lift < best.lift)) best = { ...candidate, lift };
    if (lift < 60) break;
    yield;
  }
  return best;
}

// A ridge can fill the entire sightline from the valley. Search for a
// shoulder that can see the actual survey crown, with a bounded climb above
// its own ground. Test the approach and departure as well as the cue.
function* summitLookout(data, surfaces, bounds, eyes, point, rampTime) {
  const mid = eyes[2], azimuth = Math.atan2(point[0] - mid[0], point[2] - mid[2]);
  const limitM = .17 * rampTime, riseLimitM = .032 * rampTime;
  let best = null;
  for (const radius of [750, 1500, 2500, 3800, 4600, 5500]) {
    if (radius > limitM || (best && radius >= best.cost)) break;
    for (let degrees = -180; degrees < 180; degrees += 15) {
      if (degrees % 60 === 0) yield;
      const angle = azimuth + degrees * Math.PI / 180;
      const dx = radius * Math.sin(angle), dz = radius * Math.cos(angle);
      const shifted = eyes.map(([x, y, z]) => [x + dx, y, z + dz]);
      if (!shifted.every(([x,,z]) => inside(bounds, x, z)) || distanceXZ(shifted[2], point) < 800) continue;
      let climb = 0, lowGround = Infinity;
      for (const eye of shifted) {
        climb = Math.max(climb, groundMax(data, eye[0], eye[2], 120) + SPINE_AGL_M - eye[1]);
        lowGround = Math.min(lowGround, terrainHeightAt(data, eye[0], eye[2]) - eye[1]);
      }
      if (!Number.isFinite(climb) || climb > riseLimitM) continue;
      for (const eye of shifted) eye[1] += climb;
      const lift = sightlineLift(surfaces, shifted, point, SUMMIT_LIFT_LIMIT_M);
      const cost = radius + 2 * (climb + lift) + 3 * Math.max(0, climb + lift - lowGround - 550);
      if (lift <= SUMMIT_LIFT_LIMIT_M && climb + lift < riseLimitM && (!best || cost < best.cost)) best = { dx, dz, lift: climb + lift, cost };
    }
  }
  return best;
}

// A lateral excursion can cross several terrain posts during one second.
// Enclose every safe altitude with a 60 m/s climb/descent, then smooth a
// moving maximum. Every value in the averaging window still covers the
// original altitude at its centre, including the cue's sightline.
function smoothLookoutAltitude(path, times) {
  const n = times.length, y = Float64Array.from(times, (_, i) => path.eye[i * 3 + 1]);
  for (let i = 1; i < n; i++) y[i] = Math.max(y[i], y[i - 1] - .06 * (times[i] - times[i - 1]));
  for (let i = n - 2; i >= 0; i--) y[i] = Math.max(y[i], y[i + 1] - .06 * (times[i + 1] - times[i]));
  const windowMs = 1800, upper = new Float64Array(n);
  for (let pass = 0; pass < 2; pass++) for (let i = 0, left = 0, right = 0; i < n; i++) {
    while (times[left] < times[i] - windowMs) left++;
    while (right + 1 < n && times[right + 1] <= times[i] + windowMs) right++;
    if (!pass) {
      upper[i] = y[i];
      for (let k = left; k <= right; k++) upper[i] = Math.max(upper[i], y[k]);
    } else {
      let sum = 0, weight = 0;
      for (let k = left; k <= right; k++) {
        const dt = times[Math.min(n - 1, k + 1)] - times[Math.max(0, k - 1)];
        const w = dt * (1 - Math.abs(times[k] - times[i]) / windowMs);
        sum += w * upper[k]; weight += w;
      }
      path.eye[i * 3 + 1] = weight ? sum / weight : y[i];
    }
  }
}

function* clearSummitViews(path, clock, summits, data, bounds, heightRange, ground, surfaces, encounters) {
  // Schedule the excursion in heard seconds. A loud, fast run must not
  // compress a multi-kilometre turn into its loudest few beats.
  const sampleTimes = new Float64Array(path.s.length);
  for (let i = 0, k = 0; i < path.s.length; i++) {
    while (k < clock.keyMarks.length - 2 && path.s[i] > clock.keyMarks[k + 1]) k++;
    const span = clock.keyMarks[k + 1] - clock.keyMarks[k];
    sampleTimes[i] = lerp(clock.keyTimes[k], clock.keyTimes[k + 1], clamp01((path.s[i] - clock.keyMarks[k]) / (span || 1)));
  }
  let shifted = false;
  const ease = u => u ** 3 * (10 + u * (-15 + 6 * u));
  for (const shot of encounters) if (shot.liftM) {
    for (let i = 0; i < path.s.length; i++) {
      const u = clamp01(1 - Math.abs(sampleTimes[i] - shot.timeMs) / 11900);
      path.eye[3 * i + 1] += ease(u) * shot.liftM;
    }
  }
  for (const [index, summit] of summits.entries()) {
    yield;
    const previous = summits[index - 1], next = summits[index + 1];
    const hold = Math.min(1500, (summit.timeMs - (previous?.timeMs ?? -Infinity)) / 4,
      ((next?.timeMs ?? Infinity) - summit.timeMs) / 4);
    const marks = [-1, -.5, 0, .5, 1].map(part => spineTravel(clock, summit.timeMs + part * hold));
    const eyes = marks.map(distance => pathPoseAt(path, distance).eyeM);
    const tagged = summit.point;
    let lift = sightlineLift(surfaces, eyes, tagged, SUMMIT_LIFT_LIMIT_M);
    if (lift > SUMMIT_LIFT_LIMIT_M) {
      const spur = yield* visibleSpur(data, surfaces, eyes, summit);
      if (spur) { summit.point = spur.point; lift = spur.lift; }
    }
    if (lift > SUMMIT_LIFT_LIMIT_M) {
      let best = Infinity;
      for (let dz = -480; dz <= 480; dz += 80) for (let dx = -480; dx <= 480; dx += 80) {
        if (dx === -480) yield;
        const offset = Math.hypot(dx, dz);
        if (!offset || offset > 480 || offset >= best) continue;
        const x = tagged[0] + dx, z = tagged[2] + dz, y = terrainHeightAt(data, x, z);
        if (!Number.isFinite(y) || y < tagged[1] - 65) continue;
        const crown = [x, y + 3, z];
        const required = sightlineLift(surfaces, eyes, crown, SUMMIT_LIFT_LIMIT_M);
        const cost = offset + required + Math.max(0, tagged[1] - y);
        if (required <= SUMMIT_LIFT_LIMIT_M && cost < best) {
          summit.point = crown; lift = required; best = cost;
        }
      }
    }
    const nearestCueMs = Math.min(summit.timeMs - (previous?.timeMs ?? -Infinity), (next?.timeMs ?? Infinity) - summit.timeMs);
    const rampTime = Math.min(33000, .44 * nearestCueMs - hold);
    const lookout = lift > SUMMIT_LIFT_LIMIT_M && (yield* summitLookout(ground, surfaces, bounds, eyes, tagged, rampTime));
    let dx = 0, dz = 0;
    if (lookout) {
      ({ dx, dz, lift } = lookout);
      shifted = true;
    } else lift = Math.min(SUMMIT_LIFT_LIMIT_M, lift);
    if (!lift && !lookout) continue;
    // One broad, smooth climb per reveal. The envelope has zero slope at
    // the start, the plateau and the end. No per-frame occlusion feedback.
    const rampMs = Math.min(rampTime, Math.max(6500, 31 * lift, 6 * Math.hypot(dx, dz)));
    for (let i = 0; i < path.s.length; i++) {
      const delta = Math.abs(sampleTimes[i] - summit.timeMs);
      if (delta >= rampMs + hold) continue;
      const u = delta <= hold ? 1 : 1 - (delta - hold) / rampMs;
      // Quintic interpolation matches position, velocity and acceleration
      // to the low flight and to the brief viewing plateau.
      const weight = ease(u);
      path.eye[3 * i] += dx * weight;
      path.eye[3 * i + 1] += lift * weight;
      path.eye[3 * i + 2] += dz * weight;
    }
  }
  if (shifted && !(yield* clearPath(path, ground, bounds, heightRange, 120, true))) return false;
  // Never blend this safety envelope back into an unchecked lower flight.
  // A tall shoulder needs its whole descent, even past the framing cue.
  smoothLookoutAltitude(path, sampleTimes);
  return true;
}

function spineTravel(route, timeMs) {
  const { keyTimes: t, keyMarks: m } = route;
  if (!(timeMs > t[0])) return m[0];
  if (timeMs >= t.at(-1)) return m.at(-1);
  let lo = 0, hi = t.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (t[mid] <= timeMs) lo = mid; else hi = mid; }
  const span = Math.max(1, t[hi] - t[lo]), u = (timeMs - t[lo]) / span;
  const u2 = u * u, u3 = u2 * u;
  return m[lo] + (3 * u2 - 2 * u3) * (m[hi] - m[lo])
    + span * ((u3 - 2 * u2 + u) * route.keyRates[lo] + (u3 - u2) * route.keyRates[hi]);
}

// The analysis stores whole two-second windows. Let the last approach run
// through the remaining audio, leaving earlier cues at their heard times.
// For recordings longer than the analysis cap, spread the complete route
// across the recording instead of stopping once the samples run out.
function stationTime(now, durationMs, measuredMs) {
  if (!(durationMs > measuredMs)) return now;
  const tail = durationMs - measuredMs, window = Math.max(8000, tail * 3);
  if (window >= durationMs) return now * measuredMs / durationMs;
  return now - tail * smoothstep(durationMs - window, durationMs, now);
}

// Interpolate bearing, not target coordinates. Blending two almost
// opposite aim vectors would look through the eye and whip the horizon.
function turnAim(eye, target, angle, slope, weight) {
  const x = target[0] - eye[0], z = target[2] - eye[2];
  const c = Math.cos(angle * weight), s = Math.sin(angle * weight);
  return [eye[0] + c * x - s * z, lerp(target[1], eye[1] + slope * Math.hypot(x, z), weight),
    eye[2] + s * x + c * z];
}

function riverTurnAt(route, now) {
  const t = route.keyTimes;
  let i = 0, end = t.length - 1;
  while (end - i > 1) {
    const k = (i + end) >> 1;
    if (t[k] <= now) i = k; else end = k;
  }
  return lerp(route.riverLooks[i], route.riverLooks[end], smoothstep(t[i], t[end], now));
}

function distanceAt(route, i, u) {
  const span = route.times[i + 1] - route.times[i], t = u * u, v = t * u;
  return (2 * v - 3 * t + 1) * route.marks[i] + (v - 2 * t + u) * span * route.speeds[i]
    + (3 * t - 2 * v) * route.marks[i + 1] + (v - t) * span * route.speeds[i + 1];
}

/** Apply the planned route with the normal late-admission contract and a
 *  sampled clearance check for the handoff from the rail. */
export function inlandFlightPose(pose, route, movement, { heightAt, baseM = 0, rise01 = 1, drawnHeight = null }) {
  const gain = clamp01(movement.gain);
  if (!gain) return pose;
  const p = clamp01(movement.progress01);
  let i = 0;
  while (i < route.times.length - 2 && p >= route.times[i + 1]) i++;
  const u = clamp01((p - route.times[i]) / (route.times[i + 1] - route.times[i]));
  const heard = movement.timeMs ?? 0;
  const now = route.spine ? stationTime(heard, movement.travelMs, route.keyTimes.at(-1)) : heard;
  const summit = route.summits?.length
    ? route.summits.reduce((a, b) => Math.abs(a.timeMs - now) <= Math.abs(b.timeMs - now) ? a : b) : null;
  const age = summit ? now - summit.timeMs : 0;
  const span = summit ? Math.max(1, age < 0 ? summit.gatherMs : summit.releaseMs) : 1;
  // Near the opening or close the easing window must still land on the
  // actual first and last stations, even when a cue lies a second inside.
  const travelSpan = summit ? Math.max(1, Math.min(span, age < 0
    ? summit.timeMs - route.keyTimes[0] : route.keyTimes.at(-1) - summit.timeMs)) : 1;
  const shoulder = summit ? 1 - smoothstep(0, travelSpan, Math.abs(age)) : 0;
  // Ease the truck through the arrival without stopping its foreground
  // parallax. This clock passes through the original cue and both endpoints.
  const travelMs = now - .46 * age * shoulder * shoulder;
  const travelM = route.spine ? spineTravel(route, travelMs) : distanceAt(route, i, u);
  const flight = pathPoseAt(route.path, travelM);
  const drawnY = drawnHeight ?? ((x, y) => baseM + rise01 * (y - baseM));
  const rising = route.spine && rise01 < 1;
  if (rising) {
    const [x, , z] = flight.eyeM, ground = heightAt(x, z);
    if (!Number.isFinite(ground)) return pose;
    // A lifted segment tracks the smoothed path instead of copying every
    // crag below into camera motion as the world grows. Near the ground
    // keep the original absolute clearance over its rising surface.
    const clearance = Math.min(SPINE_AGL_M, flight.eyeM[1] - ground);
    const shift = drawnY(x, flight.eyeM[1] - clearance, z) + clearance - flight.eyeM[1];
    flight.eyeM[1] += shift;
    flight.targetM[1] += shift;
  }
  const eyeM = blend(pose.eyeM, flight.eyeM, gain);
  const sourceGround = heightAt(eyeM[0], eyeM[2]);
  if (!Number.isFinite(sourceGround)) return pose;
  const groundM = rising ? drawnY(eyeM[0], sourceGround, eyeM[2]) : sourceGround;
  const [h0, h1] = route.heightRange;
  const pad = DEFORM_PAD_M * (h1 > h0 ? clamp01((sourceGround - h0) / (h1 - h0)) ** 2 : 1);
  eyeM[1] = Math.max(eyeM[1], groundM + LOW_CLEAR_M * .8 + pad);
  let target = flight.targetM;
  let kind = route.kinds[i];
  if (route.spine) {
    const shot = route.encounters.find(e => Math.abs(e.timeMs - now) < 6000);
    if (shot) {
      kind = shot.kind;
      if (shot.point) {
        const weight = smoothstep(6000, 1000, Math.abs(shot.timeMs - now));
        const y = rising ? drawnY(...shot.point) : shot.point[1];
        const slope = clamp((y - eyeM[1]) / Math.max(750, distanceXZ(eyeM, shot.point)), -.22, .19);
        target = turnAim(eyeM, target, shot.turn, slope, .72 * weight);
      }
    }
    if (movement.subject === 'river') {
      target = turnAim(eyeM, target, riverTurnAt(route, now), -.16, .4 * movement.subjectWeight);
    }
  }
  if (summit) {
    // Settle just below the crown as the phrase lands, so its shoulders
    // fill the lower frame. Lyrics can extend the look on either side.
    const hold = Math.min(age < 0 ? 700 : 1500, span * .35);
    const envelope = 1 - smoothstep(hold, span, Math.abs(age));
    const distance = distanceXZ(eyeM, summit.point) || 1;
    const crownY = rising ? drawnY(...summit.point) : summit.point[1];
    const headroom = .18 * Math.tan((pose.fovYDeg ?? flight.fovYDeg) * Math.PI / 360);
    const lyric = (movement.lyricKind === 'chorus' ? .65 : .35) * (movement.lyricFocus ?? 0);
    const peakWeight = movement.subject === 'peak' ? .45 * movement.subjectWeight : 0;
    if (envelope > 0) {
      const raw = bearingDelta(eyeM, target, summit.point);
      const angle = raw + 2 * Math.PI * Math.round((summit.turn - raw) / (2 * Math.PI));
      // Two peaks on opposite banks can fall on neighbouring lyric
      // lines. A short interval permits a glance, not a full turn.
      const room = Math.min(1, Math.min(summit.gatherMs, summit.releaseMs) / 9000);
      const weight = room * (envelope + Math.max(peakWeight, lyric) * envelope * (1 - envelope));
      target = turnAim(eyeM, target, angle, (crownY - eyeM[1]) / distance - headroom, weight);
      if (weight > .35) kind = 'summit';
    }
  }
  return { ...pose, eyeM, targetM: blend(pose.targetM, target, gain), songprintOrbit: {
    progress01: p, gain, routeStyle: route.kind, pivotM: route.pivotM, travelM, mode: kind,
    aglM: Math.round(eyeM[1] - groundM),
    principalSlot: route.principalSlot, companionSlot: route.companionSlot,
    landmarks: route.landmarks, from: route.landmarks[i].id, to: route.landmarks[i + 1].id,
  } };
}
