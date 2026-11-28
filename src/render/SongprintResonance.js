import { clamp01, lerp } from '../utils/math.js';
import { sweepTools } from './SongprintSweepEntities.js';

const TAU = Math.PI * 2;
const RAYS = 90;

// Sample the original cumulative field once. Even a long recording needs
// only one screen's worth of contours. Boundary zero is the growth centre.
function makePlate({ growth, inks }) {
  const { slices, stride, field, rays } = growth;
  // Subdivide very short prints for deformation, but etch only the real
  // slice boundaries. In longer prints one strip can represent a group.
  const subdivisions = Math.max(1, Math.ceil(12 / slices));
  const rings = Math.min(54, slices * subdivisions);
  const count = (rings + 1) * RAYS;
  const plate = {
    rings, subdivisions, radius: new Float32Array(count), x: new Float32Array(count), y: new Float32Array(count),
    sin: new Float32Array(RAYS), cos: new Float32Array(RAYS), light: new Float32Array(RAYS),
    crest: new Float32Array(rings + 1), inks: [],
  };
  for (let j = 0; j < RAYS; j++) {
    plate.sin[j] = Math.sin(TAU * j / RAYS);
    plate.cos[j] = Math.cos(TAU * j / RAYS);
    const source = Math.floor(j * rays / RAYS) * stride;
    for (let i = 0; i <= rings; i++) {
      const index = i * slices / rings, lo = Math.floor(index);
      plate.radius[i * RAYS + j] = lerp(field[source + lo], field[source + Math.min(slices, lo + 1)], index - lo);
    }
  }
  for (let i = 0; i <= rings; i++) plate.inks.push(inks[Math.max(0, Math.floor((i - .5) * slices / rings))]);
  return plate;
}

function fit(plate, w, h) {
  const { rings, radius, sin, cos } = plate;
  const tilt = w >= h ? .62 : .94;
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (let j = 0; j < RAYS; j++) {
    const r = radius[rings * RAYS + j];
    const x = r * (sin[j] - .23 * cos[j]), y = r * (-cos[j] * tilt - .17 * sin[j]);
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  const scale = Math.min(.91 * w / (right - left), .70 * h / (bottom - top));
  const cy = h * .54 - scale * (top + bottom) * .5;
  return { w, h, tilt, scale, depth: Math.min(w, h), cx: w * .5 - scale * (left + right) * .5, cy,
    baseY: cy + scale * bottom, span: scale * (right - left) };
}

function ink(rgb, gain, lift = 0, alpha = 1) {
  const channel = c => Math.round(Math.min(255, c * gain + lift));
  return 'rgba(' + channel(rgb[0]) + ',' + channel(rgb[1]) + ',' + channel(rgb[2]) + ',' + alpha + ')';
}

function curve(ctx, plate, ring, start = 0, steps = RAYS, offsetY = 0) {
  const base = ring * RAYS;
  for (let t = 0; t <= steps; t++) {
    const vertex = base + (start + t + RAYS) % RAYS;
    const x = plate.x[vertex], y = plate.y[vertex] + offsetY;
    if (t) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
}

// Both ends of a reflection vanish into its contour. The local surface
// normal gives its width, even where the ink turns back towards itself.
function filament(ctx, plate, ring, start, steps, width) {
  const base = ring * RAYS;
  const first = Math.floor(start), mix = start - first;
  ctx.beginPath();
  if (mix === 0) curve(ctx, plate, ring, first, steps);
  else for (let t = 0; t <= steps; t++) {
    const j = (first + t + RAYS) % RAYS, next = base + (j + 1) % RAYS;
    const x = lerp(plate.x[base + j], plate.x[next], mix), y = lerp(plate.y[base + j], plate.y[next], mix);
    if (t) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  for (let t = steps; t >= 0; t--) {
    const j = (first + t + RAYS) % RAYS;
    const left = base + (j + RAYS - 1) % RAYS, right = base + (j + 1) % RAYS;
    const dx = plate.x[right] - plate.x[left], dy = plate.y[right] - plate.y[left];
    const v = t / steps;
    const thickness = width * 4 * v * (1 - v) / (Math.hypot(dx, dy) || 1);
    ctx.lineTo(lerp(plate.x[base + j], plate.x[right], mix) - dy * thickness,
      lerp(plate.y[base + j], plate.y[right], mix) + dx * thickness);
  }
  ctx.closePath(); ctx.fill();
}

function relief(plate, layout, score, scan, active) {
  const { rings, sin, cos, radius } = plate;
  const { scale, tilt, depth, cx, cy } = layout;
  const audio = scan.withAudio;
  const bass = audio ? scan.bass : 0, held = audio ? scan.sustained : 0;
  const phase = scan.phase % TAU, sx = Math.sin(phase), sy = Math.cos(phase);
  for (let j = 0; j < RAYS; j++) {
    const dot = .5 + .5 * (sin[j] * sx + cos[j] * sy);
    plate.light[j] = dot * dot;
  }
  for (let i = 0; i <= rings; i++) {
    const u = i / rings;
    const distance = u - active;
    const fold = Math.exp(-distance * distance / .015);
    let wave = 0;
    if (audio) for (const { ageSec, strength, layerIndex } of scan.impacts) {
      const origin = layerIndex / score.growth.slices;
      const d = Math.abs(u - origin) - .46 * ageSec;
      const front = Math.max(0, 1 - Math.abs(d) / .069);
      const trough = Math.max(0, 1 - Math.abs(d + .08) / .085);
      wave += strength * (1 - ageSec / 1.2) ** 2 * (front * front - .36 * trough * trough);
    }
    wave = Math.tanh(wave);
    plate.crest[i] = wave;
    for (let j = 0; j < RAYS; j++) {
      const k = i * RAYS + j, r = radius[k], facing = plate.light[j];
      // The pith and the printed outline anchor the surface. Low sound pushes
      // a broad fold towards the light; a transient travels in both directions.
      const foot = Math.min(1, u * 9);
      const dome = .073 * Math.sin(Math.PI * u) * (.50 + .50 * cos[j]);
      const height = foot * (fold * (.017 + .18 * bass + .105 * held) * (.28 + .72 * facing)
        + wave * .21 * (.38 + .62 * facing));
      // A held phrase opens the entire plate about its pith. A strike can
      // then pass through a surface which is already carrying that load.
      plate.x[k] = cx + scale * r * (sin[j] - (.23 + .07 * held) * cos[j]) + depth * height * .33;
      plate.y[k] = cy + scale * r * (-cos[j] * (tilt + .12 * held) - .17 * sin[j]) - depth * (dome + height);
    }
  }
}

function drawMaterial(ctx, plate, layout, scan) {
  const { rings, inks, crest } = plate, { w, h, depth } = layout;
  const rim = inks[rings], body = depth * (.026 + .031 * (scan.withAudio ? scan.sustained : 0));
  ctx.save();
  ctx.translate(w * .5, layout.baseY + .9 * body);
  ctx.scale(.61 * layout.span, depth * .073);
  const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  shadow.addColorStop(0, 'rgba(0,0,3,.84)'); shadow.addColorStop(.63, 'rgba(0,0,3,.36)');
  shadow.addColorStop(1, 'rgba(0,0,3,0)');
  ctx.fillStyle = shadow; ctx.fillRect(-1, -1, 2, 2); ctx.restore();
  ctx.beginPath(); curve(ctx, plate, rings, 0, RAYS, body * 1.55);
  ctx.fillStyle = '#020408'; ctx.fill();
  for (let n = 4; n >= 1; n--) {
    ctx.beginPath(); curve(ctx, plate, rings, 0, RAYS, body * n / 4);
    ctx.fillStyle = ink(rim, .18 + .055 * (4 - n), 4); ctx.fill();
    ctx.lineWidth = Math.max(.7, depth * .0018); ctx.strokeStyle = ink(rim, .58, 8, .75); ctx.stroke();
  }
  // Outer to inner overdraw lets a lifted inner lip occlude its neighbours.
  // Each face has its own actual slice ink, with a common grazing light.
  for (let i = rings; i >= 1; i--) {
    const rgb = inks[i], wave = Math.max(0, crest[i]), u = i / rings;
    const light = ctx.createLinearGradient(w * .13, h * .78, w * .83, h * .23);
    light.addColorStop(0, ink(rgb, .28, 4));
    light.addColorStop(.28, ink(rgb, .66 + .16 * wave, 6));
    light.addColorStop(.49, ink(rgb, .32, 4));
    light.addColorStop(.72, ink(rgb, .92 + .32 * wave, 6));
    light.addColorStop(1, ink(rgb, .45, 7));
    ctx.beginPath(); curve(ctx, plate, i); ctx.closePath();
    if (i > 1) { curve(ctx, plate, i - 1); ctx.closePath(); }
    ctx.fillStyle = light; ctx.fill('evenodd');
    if (i % plate.subdivisions) continue;
    ctx.beginPath(); curve(ctx, plate, i);
    ctx.lineWidth = Math.max(.65, depth * (.0016 + .0016 * u));
    ctx.strokeStyle = ink(rgb, .22, 2); ctx.stroke();
    ctx.fillStyle = ink(rgb, 1.04 + wave, 23 + wave * 60, .89);
    filament(ctx, plate, i, RAYS - 23, 48, Math.max(.85, depth * (.0032 + .004 * wave)));
  }
}

function headAt(plate, ring, phase) {
  const sector = phase / TAU * RAYS, j = Math.floor(sector), t = sector - j;
  const fraction = ring * plate.rings, i = Math.floor(fraction), mix = fraction - i;
  const a = i * RAYS, b = Math.min(i + 1, plate.rings) * RAYS;
  const left = j % RAYS, right = (j + 1) % RAYS;
  const read = array => lerp(lerp(array[a + left], array[a + right], t),
    lerp(array[b + left], array[b + right], t), mix);
  return [read(plate.x), read(plate.y)];
}

function halfwayAlongRay({ rows, outerRadius }) {
  const target = .5 * outerRadius;
  let lo = 0, hi = rows.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid].r1 < target) lo = mid + 1; else hi = mid;
  }
  const { r0, r1 } = rows[lo];
  return (lo + (target - r0) / (r1 - r0 || 1)) / rows.length;
}

export function drawSongprintResonance(ctx, { w, h }, score, scan, { entities = true } = {}) {
  const plate = score.resonance ??= makePlate(score);
  if (plate.layout?.w !== w || plate.layout.h !== h) plate.layout = fit(plate, w, h);
  const { depth } = plate.layout, { rings, inks } = plate;
  const active = scan.withAudio ? clamp01(scan.activeIndex / score.growth.slices) : halfwayAlongRay(scan);
  const phase = scan.phase % TAU, head = phase / TAU * RAYS;
  const rgb = inks[Math.round(active * rings)];
  const treble = scan.withAudio ? scan.treble : 0;
  relief(plate, plate.layout, score, scan, active);
  const backdrop = ctx.createRadialGradient(w * .58, h * .52, 0, w * .53, h * .52, Math.max(w, h) * .69);
  backdrop.addColorStop(0, ink(rgb, .22, 8)); backdrop.addColorStop(.53, ink(rgb, .075, 5));
  backdrop.addColorStop(1, '#05070c');
  ctx.fillStyle = backdrop; ctx.fillRect(0, 0, w, h);
  ctx.lineJoin = 'round';
  drawMaterial(ctx, plate, plate.layout, scan);

  // Light catches a short arc on each moving wave. The brightest cut belongs
  // to the current layer. Treble lengthens and sharpens that cut.
  for (let i = 1; i <= rings; i++) {
    const load = Math.max(0, plate.crest[i]);
    const focus = Math.max(0, 1 - Math.abs(i - active * rings));
    if (load < .045 && !focus) continue;
    const strength = Math.max(focus, load);
    const span = Math.round(5 + 19 * load + focus * 10 * treble);
    ctx.fillStyle = ink(inks[i], 1.18, 38 + 64 * load, .37 * strength);
    filament(ctx, plate, i, head - span, span * 2, depth * (.011 + .026 * load));
    ctx.fillStyle = ink(inks[i], 1.22, 60 + 76 * load + 32 * treble, .96 * Math.sqrt(strength));
    filament(ctx, plate, i, head - span, span * 2, Math.max(1, depth * (.003 + .005 * load)));
  }
  const sourceBands = rings / plate.subdivisions;
  for (const tracer of sweepTools(scan, sourceBands, entities)) {
    const start = Math.round(RAYS * tracer.travel);
    const edge = (tracer.band + 1) * plate.subdivisions;
    ctx.beginPath(); curve(ctx, plate, edge, start, 2 + Math.round(3 * tracer.strike));
    ctx.lineWidth = Math.max(1, depth * (.002 + .003 * tracer.strike));
    ctx.strokeStyle = ink(inks[edge], 1.2, 31 + 81 * tracer.strike, tracer.opacity); ctx.stroke();
  }
  ctx.beginPath();
  for (let i = 0; i <= rings; i++) {
    const [x, y] = headAt(plate, i / rings, phase);
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.strokeStyle = 'rgba(248,239,215,.53)'; ctx.lineWidth = Math.max(.8, depth * .0015); ctx.stroke();
  const [x, y] = headAt(plate, active, phase);
  const flare = depth * (.028 + .094 * (scan.withAudio ? scan.attack : 0));
  const glow = ctx.createRadialGradient(x, y, 0, x, y, flare);
  glow.addColorStop(0, ink(rgb, 1.2, 110, .93)); glow.addColorStop(.23, ink(rgb, 1.4, 50, .38));
  glow.addColorStop(1, ink(rgb, 1.2, 20, 0));
  ctx.fillStyle = glow; ctx.fillRect(x - flare, y - flare, 2 * flare, 2 * flare);
  ctx.beginPath(); ctx.arc(x, y, Math.max(1.5, depth * .0033), 0, TAU);
  ctx.fillStyle = '#fff1d9'; ctx.fill();
}
