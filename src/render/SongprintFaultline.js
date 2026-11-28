import { clamp, lerp } from '../utils/math.js';
import { sweepTools } from './SongprintSweepEntities.js';

const TAU = Math.PI * 2;
const STATIONS = 57;
const MAX_LAYERS = 34;

// Project a neighbourhood of the scanned ray at such a high magnification
// that the ends of the rings run off the screen. Each furrow is still a
// boundary in the original cumulative field, even when several are grouped.
function radius(field, station, boundary) {
  const i = Math.floor(boundary), mix = boundary - i;
  const a = station.a + i, b = station.b + i;
  const base = lerp(field[a], field[b], station.mix);
  return mix ? lerp(base, lerp(field[a + 1], field[b + 1], station.mix), mix) : base;
}

function inkColor(ink, exposure, pearl = 0, alpha = 1) {
  const luma = .24 * ink[0] + .62 * ink[1] + .14 * ink[2];
  const channel = (c, white) => Math.round(clamp(lerp((.65 * luma + 30 + 1.42 * (c - luma)) * exposure, white, pearl), 0, 255));
  return 'rgba(' + channel(ink[0], 249) + ',' + channel(ink[1], 238) + ',' + channel(ink[2], 219) + ',' + alpha + ')';
}

function afterwave(impacts, distance) {
  let pressure = 0;
  for (const impact of impacts) {
    const t = impact.ageSec;
    if (!(t >= 0 && t < 1.16)) continue;
    const off = (distance - .53 * t) / (.035 + .025 * t);
    if (Math.abs(off) < 3) pressure += impact.strength * (1 - t / 1.16) ** 2 * Math.exp(-off * off);
  }
  return Math.min(1, pressure);
}

function edge(ctx, stations, xs, start = 0, end = STATIONS - 1) {
  ctx.beginPath();
  ctx.moveTo(xs[start], stations[start].y);
  for (let i = start + 1; i <= end; i++) ctx.lineTo(xs[i], stations[i].y);
  ctx.stroke();
}

function face(ctx, stations, near, far) {
  ctx.beginPath();
  ctx.moveTo(near[0], stations[0].y);
  for (let i = 1; i < STATIONS; i++) ctx.lineTo(near[i], stations[i].y);
  for (let i = STATIONS - 1; i >= 0; i--) ctx.lineTo(far[i], stations[i].y);
  ctx.closePath();
  ctx.fill();
}

export function drawSongprintFaultline(ctx, view, score, scan, options = {}) {
  const { w, h } = view;
  const { rays, stride, slices, field } = score.growth;
  if (!slices || !rays || !w || !h) return;
  const short = Math.min(w, h);
  const audio = scan.withAudio !== false;
  const audible = audio ? clamp(scan.audible ?? 0, 0, 1) : 0;
  const attack = audible * (scan.attack ?? 0);
  const sustain = audible * (scan.sustained ?? 0);
  const low = audible * (scan.bass ?? 0), high = audible * (scan.treble ?? 0);
  const impacts = audio ? scan.impacts ?? [] : [];
  const focus = audio ? clamp(scan.activeIndex, 0, slices) : .48 * slices;
  const focusInk = score.inks[Math.min(slices - 1, Math.floor(focus))];
  const phase = ((scan.phase % TAU) + TAU) % TAU;
  const stations = [];
  const last = STATIONS - 1, middle = last / 2;
  for (let i = 0; i <= last; i++) {
    const u = i / last, arc = (u - .5) * 4.28;
    const ray = ((phase + arc + TAU) % TAU) * rays / TAU;
    const j = Math.floor(ray);
    const p = { a: (j % rays) * stride, b: ((j + 1) % rays) * stride, mix: ray - j, y: (1.12 * u - .06) * h };
    p.rim = radius(field, p, slices);
    p.at = radius(field, p, focus);
    const d = Math.abs(u - .5);
    const beam = Math.exp(-15 * d * d);
    p.wave = afterwave(impacts, d);
    p.gap = short * (.008 + beam * (.032 * sustain + .057 * low + .095 * attack) + .079 * p.wave);
    p.arc = Math.sin(arc);
    stations.push(p);
  }
  const origin = stations[middle];
  const datum = .52 + .09 * (origin.rim - .5);
  for (let i = 0; i <= last; i++) {
    const p = stations[i], u = i / last;
    p.x = w * (datum + (.5 - u) * .43) + short * (.19 * p.rim * p.arc
      + .46 * (p.rim - origin.rim) + .72 * (p.at - origin.at));
    p.scale = w * (1.45 + .24 * p.arc) / (.43 + .64 * origin.rim);
  }

  // Open both banks at the heard slice. Pressure attenuates with radial
  // distance. The two sides keep their respective original layer order.
  function project(boundary, side, xs) {
    for (let i = 0; i <= last; i++) {
      const p = stations[i];
      const dx = (radius(field, p, boundary) - p.at) * p.scale;
      const pressure = 1 / (1 + Math.abs(dx) / (.38 * w));
      xs[i] = p.x + dx + side * p.gap * pressure * (side < 0 ? .4 : .6);
    }
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  const ground = ctx.createLinearGradient(0, h, w, 0);
  ground.addColorStop(0, '#06070a');
  ground.addColorStop(.56, inkColor(focusInk, .12));
  ground.addColorStop(1, '#0b0a10');
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, w, h);
  const near = new Float64Array(STATIONS), far = new Float64Array(STATIONS);
  const etch = new Float64Array(STATIONS), glint = new Float64Array(STATIONS);
  const layers = Math.min(MAX_LAYERS, slices);
  const step = Math.ceil(slices / layers);
  const centerSlot = Math.floor(focus / step);
  const marks = sweepTools(scan, Math.ceil(slices / step), options.entities !== false);
  for (const side of [-1, 1]) {
    let boundary = focus;
    project(boundary, side, near);
    for (let slot = side < 0 ? Math.ceil(focus / step) - 1 : centerSlot; slot >= 0 && slot * step < slices; slot += side) {
      const next = side < 0 ? slot * step : Math.min(slices, (slot + 1) * step);
      if (boundary === next) continue;
      project(next, side, far);
      const row = Math.min(slices - 1, Math.floor((slot + .5) * step));
      const ink = score.inks[row];
      const depth = Math.abs((near[middle] + far[middle]) * .5 - origin.x) / w;
      const sheen = 1 / (1 + 2.8 * depth);
      const width = Math.abs(far[middle] - near[middle]);
      const cut = clamp(width / (.083 * w), 0, 1);
      const light = (side < 0 ? .85 : .45) + .2 * cut + .24 * sheen;
      const polish = ctx.createLinearGradient(.16 * w, .94 * h, .74 * w, .06 * h);
      polish.addColorStop(0, inkColor(ink, light * .28));
      polish.addColorStop(.37, inkColor(ink, light * .55));
      polish.addColorStop(.61, inkColor(ink, light * 1.32, .04 + .09 * cut));
      polish.addColorStop(.84, inkColor(ink, light * .62));
      polish.addColorStop(1, inkColor(ink, light * .31));
      ctx.fillStyle = polish;
      face(ctx, stations, near, far);

      // A bevel occupies a fraction of the actual local gap. Wide incisions
      // catch a face of light while thin, compact material holds a dark line.
      for (let i = 0; i <= last; i++) {
        const thickness = Math.abs(far[i] - near[i]);
        etch[i] = near[i] + side * Math.min(.28 * thickness, short * (.003 + .013 * cut));
      }
      ctx.fillStyle = side < 0 ? inkColor(ink, 1.4, .23, .72) : inkColor(ink, .09, 0, .72);
      face(ctx, stations, near, etch);
      ctx.strokeStyle = inkColor(ink, .12, 0, .79);
      ctx.lineWidth = Math.max(.65, short * .0017);
      edge(ctx, stations, far);
      const detail = clamp((width / short - .009) / .018, 0, 1);
      if (detail > 0) {
        // A reflection only opens where this face actually turns toward
        // the grazing light. Both ends taper into the same material.
        const dy = 1.12 * h / last;
        for (let i = 0; i <= last; i++) {
          const l = Math.max(0, i - 1), r = Math.min(last, i + 1);
          const tilt = (far[r] - far[l]) / ((r - l) * dy);
          const facing = 1 / (1 + 5 * (tilt + .65) ** 2);
          const gleam = Math.max(0, facing - .34) ** 2;
          etch[i] = lerp(near[i], far[i], .72);
          glint[i] = lerp(near[i], far[i], .72 - gleam * (.85 + .35 * stations[i].wave));
        }
        ctx.fillStyle = inkColor(ink, 1.65, .24, detail * (side < 0 ? .28 : .16));
        face(ctx, stations, etch, glint);
        for (let i = 0; i <= last; i++) etch[i] = lerp(near[i], far[i], .865);
        ctx.strokeStyle = inkColor(ink, side < 0 ? 1.38 : 1.03, .13, detail * .6);
        ctx.lineWidth = Math.max(.55, short * .00125);
        edge(ctx, stations, etch);
      }
      for (const mark of marks) {
        if (mark.band !== slot) continue;
        const at = Math.round(mark.travel * (last - 4)) + 2;
        ctx.lineWidth = short * (.002 + .0035 * mark.strike);
        ctx.strokeStyle = inkColor(ink, 1.45, .53, mark.opacity * (.48 + .45 * mark.strike));
        edge(ctx, stations, far, at - 1, at + 1);
      }
      near.set(far);
      boundary = next;
    }
  }

  // A grazing light runs down the cut wall. Its breadth and brightest
  // facets follow the sound passing this spot, including recent wavefronts.
  for (const side of [-1, 1]) {
    if ((side < 0 && focus === 0) || (side > 0 && focus === slices)) continue;
    for (let i = 0; i <= last; i++) {
      const p = stations[i];
      near[i] = p.x + side * p.gap * (side < 0 ? .4 : .6);
      far[i] = near[i] - side * p.gap * (side < 0 ? .22 : .3);
    }
    const cutLight = ctx.createLinearGradient(0, 0, 0, h);
    cutLight.addColorStop(0, inkColor(focusInk, .18));
    cutLight.addColorStop(.27, inkColor(focusInk, .52));
    cutLight.addColorStop(.51, inkColor(focusInk, side < 0 ? 1.28 : .93, .12 + .38 * attack + .12 * sustain));
    cutLight.addColorStop(.75, inkColor(focusInk, .43));
    cutLight.addColorStop(1, inkColor(focusInk, .14));
    ctx.fillStyle = cutLight;
    face(ctx, stations, near, far);
    ctx.strokeStyle = inkColor(focusInk, 1.12, .28, side < 0 ? .55 : .32);
    ctx.lineWidth = Math.max(.75, short * .0022);
    edge(ctx, stations, near);
    for (let i = 1; i <= last; i++) {
      const d = (i - .5 - middle) / last;
      const heat = Math.min(1, .9 * (stations[i].wave + stations[i - 1].wave) * .5
        + (.84 * attack + .42 * high) * Math.exp(-130 * d * d));
      if (heat < .035) continue;
      ctx.strokeStyle = inkColor(focusInk, 1.5, .22 + .68 * heat, heat);
      ctx.lineWidth = Math.max(.8, short * (.0016 + .006 * heat));
      edge(ctx, stations, near, i - 1, i);
    }
  }
  ctx.restore();
}
