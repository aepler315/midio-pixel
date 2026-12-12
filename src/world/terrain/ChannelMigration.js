// Migrate an eroded drainage line across its available floodplain. Bend flow
// loads the outside bank downstream of the apex; a high or confined bank
// resists retreat. Positions are relative to the routed valley throughout.
export function migrateChannel(points, cellM, heightAt, reliefM, erodibility) {
  const n = points.length, moved = points.map(p => ({ ...p }));
  if (n < 3) return moved;
  const arc = new Float64Array(n);
  for (let i = 1; i < n; i++) arc[i] = arc[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  const left = new Float64Array(n), right = new Float64Array(n), normalX = new Float64Array(n), normalZ = new Float64Array(n);
  const mobility = new Float64Array(n), bankBias = new Float64Array(n), before = new Int32Array(n), after = new Int32Array(n);
  let a = 0, b = 1;
  for (let i = 1; i < n - 1; i++) {
    const p = points[i], width = p.channelM;
    const reach = Math.max(.85 * cellM, 2.5 * width);
    while (a < i - 1 && arc[a + 1] < arc[i] - reach) a++;
    while (a > 0 && arc[a] > arc[i] - reach) a--;
    while (b < n - 1 && arc[b] < arc[i] + reach) b++;
    while (b > i + 1 && arc[b - 1] > arc[i] + reach) b--;
    before[i] = a; after[i] = b;
    const dx = points[b].x - points[a].x, dz = points[b].z - points[a].z, chord = Math.hypot(dx, dz) || 1;
    const nx = normalX[i] = -dz / chord, nz = normalZ[i] = dx / chord;
    const slope = Math.max(0, points[a].bed - points[b].bed) / Math.max(1, arc[b] - arc[a]);
    const pin = Math.min(1, arc[i] / reach, (arc[n - 1] - arc[i]) / reach);
    const room = Math.min(4.5 * width, Math.max(0, p.floorM - width)) * pin * pin * (3 - 2 * pin);
    const centre = heightAt(p.x, p.z);
    // Check both the intervening slope and the far side, so a low point
    // beyond a spur cannot pull the river through the divide.
    const roomOn = sign => {
      const sx = sign * room * nx, sz = sign * room * nz;
      const rise = reliefM * Math.max(0, heightAt(p.x + sx * .5, p.z + sz * .5) - centre, heightAt(p.x + sx, p.z + sz) - centre);
      return room / (1 + (rise / (3 + .045 * width)) ** 2);
    };
    left[i] = roomOn(1); right[i] = roomOn(-1);
    bankBias[i] = (left[i] - right[i]) / Math.max(1, room);
    // The same rock coefficient that set stream-power incision also slows
    // lateral retreat in hard outcrops. Loose hillslope deposits cover it.
    const rock = p.erodibility ?? 1, cover = Math.max(0, p.colluviumM ?? 0);
    const bankErodibility = rock + (1.2 - rock) * cover / (2 + cover);
    mobility[i] = erodibility * bankErodibility * (1 - .96 * p.gorge) * (.35 + .65 * p.broad) / (1 + 40 * slope);
  }
  const offsets = new Float64Array(n);
  for (let epoch = 0; epoch < 6; epoch++) {
    let bendFlow = 0;
    for (let i = 1; i < n - 1; i++) {
      const p = moved[i], u = moved[before[i]], v = moved[after[i]], width = p.channelM;
      const ux = p.x - u.x, uz = p.z - u.z, vx = v.x - p.x, vz = v.z - p.z;
      const incoming = Math.hypot(ux, uz), outgoing = Math.hypot(vx, vz), chord = Math.hypot(ux + vx, uz + vz);
      const curvature = 2 * (ux * vz - uz * vx) / Math.max(1, incoming * outgoing * chord);
      const bend = Math.max(-1, Math.min(1, 3 * width * curvature));
      // Secondary flow carries momentum for several channel widths. This
      // shifts erosion downstream and leaves sediment on the inner bank.
      bendFlow += (bend - bendFlow) * -Math.expm1(-(arc[i] - arc[i - 1]) / (5 * width));
      const t = incoming / Math.max(1, incoming + outgoing);
      const cut = (u.x + (v.x - u.x) * t - p.x) * normalX[i] + (u.z + (v.z - u.z) * t - p.z) * normalZ[i];
      const erosion = mobility[i] * width * (-1.05 * bendFlow + .22 * bankBias[i]);
      offsets[i] = Math.max(-right[i], Math.min(left[i], offsets[i] + erosion + .18 * cut));
    }
    for (let i = 1; i < n - 1; i++) {
      moved[i].x = points[i].x + normalX[i] * offsets[i];
      moved[i].z = points[i].z + normalZ[i] * offsets[i];
    }
  }
  return moved;
}

// Return the location on c..d. A shared endpoint is a valid junction.
function crossing(a, b, c, d) {
  const ax = b.x - a.x, az = b.z - a.z, bx = d.x - c.x, bz = d.z - c.z;
  const det = ax * bz - az * bx;
  if (!det) return -1;
  const t = ((c.x - a.x) * bz - (c.z - a.z) * bx) / det;
  if (!(t > 1e-8 && t < 1 - 1e-8)) return -1;
  const u = ((c.x - a.x) * az - (c.z - a.z) * ax) / det;
  return u > 1e-8 && u < 1 - 1e-8 ? u : -1;
}

// Two channels migrating across the same open floor can cross before the
// old lattice junction, then braid back and forth on their way to it.
// Meet at the first intersection in that approach. Snap to a receiving
// station so every later step (including the sediment budget) sees one
// shared water level. A high, separate reach keeps its own path.
export function joinMigratedMouth(points, parent, junction) {
  const end = points.length - 1;
  let start = end, distance = 0;
  while (start > 2 && distance < 1800) {
    distance += Math.hypot(points[start].x - points[start - 1].x, points[start].z - points[start - 1].z);
    start--;
  }
  const lo = Math.max(1, junction - 96), hi = Math.min(parent.length - 1, junction + 96);
  for (let i = start + 1; i <= end; i++) {
    const a = points[i - 1], b = points[i];
    for (let j = lo; j <= hi; j++) {
      const c = parent[j - 1], d = parent[j], u = crossing(a, b, c, d);
      if (u < 0) continue;
      const q = u < .5 ? c : d;
      // Snapping a level backwater a few metres upstream can raise its
      // datum by centimetres. Carry the backwater up to the first higher
      // station, preserving downstream order through a short tributary.
      if (Math.abs(q.bed - b.bed) > 10 || q.bed > points[start].bed + .5) continue;
      // A very short, turned-back last segment would itself create a
      // fold. Omit the redundant post inside the receiving channel.
      const k = i - 1 > start && Math.hypot(q.x - a.x, q.z - a.z) < .55 * q.channelM ? i - 1 : i;
      points.length = k + 1;
      Object.assign(points[k], { x: q.x, z: q.z, bed: q.bed });
      for (let m = k - 1; m >= 0 && points[m].bed < q.bed; m--) points[m].bed = q.bed;
      return;
    }
  }
}

// Water takes a cutoff where the migrated centreline crosses itself.
// Nested loops can span many widths even without a local reversal. Scan
// the outer loop first and carry the original longitudinal profile across
// its neck. Preserve the station count so incoming tributaries stay pinned.
export function cutOffChannelFolds(routed, points) {
  const n = points.length;
  for (let i = 0; i < n - 3; i++) {
    const a = points[i], b = points[i + 1];
    const xmin = Math.min(a.x, b.x), xmax = Math.max(a.x, b.x);
    for (let j = Math.min(i + 64, n - 2); j >= i + 2; j--) {
      const c = points[j], d = points[j + 1];
      if ((c.x < xmin && d.x < xmin) || (c.x > xmax && d.x > xmax) || crossing(a, b, c, d) < 0) continue;
      const lo = Math.max(0, i - 2), hi = Math.min(n - 1, j + 3);
      const from = points[lo], to = points[hi], arc = [0];
      for (let k = lo + 1; k <= hi; k++) {
        const p = routed[k], prev = routed[k - 1];
        arc.push(arc.at(-1) + Math.max(.01, Math.hypot(p.x - prev.x, p.z - prev.z)));
      }
      for (let k = lo + 1; k < hi; k++) {
        const t = arc[k - lo] / arc.at(-1);
        points[k].x = from.x + t * (to.x - from.x);
        points[k].z = from.z + t * (to.z - from.z);
      }
      break;
    }
  }
}
