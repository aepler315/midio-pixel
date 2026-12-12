// Glacial overdeepening of gentle reaches along the existing drainage.
// The outlet sill fixes one water level. Its submerged profile and shore
// use the same stations as the erosion, bank atlas and physical sampler.
import { clamp01, lerp } from '../../utils/math.js';

const ease = t => { const u = clamp01(t); return u * u * (3 - 2 * u); };
const range = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function openReach(river, i, halfM, massifs, arc) {
  const pts = river.points, mid = pts[i];
  if (mid.area < 100 || mid.gorge > .2 || mid.relief > 400) return null;
  let first = i, last = i;
  while (first && arc[first] > arc[i] - halfM) first--;
  while (last + 1 < pts.length && arc[last] < arc[i] + halfM) last++;
  const a = pts[first], b = pts[last], lengthM = arc[last] - arc[first];
  if (arc[first] < 650 || arc.at(-1) - arc[last] < 650 || a.bed - b.bed > .009 * lengthM
    || range(a, b) < .72 * lengthM || range(a, mid) < .7 * halfM || range(mid, b) < .7 * halfM) return null;
  // Stay clear of the surveyed rock and of confluences. Transverse
  // spillways across a different, lower channel would split the network.
  if (massifs.some(m => range(m, mid) < 1.25 * m.radiusM + halfM + 400)) return null;
  return { river, first, i, last, mid, arc, lengthM };
}

function clearOfChannels({ river, mid, i, arc, lengthM }, rivers) {
  for (const r of rivers) {
    for (let k = 0; k < r.points.length; k++) {
      if (r === river && Math.abs(arc[i] - arc[k]) < lengthM * 1.25) continue;
      const p = r.points[k];
      if (Math.abs(mid.x - p.x) < lengthM * .65 && range(mid, p) < lengthM * .65) return false;
    }
  }
  return true;
}

function overdeepen({ river, first, last, mid, arc, lengthM }, reliefM, heightAt, character) {
  const points = river.points, a = points[first], b = points[last];
  const waterM = mid.bed;
  // A broad middle, narrowing into the incoming channel and outlet.
  // The surrounding eroded walls squeeze the shoreline at each spur.
  const radius = Math.min(.16 * lengthM, 245 + 142 * character.relief + .26 * mid.floorM);
  let widthM = 0;
  for (let k = first; k <= last; k++) {
    const p = points[k], before = points[k - 1], after = points[k + 1];
    const chord = range(before, after) || 1;
    const nx = (after.z - before.z) / chord, nz = (before.x - after.x) / chord;
    const u = (arc[k] - arc[first]) / lengthM;
    const shape = ease(Math.min((u - .16) / .31, (.84 - u) / .27));
    const flank = side => heightAt(p.x + side * radius * nx, p.z + side * radius * nz);
    const rise = Math.max(0, Math.max(flank(-1), flank(1)) - heightAt(p.x, p.z)) * reliefM;
    const shore = radius * lerp(1, .52, ease(rise / 130));
    p.lakeRadiusM = lerp(p.channelM, Math.max(p.channelM, shore), shape);
    p.lakeDepthM = shape * (10 + .06 * p.lakeRadiusM);
    widthM = Math.max(widthM, 2 * p.lakeRadiusM);
    const level = ease(Math.min(u, 1 - u) / .16);
    p.bed = level === 1 ? waterM : lerp(u < .5 ? a.bed : b.bed, waterM, level);
  }
  return { id: 'lake-' + river.id, river: river.id, x: mid.x, z: mid.z, waterM, lengthM, widthM,
    from: [a.x, a.z], to: [b.x, b.z] };
}

/** Prefer broad, high valleys close to the route. Reject a poor site
 * instead of forcing a lake into a gorge or cutting off another river. */
export function* inlandLakeSteps(rivers, field, design, massifs, heightAt) {
  const sites = [], path = design.spine?.points;
  const halfM = 1200 + 530 * field.character.activity;
  for (const river of rivers) {
    if (river.areaKm2 < 150) continue;
    const pts = river.points, arc = new Float64Array(pts.length);
    for (let k = 1; k < pts.length; k++) arc[k] = arc[k - 1] + range(pts[k - 1], pts[k]);
    for (let i = 10; i < pts.length - 10; i += 12) {
      const site = openReach(river, i, halfM, massifs, arc);
      if (!site) continue;
      const p = site.mid;
      let access = Infinity;
      if (path) {
        for (let j = 0; j < path.length; j += 6) access = Math.min(access, range(p, path[j]));
      } else access = Math.hypot(p.x, p.z) * .45;
      if (access > 11000) continue;
      site.cost = access + 48 * (pts[site.first].bed - pts[site.last].bed)
        + 4 * Math.abs(p.relief - 110) - Math.min(400, p.floorM);
      sites.push(site);
    }
    yield 'basins';
  }
  sites.sort((a, b) => a.cost - b.cost);
  for (let k = 0; k < Math.min(sites.length, 64); k++) {
    if (clearOfChannels(sites[k], rivers)) return [overdeepen(sites[k], design.reliefM, heightAt, field.character)];
    if (k % 8 === 7) yield 'spillways';
  }
  return [];
}
