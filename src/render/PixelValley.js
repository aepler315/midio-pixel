import { stereoFieldAt } from '../audio/StereoField.js';
import { createSweepAudio } from '../audio/SongprintSweepAudio.js';
import { clamp01, lerp, smoothstep, hashSeed } from '../utils/math.js';
import { planPixelValley, relativeHeight, valleyRise } from '../world/PixelValley.js';
import { sharedResidency } from './GraphicsResidency.js';

// RGB inks, from the zenith down through the cloud undersides, distant
// moraine, snow in shade and sun, rock, fir belts, reflected sky and bank.
const palettes = [
  '132653 475896 b080aa f59a8b ffcd83 fff7bd 736595 ffa77c ad7a91 895b83 594d80 403d70 8482ac ffb685 ffe8ae 252f59 445380 1a2948 346076 112139 080f22 386283 87c4b3 98ffdc',
  '221945 723475 d85870 ff9252 ffda76 fffacd 9e446c ffab57 bb636b 904666 63345a 43264e ae6574 ff985f fff1b0 2b2046 694464 201c3b 4d3a56 17162e 0c0e21 82405e ffd08c ffe984',
  '071131 143765 246292 459eac 9be3cf fff6d6 254973 61bfb9 38688b 285680 1e3768 16274e 4378a5 87dace d6ffea 101f42 255275 0a1a35 1c445f 07132a 050c20 184776 59aeae 79ffdc',
].map(line => line.split(' ').map(s => parseInt(s, 16)));
const floor = Math.floor, round = Math.round, abs = Math.abs, sin = Math.sin;
function mix(a, b, t) {
  const f = Math.max(0, Math.min(256, round(t * 256))), g = 256 - f;
  return (((a & 0xff00ff) * g + (b & 0xff00ff) * f) >>> 8 & 0xff00ff)
    | (((a & 0xff00) * g + (b & 0xff00) * f) >>> 8 & 0xff00);
}
function rgba(c) { return 0xff000000 | ((c & 255) << 16) | (c & 65280) | (c >>> 16); }
function dice(n) {
  let x = Math.imul(n ^ n >>> 16, 0x45d9f3b);
  x = Math.imul(x ^ x >>> 16, 0x45d9f3b);
  return ((x ^ x >>> 16) >>> 0) / 4294967296;
}
function noise(x, seed) {
  const i = floor(x);
  return lerp(dice(i + seed), dice(i + seed + 1), x - i);
}
function rough(x, seed) {
  return noise(x * .06, seed) * 6 + noise(x * .22, seed + 241) * 3 + noise(x * .76, seed + 63) * 1.7 - 5;
}

function sky(scene) {
  const { w, s, line, rect, time, seed, p, night, sunX, sunY, audio } = scene;
  const sunR = round((12 + 3 * night) * s);
  for (let y = 0; y < line; y++) {
    const f = Math.min(3.99, floor(y / s / 2) * .091);
    const base = mix(p[floor(f)], p[floor(f) + 1], f % 1);
    rect(0, y, w, 1, base);
    const dy = (y - sunY) / s;
    for (let k = 14; k >= 1; k--) {
      const r = k * 5.5;
      if (abs(dy) >= r) continue;
      const reach = round(s * Math.sqrt(r * r - dy * dy));
      rect(sunX - reach, y, 2 * reach + 1, 1, mix(base, p[4], (15 - k) ** 2 * .00195));
    }
  }
  for (let j = 0; j < 115; j++) {
    const x = floor(w * dice(seed + j * 27)), y = floor(s * 70 * dice(seed + j * 71));
    if (y > s * (23 + night * 40) || Math.hypot(x - sunX, y - sunY) < sunR * 2) continue;
    const c = mix(p[1], p[5], .3 + .25 * sin(j + time * 1.5) + night * .25);
    rect(x, y, 1, 1, c);
    if (j % 21 === 0) { rect(x - 1, y, 3, 1, c); rect(x, y - 2, 1, 5, c); rect(x, y, 1, 1, p[5]); }
  }
  for (let y = -floor(sunR); y <= sunR; y++) {
    const r = round(Math.sqrt(sunR * sunR - (abs(y) - .25) ** 2));
    rect(sunX - r, sunY + y, 2 * r + 1, 1, mix(p[5], 0xffffff, night * .65 + audio.treble * .2));
  }
  // Broad islands of cloud break into streamers at the warm edge.
  for (let i = 0; i < 15; i++) {
    const n = seed + 1103 * i;
    const x = (dice(n) * 490 - time * (.42 + dice(n + 13) * .57) % 490 + 490) % 490 - 90;
    const y = 6 + dice(n + 17) * 69, length = 18 + 75 * dice(n + 21);
    const depth = 2 + 13 * dice(n + 35);
    const body = mix(p[1], p[6], .2 + y / 90);
    for (let j = 0; j < length * s; j++) {
      const u = j / s, edge = Math.min(1, u / 24, (length - u) / 18);
      const thickness = round(s * edge * (depth * noise(u / 11, n) + rough(u, n) * .79 - 1));
      if (thickness < 1) continue;
      const base = round(s * (y + floor(noise(u / 25, n + 71) * 2)));
      const left = round(x * s) + j;
      rect(left, base - thickness, 1, thickness, body);
      rect(left, base - Math.min(thickness, round(s * 1.6)), 1, Math.min(thickness, round(s * 1.6)), mix(body, p[7], .48));
      rect(left, base, 1, 1, p[7]);
    }
  }
}

function mountains(scene) {
  const { w, s, plan, time, seed, rise, rect, line, p, audio, sunX } = scene;
  for (let x = 0; x < w; x++) {
    const a = (x + round(time * .55 * s)) / s;
    const k = abs((a / 14) % 30 - 15);
    const y = round(s * (95 - (23 + 13 * rise) * relativeHeight(plan.horizon, k) - rough(a, seed)));
    rect(x, y, 1, line - y, p[8]);
    const y2 = round(s * (106 - 22 * noise(a * .022, seed + 87) + rough(a, seed + 41)));
    rect(x, y2, 1, line - y2, p[9]);
  }
  for (const peak of plan.visible(time)) {
    const { outline } = peak.scan;
    const n = hashSeed(peak.scan.id);
    const summit = outline.indexOf(255);
    const step = 15 + dice(n) * 3;
    const cx = round(peak.x * s);
    const size = (64 + 14 * dice(n + 32)) * (.86 + .48 * rise);
    const base = 115, half = 159;
    if (cx < -half * s || cx >= w + half * s) continue;
    // Side-lit bands run down from local spurs in the measured silhouette.
    // Ripple their contours at three scales to break up straight edges.
    const height = u => {
      const k = u / step + summit;
      const edge = clamp01(1 - Math.max(0, -k, k - 15) / 1.8);
      return (size * (.16 + .84 * relativeHeight(outline, k)) + rough(u, n) * 1.55)
        * edge * smoothstep(0, 33, half - abs(u));
    };
    const light = smoothstep(-34 * s, 34 * s, sunX - cx) * 2 - 1;
    const ice = mix(p[14], 0xffffff, peak.glint * .7 + audio.attack * .25);
    const rock = mix(p[13], p[14], peak.glint * .6 + .24 * audio.sustained);
    const blue = mix(p[12], p[23], peak.glint * .5 + .1 * audio.treble);
    const shades = [p[10], p[11], p[12], blue, mix(p[10], rock, .45), rock, ice];
    const limit = Math.ceil(half * s), ridge = new Float32Array(2 * limit + 1);
    for (let j = -limit; j <= limit; j++) ridge[limit + j] = height(j / s);
    const slopes = new Float32Array(2 * limit + 1);
    const near = round(s * 3), far = round(s * 14);
    for (let j = 0; j < slopes.length; j++) {
      const u = (j - limit) / s;
      const local = ridge[Math.max(0, j - near)] - ridge[Math.min(2 * limit, j + near)];
      const shoulder = ridge[Math.max(0, j - far)] - ridge[Math.min(2 * limit, j + far)];
      slopes[j] = Math.max(-6, Math.min(6, shoulder * .21 + local * .45)) * light
        + (noise(u * .13, n) - .5) * 6 - 1;
    }
    for (let dx = Math.max(-limit, -cx); dx < Math.min(limit, w - cx); dx++) {
      const h = ridge[dx + limit], top = round((base - h) * s);
      if (h < 2) continue;
      const u = dx / s;
      // Fan the spurs out continuously across the summit. A sign flip here
      // would skip an entire wedge of the ridge down the middle of the face.
      const spread = .75 / (21 + abs(u));
      const foot = .10 + noise(u / 25, n) * .19 + noise(u / 6, n + 17) * .07;
      const shadow = .04 + noise(u / 22, n + 6) * .09;
      for (let y = top; y < line; y++) {
        const depth = (y - top) / s;
        const altitude = (base - y / s) / size;
        const r = n + floor(y / s) * 97;
        const chip = dice(r + floor(u * .57)) - .5;
        const j = u / (1 + spread * depth) + 6 * (noise(y / s / 10 + u / 18, n) - .5) + chip * 1.3;
        const face = slopes[Math.max(0, Math.min(2 * limit, limit + round(j * s)))] + chip * 3.2;
        const snow = altitude + (noise(j / 9, n + 39) - .5) * .32 + chip * .10;
        let ink = face > 1 ? snow > .72 ? 6 : snow > .55 ? 5 : 4
          : face > -3 ? snow > .65 ? 3 : 0 : snow > .78 ? 2 : 1;
        if (altitude < foot + chip * .065) ink = 0;
        if (altitude < shadow) ink = 1;
        if (depth < 1 && altitude > .53) ink = 6;
        rect(cx + dx, y, 1, 1, shades[ink]);
      }
    }
  }
}

function fir(scene, x, y, size, ink, lit, key) {
  const { rect } = scene;
  const radius = size * (.13 + .11 * dice(key));
  rect(x, y - size, Math.max(1, round(size / 28)), size, ink);
  for (let j = 2; j < size * .91; j++) {
    const v = j / size;
    const bough = (v * (5 + 3 * dice(key + 2)) + .3 * dice(key + 1)) % 1;
    const r = radius * (.09 + v) * (.38 + .62 * bough);
    const a = round(r * (.61 + .6 * dice(key + 19 * j)));
    const b = round(r * (.65 + .56 * dice(key + 17 * j)));
    rect(x - a, y - size + j, a + b + 1, 1, ink);
    if (a >= 2 && bough > .51) rect(x - a, y - size + j, Math.max(1, round(a * .47)), 1, lit);
  }
}

function foothills(scene) {
  const { seed, rect, w, line, s, time, p, audio } = scene;
  for (let layer = 0; layer < 3; layer++) {
    const n = seed + 235 * layer;
    const offset = round(time * [3, 5, 8][layer] * s);
    const dark = [p[16], p[15], p[17]][layer];
    const pale = [mix(p[16], p[7], .24), p[16], p[18]][layer];
    const gap = layer + 1;
    const ground = u => {
      const k = noise(u / 79, n + 432) * .65 + noise(u / 33, n + 99) * .3 + noise(u / 7, n) * .05;
      return Math.min(line - 1, line - round(((43 - layer * 9) * k ** 2 + 12 - layer * 6) * s));
    };
    for (let x = 0; x < w; x++) {
      const y = ground((x + offset) / s);
      rect(x, y, 1, line - y, dark);
    }
    // Grow on world-space sites. Detail changes keep the same grove.
    const start = floor(offset / s / gap) - 4;
    for (let j = start; j < start + 320 / gap + 9; j++) {
      const u = j * gap + dice(n + j * 31) * gap;
      const tree = round((5 + 8 * layer) * (.16 + .84 * dice(n + j)) * (.26 + noise(u / 24, n + 3)) * s);
      fir(scene, round(u * s) - offset, ground(u) + 2, tree, dark, pale, n + j);
    }
    if (layer === 2) break;
    for (let i = 0; i < 20; i++) {
      const n2 = n + 731 * i;
      const left = round(s * ((dice(n2) * 422 - time * (2 + layer) % 422 + 422) % 422 - 84));
      const base = line - round((6 + 16 * dice(n2 + 72) + 8 * layer + audio.sustained * 3) * s);
      const length = round(s * 75 * dice(n2 + 17));
      rect(left, base, length, 1, pale);
    }
  }
}

function lake(scene) {
  const { buf, w, h, s, line, sunX, p, audio, rect, time, seed } = scene;
  for (let y = line; y < h; y++) {
    const dy = (y - line) / s;
    const q = dy / 56;
    const surface = mix(p[21], p[19], q);
    const row = Math.max(0, line - 1 - round(dy * s * 1.57 + s * q * 8 * sin(time * 2.2 + dy * 4)));
    const slip = round(s * q * 7 * sin(dy * 2.8 + time * 1.7));
    for (let x = 0; x < w; x++) {
      const source = buf[row * w + Math.max(0, Math.min(w - 1, x + slip))];
      const c = ((source & 255) << 16) | (source & 65280) | (source >>> 16 & 255);
      buf[y * w + x] = rgba(mix(c, surface, .26 + q * .65));
    }
    const shimmer = sin(dy * 2.73 + time * 3.2);
    if (shimmer > -.42) {
      const width = round((1 + (.2 + .8 * dice(y)) * (7 + 23 * q) * (.6 + audio.bass)) * s);
      rect(sunX + slip * 2 - floor(width / 2), y, width, 1,
        mix(surface, p[5], .24 + .2 * shimmer + .3 * audio.attack + .22 * audio.sustained));
    }
  }
  for (let i = 0; i < 225; i++) {
    const n = seed + 1591 * i;
    const u = dice(n), v = dice(n + 43), gleam = sin(i + time * 2.6);
    const width = round(s * (1 + (1 + gleam) * (2 + v * 7)));
    const x = floor(w * u + s * 2 * sin(time + i));
    const y = line + floor((h - line) * v * v);
    const bright = abs(x - sunX - (audio.balance ?? 0) * 36 * s) < (18 + 35 * v) * s;
    // The valley's reflected highlights spread apart on a wider recording.
    const shore = abs(abs(x / s - 160) - (25 + 89 * (audio.width ?? 0))) < 19;
    if (shore && gleam > .1 && audio.attack > .035) {
      rect(x, y, width, 1, mix(p[21], x < w / 2 ? p[7] : p[23], .38 + .62 * audio.attack));
      continue;
    }
    rect(x, y, width, 1, bright ? mix(p[21], p[5], .5 + gleam * .4) : mix(p[21], p[22], .19 + .16 * gleam + audio.treble * .14));
  }
}

function foreground(scene) {
  const { w, s, h, time, seed, p, rect, audio } = scene;
  const offset = round(time * 18 * s);
  for (let x = -25; x < w + 25; x++) {
    const i = x + offset, u = i / s;
    const hill = 25 * noise(u / 94, seed + 201) + rough(u, seed + 102);
    const y = h - round((hill - 7) * s);
    if (y > h + 2 * s) continue;
    rect(x, y, 1, h - y, p[20]);
    const j = floor(u / 6);
    if (i === round((j * 6 + 4 * dice(j)) * s)) {
      const t = dice(j + seed);
      const big = noise(j / 11, seed + 70);
      if (big > .54 || t > .81) {
        const height = round(s * (12 + 90 * t * big ** 2));
        fir(scene, x, y + 2, height, p[20], p[17], j);
      }
    }
    if (i % 3 === 0) rect(x, y - floor(4 * s * dice(i)), 1, round(5 * s), p[20]);
    if (dice(i + 247) > .962) {
      const cy = y - round(5 * s * dice(i));
      rect(x, cy, 1, y - cy, p[18]);
      rect(x - 1, cy, round(1.5 * s), 1, mix(p[18], p[7], .65 + .35 * audio.attack));
    }
  }
}

export function paintValley(buf, w, h, plan, time, rise, audio) {
  const s = w / 320, line = round(h * .7);
  const seed = plan.identity & 0x7fffff;
  const phase = rise * 2, i = Math.min(1, floor(phase));
  const p = palettes[i].map((c, k) => mix(c, palettes[i + 1][k], phase - i));
  const sunX = round(w * (.23 + .13 * rise));
  const sunY = round(h * (.29 + .10 * sin(phase * Math.PI * .5) - .1 * rise));
  function rect(x, y, width, height, color) {
    if (x >= w || x + width <= 0 || y >= h || y + height <= 0) return;
    if (width === 1 && height === 1) { buf[y * w + x] = rgba(color); return; }
    const left = Math.max(0, x), right = Math.min(w, x + width), end = Math.min(h, y + height);
    const c = rgba(color);
    for (let r = Math.max(0, y); r < end; r++) {
      if (width === 1) buf[r * w + x] = c;
      else buf.fill(c, r * w + left, r * w + right);
    }
  }
  const scene = { buf, w, h, rect, s, line, seed, time, plan, rise, audio, p, sunX, sunY, night: Math.max(0, phase - 1) };
  sky(scene);
  mountains(scene);
  foothills(scene);
  lake(scene);
  foreground(scene);
}

let serial = 0;
export class PixelValley {
  constructor(residency = sharedResidency()) {
    this.key = 'pixel-valley:' + ++serial;
    this.residency = residency;
    this.audio = {};
  }

  draw(canvas, sim) {
    const ctx = canvas.getContext('2d');
    const { width: w, height: h } = canvas;
    const ms = Math.max(0, sim.heardTimeMs ?? 0);
    const duration = sim.conductor?.durationMs || sim.durationMs || sim.biomes?.durationMs || 1;
    const print = sim.biomes?.songprintWeatherPrint;
    const seed = sim.songSeed ?? 0;
    if (!this.plan || this.print !== print || this.seed !== seed) {
      this.plan = planPixelValley(print, seed, sim.biomes?.valleyDefaultSeed);
      this.print = print;
      this.seed = seed;
    }
    const through = sim.biomes?.analyzedThroughMs;
    if (this.sim !== sim || this.curves !== sim.energyCurves || this.through !== through || this.events !== sim.conductor?.timeline) {
      this.sample = createSweepAudio(sim, print?.fable);
      this.sim = sim;
      this.curves = sim.energyCurves;
      this.events = sim.conductor?.timeline;
      this.through = through;
    }
    this.sample(this.audio, ms, false, 0);
    Object.assign(this.audio, stereoFieldAt(sim.stereoField, ms));
    if (this.image?.width !== w || this.image?.height !== h) {
      this.dispose();
      const reservation = this.residency.reserve({ key: this.key, bytes: w * h * 4, owner: 'pixel-valley', evictable: false });
      if (!reservation) return false;
      try {
        const image = ctx.createImageData(w, h);
        if (!this.residency.commit(reservation, image)) return false;
        this.image = image;
        this.buf = new Uint32Array(image.data.buffer);
      } catch (e) {
        this.residency.releaseReservation(reservation);
        throw e;
      }
    }
    const rise = valleyRise(ms, duration);
    const admitted = sim.biomes?.songprintAdmittedMs;
    const opening = sim.biomes?.valleyOpeningSeed;
    const blend = print && Number.isFinite(opening) && admitted > 0
      ? smoothstep(admitted, admitted + 2800, ms) : 1;
    if (blend < 1) {
      if (this.opening?.identity !== opening) this.opening = planPixelValley(null, opening);
      paintValley(this.buf, w, h, this.opening, ms / 1000, rise, this.audio);
    }
    // Seeks sample the same two plans at the same heard time. Only reserve
    // the second raster during the short hand-off to a complete analysis.
    if (blend > 0 && blend < 1) {
      const key = this.key + ':opening';
      if (!this.previous) {
        const r = this.residency.reserve({ key, bytes: this.buf.byteLength, owner: 'pixel-valley', evictable: false });
        if (r) {
          const copy = new Uint32Array(this.buf.length);
          if (this.residency.commit(r, copy)) this.previous = copy;
        }
      }
      this.previous?.set(this.buf);
    } else this.releaseOpening();
    if (blend > 0 && (blend >= .5 || this.previous)) {
      paintValley(this.buf, w, h, this.plan, ms / 1000, rise, this.audio);
      if (this.previous) {
        for (let i = 0; i < this.buf.length; i++) this.buf[i] = 0xff000000 | mix(this.previous[i], this.buf[i], blend);
      }
    }
    ctx.putImageData(this.image, 0, 0);
    return true;
  }

  releaseOpening() {
    if (!this.previous) return;
    this.residency.release(this.key + ':opening');
    this.previous = null;
  }

  dispose() {
    this.releaseOpening();
    this.residency.release(this.key);
    this.buf = this.image = null;
  }
}
