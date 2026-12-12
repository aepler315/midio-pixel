// The native title vista is cached once per grid, then released before
// analysis. Only the star brightness changes at idle.
import { mulberry32 } from '../utils/math.js';
import { pixelStarShape } from '../render/PixelEffects.js';
import { CanvasBuffers } from '../render/CanvasResidency.js';

export const STAR_COUNT = 140;
export const NEBULA_COUNT = 3;

/** Build the deterministic starfield + nebula layout for a given seed. */
export function buildBackdropLayout(seed = 1, w = 1280, h = 720) {
  const rand = mulberry32(seed >>> 0);
  const stars = [];
  for (let i = 0; i < STAR_COUNT; i++) {
    stars.push({
      x: rand() * w,
      y: rand() * h,
      r: 0.4 + rand() * 1.3,
      phase: rand() * Math.PI * 2,
      speed: 0.6 + rand() * 1.4,
      hue: rand() < 0.5 ? 0 : 200 + rand() * 60, // warm gold vs cool blue
    });
  }
  const nebulae = [];
  for (let i = 0; i < NEBULA_COUNT; i++) {
    nebulae.push({
      x: rand() * w,
      y: rand() * h * 0.6,
      r: 120 + rand() * 160,
      hue: rand() * 360,
      alpha: 0.05 + rand() * 0.05,
    });
  }
  return { stars, nebulae };
}

const SKY = ['#141833', '#1b2041', '#262548', '#382c51', '#503353', '#6e3e5b',
  '#8d4a61', '#ad5864', '#cc6962', '#e37c61', '#f79566', '#ffae70', '#ffbd7a'];
const MOUNTAINS = [
  ['#a4585f', '#d97764', '#eb956c'],
  ['#804560', '#b2565e', '#ffad75'],
  ['#573459', '#8d4957', '#dc7961'],
  ['#382b50', '#5c3855', '#9c5360'],
  ['#242340', '#393154', '#71425b'],
];
const SEA = ['#bd5962', '#a25062', '#8d4760', '#733e5e', '#5c395b', '#443456', '#363051'];

// A few irregular outcrops at different wavelengths. As each ridge recedes
// it loses its darkest colours, leaving the saddles visible through haze.
function ridge(u, i) {
  const offset = 16 * i + u;
  const spine = Math.abs(Math.sin(offset * 13)) * 0.06 + Math.sin(offset * 45) * 0.016
    + Math.sin(offset * 141) * 0.008 + Math.sin(offset * 401) * 0.003;
  const crest = i === 1 ? 0.84 : i === 2 ? 0.57 : i === 3 ? 0.93 : 0.44;
  const summit = Math.max(0, 0.22 - Math.abs(u - crest) * 1.44);
  return 0.495 + i * 0.058 + spine - summit - Math.abs(u - 0.705) * 0.49;
}

function paintVista(ctx, w, h, seed, layout) {
  const random = mulberry32(seed);
  const sunX = Math.round(w * 0.71), sunY = Math.round(h * 0.34), sea = Math.round(h * 0.71);
  const px = Math.max(1, Math.round(h / 220));
  for (let y = 0; y <= sea; y++) {
    const band = y / (h * 0.48) * SKY.length;
    const step = Math.min(SKY.length - 1, Math.floor(band));
    ctx.fillStyle = SKY[step];
    ctx.fillRect(0, y, w, 1);
    const edge = band - step;
    if (edge > 0.83 && step < SKY.length - 1) {
      ctx.fillStyle = SKY[step + 1];
      for (let x = (y % 2) * px; x < w; x += 2 * px) if (random() < (edge - 0.83) * 5) ctx.fillRect(x, y, px, 1);
    }
  }
  // Stepped aureole, disc and high streaks of cloud.
  for (const [radius, colour] of [[0.143, '#fca36412'], [0.102, '#ff9a6324'], [0.079, '#ffa65f44'], [0.059, '#ffdf93'], [0.055, '#ffefb4']]) {
    const r = Math.round(h * radius);
    ctx.fillStyle = colour;
    for (let y = -r; y <= r; y++) {
      const x = Math.round(Math.sqrt(r * r - y * y));
      ctx.fillRect(sunX - x, sunY + y, 2 * x + 1, 1);
    }
  }
  for (const n of layout.nebulae) {
    ctx.fillStyle = n.hue < 180 ? '#ffd6ae32' : '#ffbe9f45';
    for (let i = 0; i < 32; i++) {
      const x = n.x + (random() - 0.5) * w * (n.r / 560);
      const y = n.y + (random() - 0.5) * h * 0.026 + Math.sin(x / w * 57) * h * 0.006;
      ctx.fillRect(Math.round(x), Math.round(y), Math.round(random() * w * 0.08), px);
    }
  }
  const skyline = new Int16Array(w).fill(sea);
  for (let i = 0; i < MOUNTAINS.length; i++) {
    const [shade, lit, rim] = MOUNTAINS[i];
    for (let x = 0; x < w; x++) {
      const u = x / w, y = Math.round(ridge(u, i) * h);
      if (y >= sea) continue;
      skyline[x] = Math.min(y, skyline[x]);
      const slope = ridge(u + 0.009, i) - ridge(u - 0.009, i);
      const rock = slope * Math.sign(0.71 - u);
      ctx.fillStyle = shade;
      ctx.fillRect(x, y, 1, sea - y);
      if (rock > 0) {
        const length = Math.min(sea - y, Math.round((rock * 0.82 + random() * 0.011) * h));
        ctx.fillStyle = lit;
        ctx.fillRect(x, y, 1, length);
        ctx.fillStyle = rim;
        ctx.fillRect(x, y, 1, Math.min(length, Math.floor(length * (0.4 + 0.6 * random()))));
      }
      if (i >= 3 && random() < 0.5) {
        ctx.fillStyle = shade;
        ctx.fillRect(x, y - Math.floor(random() * 3 * px), 1, 3 * px);
      }
    }
  }
  // A narrow band of water and the two forested headlands.
  for (let y = sea; y < h; y++) {
    const depth = (y - sea) / (h - sea);
    ctx.fillStyle = SEA[Math.floor(depth * SEA.length)];
    ctx.fillRect(0, y, w, 1);
    ctx.fillStyle = random() > 0.5 ? '#ffb377' : '#ed8066';
    const len = Math.round(random() * (3 + depth * 24) * px);
    ctx.fillRect(sunX - Math.floor(len / 2) + Math.round((random() - 0.5) * depth * 20 * px), y, len, 1);
    ctx.fillStyle = '#331f4425';
    for (let i = 0; i < 8; i++) ctx.fillRect(Math.floor(random() * w), y, Math.round(random() * w * 0.08), 1);
  }
  for (let i = 0; i < 3; i++) {
    const colour = ['#282441', '#171831', '#0d1224'][i];
    ctx.fillStyle = colour;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const distance = Math.abs(0.71 - u);
      const y = Math.max(sea - Math.round(h * 0.09), Math.round(h * (0.91 + 0.145 * i - distance * 0.98
        + 0.017 * Math.sin(u * 35 + 0.7 * i) + random() * 0.01)));
      if (y >= h) continue;
      ctx.fillRect(x, y, 1, h - y);
      if (random() > 0.35 / (i + 1)) continue;
      const tall = Math.round((2 + random() * 5) * (i + 1) ** 2 * h / 260);
      ctx.fillRect(x, y - tall, px, tall + px);
      for (let j = 2; j < tall; j += px) {
        const branch = Math.round(j * (0.06 + 0.12 * random()));
        ctx.fillRect(x - branch, y - tall + j, branch * 2 + 1, px);
      }
    }
  }
  return skyline;
}

export class TitleBackdrop {
  constructor({ seed = 1, width = 320, height = 180 } = {}) {
    this.seed = seed;
    this.width = width;
    this.height = height;
    this.layout = buildBackdropLayout(seed, width, height);
    this.cache = new CanvasBuffers({ owner: 'title-vista' });
  }

  dispose() { this.cache.dispose(); }

  draw(ctx, tSec) {
    const { width: w, height: h } = this;
    const buffer = ctx.canvas?.ownerDocument && this.cache.ensure('vista', w, h);
    if (buffer && buffer !== this.vista) {
      this.vista = buffer;
      this.skyline = paintVista(buffer.getContext('2d'), w, h, this.seed, this.layout);
    }
    ctx.save();
    if (buffer) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(buffer, 0, 0);
    } else {
      this.skyline = paintVista(ctx, w, h, this.seed, this.layout);
    }
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.layout.stars.length; i++) {
      const s = this.layout.stars[i];
      const x = Math.floor(s.x), y = Math.floor(s.y * 0.40);
      const visible = y < this.skyline[x] - 2 && Math.hypot((x - w * 0.71), y - h * 0.34) > h * 0.09;
      if (!visible) continue;
      const twinkle = 0.55 + 0.25 * Math.sin(tSec * s.speed + s.phase);
      ctx.fillStyle = (s.hue ? 'rgba(204,229,255,' : 'rgba(255,219,199,') + twinkle * (1 - y / (h * 0.42)) + ')';
      for (const p of pixelStarShape(i, s.r / 1.7)) ctx.fillRect(x + p.x, y + p.y, p.size, p.size);
    }
    ctx.restore();
  }
}
