// Coordinates are on the supplied, uncropped 1280 × 960 photograph. Only a
// shallow strip of distant air and rock is projected. The source JPG stays
// untouched, including the colour and texture of the timber and the ladder.
const W = 1280, H = 960, TOP = 470, ROWS = 188;
const DX = 13, DY = 7.5;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = v => { const t = clamp(v); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// Survey points seed a photographic edge search. Columns occupied by a
// ladder upright or timber are bridged from the measured silhouette beside it.
const crest = [[0,560],[55,561],[96,554],[145,564],[191,556],[244,552],
  [295,550],[346,542],[408,550],[454,557],[493,545],[536,538],[578,532],
  [598,527],[623,519],[643,514],[668,511],[684,511],[701,514],[722,520],
  [749,530],[790,538],[835,539],[891,541],[947,542],[983,534],[1014,534],
  [1063,547],[1106,558],[1155,577],[1190,584],[1234,591],[1279,589]];

// Cover the thin structure generously here; its photographic colour supplies
// the final subpixel matte. Widths include the soft edges in the source JPEG.
const supports = [
  [597,433,581,688,15],[716,432,735,688,16], [588,495,721,495,12],
  [584,584,727,584,13], [586,496,728,580,12], [586,580,721,496,13],
  [585,583,714,661,13],[593,651,724,587,13],
  [656,492,656,586,7],[677,490,677,585,8],[702,548,702,591,7],
  [656,505,677,505,4],[656,511,677,511,3],[656,521,677,521,3],
  [656,529,677,529,4],[656,539,677,539,3],[656,549,703,549,5],
  [656,558,677,558,4],[656,564,703,564,4],[656,574,677,574,4],
  [655,507,677,536,5],[677,535,703,564,5],[649,436,647,620,4],
  [651,437,649,616,3],[657,454,656,496,6],[677,458,676,493,6],
  [700,448,698,490,6],[590,487,706,450,9],[593,484,664,431,9],
  [570,463,459,622,5.5],[564,463,446,622,5.5],
  [746,463,861,622,7],
];

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  return canvas;
}

function supportMap() {
  const c = makeCanvas(W, ROWS), ctx = c.getContext('2d');
  ctx.translate(0, -TOP); ctx.lineCap = 'round';
  for (const [ax, ay, bx, by, width] of supports) {
    ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  }
  return ctx.getImageData(0, 0, W, ROWS).data;
}

function horizon(pixels, geometry) {
  const detected = new Float32Array(W).fill(NaN);
  const height = new Float32Array(W);
  for (let x = 0, k = 0; x < W; x++) {
    while (k + 2 < crest.length && crest[k + 1][0] < x) k++;
    const [xa, ya] = crest[k], [xb, yb] = crest[k + 1];
    const predicted = lerp(ya, yb, (x - xa) / (xb - xa));
    let bestScore = 13;
    for (let y = Math.round(predicted) - 8; y <= predicted + 8; y++) {
      const p = ((y - TOP) * W + x) * 4;
      if (geometry[p + 3] || geometry[p - 3 * W * 4 + 3] || geometry[p + 3 * W * 4 + 3]) continue;
      const score = pixels[p - 3 * W * 4] - pixels[p + 3 * W * 4] - Math.abs(y - predicted) * .7;
      if (score > bestScore) { bestScore = score; detected[x] = y; }
    }
    height[x] = predicted;
  }
  // Correct the smooth survey line using only neighbouring clear columns.
  const baseline = height.slice();
  for (let x = 0; x < W; x++) {
    let sum = 0, weight = 0;
    for (let d = -12; d <= 12; d++) {
      const j = x + d;
      if (!Number.isFinite(detected[j])) continue;
      const w = 1 / (1 + .23 * d * d);
      sum += (detected[j] - baseline[j]) * w; weight += w;
    }
    if (weight) height[x] += sum / weight;
  }
  return height;
}

function triangle(x, y, ax, ay, bx, by, cx, cy) {
  const cross = (a, b, c, d) => (c - a) * (y - b) - (d - b) * (x - a);
  const a = cross(ax, ay, bx, by), b = cross(bx, by, cx, cy), c = cross(cx, cy, ax, ay);
  return (a >= 0 && b >= 0 && c >= 0) || (a <= 0 && b <= 0 && c <= 0);
}

export function prepareTower(image) {
  if ((image.naturalWidth || image.width) !== W || (image.naturalHeight || image.height) !== H)
    throw new Error('The tower study requires the original 1280 × 960 photograph.');
  // Always scale one complete surface. Separately scaling a crop can give
  // the stationary ladder/wires a different sample grid on portrait screens.
  // Decode through the same canvas path as a direct draw of the photograph.
  // Preparing the matte needs one readback across the lifetime of the shot.
  const surface = makeCanvas(W, H), ctx = surface.getContext('2d');
  ctx.drawImage(image, 0, 0);
  const source = ctx.getImageData(0, TOP, W, ROWS), result = ctx.createImageData(W, ROWS);
  const pixels = source.data, output = result.data; output.set(pixels);
  const geometry = supportMap(), skyline = horizon(pixels, geometry);
  const clean = new Uint8ClampedArray(pixels), groups = [[], [], []];
  const alpha = new Float32Array(W * ROWS);

  // Inpaint only the small, hidden donor strips behind metal and timber.
  // Opposing donors must lie at the same elevation above their own local
  // crest so a piece of sky can never be averaged into mountain rock.
  function donor(x, y, dir) {
    const d = y - skyline[x];
    for (let j = x + dir; j >= 0 && j < W; j += dir) {
      const row = clamp(Math.round(skyline[j] + d) - TOP, 0, ROWS - 1), p = (row * W + j) * 4;
      if (!geometry[p + 3]) return [p, Math.abs(j - x)];
    }
    return null;
  }
  for (let row = 0; row < ROWS; row++) for (let x = 0; x < W; x++) {
    const y = row + TOP, i = row * W + x, p = i * 4, d = y - skyline[x];
    if (d < -25 || d > 62) continue;
    let mask = 1;
    if (geometry[p + 3]) {
      const left = donor(x, y, -1), right = donor(x, y, 1);
      if (!left || !right) continue;
      const t = left[1] / (left[1] + right[1]);
      let worst = 0;
      for (let c = 0; c < 3; c++) {
        const v = lerp(pixels[left[0] + c], pixels[right[0] + c], t);
        clean[p + c] = v;
        worst = Math.max(worst, Math.abs(pixels[p + c] - v));
      }
      // JPEG grain usually moves at most four levels from the two donors.
      // Brown wood and the dark wires depart much more strongly. Preserve
      // their original pixels; their silhouette cannot travel with the ridge.
      mask = 1 - smooth((worst - 3) / 10);
      if (x < 577 || x > 737) {
        // The outboard guy wires are subpixel silhouettes. Their sampled
        // pixels contain partly visible sky; retaining the entire pixel
        // when the ridge comes up behind it would turn the wire white.
        mask = clamp((pixels[p] + pixels[p + 1] - 36) / Math.max(1, clean[p] + clean[p + 1] - 36));
      }
    }
    const a = mask * smooth((d + 16) / 9) * smooth((46 - d) / 16);
    if (a < .001) continue;
    alpha[i] = a;
    const top = triangle(x, y, 591, 496, 719, 496, 654, 537);
    const left = triangle(x, y, 591, 496, 654, 537, 586, 583);
    groups[top ? 1 : left ? 2 : 0].push(i);
  }
  const regions = groups.map(g => new Uint32Array(g));
  let previous = [0, 0, 0];
  function update(state) {
    const outside = clamp(Number(state?.outside) || 0);
    const values = [outside, Math.max(outside, clamp(Number(state?.near) || 0)),
      Math.max(outside, clamp(Number(state?.far) || 0))];
    if (values.every((v, i) => v === previous[i])) return;
    for (let g = 0; g < regions.length; g++) {
      const v = values[g]; if (v === previous[g]) continue;
      const dx = DX * v, dy = DY * v, x0 = Math.floor(dx), y0 = Math.floor(dy);
      const fx = dx - x0, fy = dy - y0;
      for (const i of regions[g]) {
        const p = i * 4, x = i % W, j = Math.min(W - 1, x + x0);
        const a = (i + j - x + y0 * W) * 4, b = a + (j < W - 1 ? 4 : 0);
        for (let c = 0; c < 3; c++) {
          const upper = lerp(clean[a + c], clean[b + c], fx);
          const lower = lerp(clean[a + 4 * W + c], clean[b + 4 * W + c], fx);
          output[p + c] = pixels[p + c] + alpha[i] * (lerp(upper, lower, fy) - clean[p + c]);
        }
      }
    }
    ctx.putImageData(result, 0, TOP); previous = values;
  }
  return { draw(target, width, height, state = {}) {
    const scale = Math.min(width / W, height / H), w = W * scale, h = H * scale;
    const ox = (width - w) / 2, oy = (height - h) / 2;
    target.save(); target.setTransform(1, 0, 0, 1, 0, 0); target.globalAlpha = 1;
    if (ox > 0 || oy > 0) { target.fillStyle = '#0c1015'; target.fillRect(0, 0, width, height); }
    update(state);
    target.drawImage(surface, ox, oy, w, h);
    target.restore();
  } };
}
