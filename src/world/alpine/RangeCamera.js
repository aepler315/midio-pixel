// Range v2 camera moves, on top of a view's authored rail pose:
//
//   rangeCameraMoveAt()   slow cinematic moves -- lean into a build, reveal
//                         the range at a climax, settle in quiet -- one per
//                         structural turn, travelling and then holding.
//                         A pure function of heard time (seek,
//                         pause and export land on the same shot). The song
//                         opens risen in the dark and ends wide and risen.
//   RangeUserCamera       the listener's zoom (scroll wheel, two-finger
//                         pinch). The place under the cursor stays put.
//   applyCameraMoves()    both applied to a rail pose, clamped so the eye
//                         stays clear of terrain, trees or water.
//
// Production static-view zoom crops the authored frustum. Those packages
// omit occluded tiles: moving the eye forward can reveal absent terrain,
// even inside the original view cone. Full-coverage consumers may still
// request a dolly; both modes keep the point under the pointer fixed.
//
// The pointer offset stays inside the authored view cone (|right| <=
// forward * tanX, same for up), keeping the projection crop inside the
// original frame. A dolly's cone can fit while exposing hidden terrain;
// that mode therefore needs a package with coverage beyond visible tiles.
import { cameraBasis } from '../terrain/SceneTravel.js';
import { LAND_MAX_DISPLACEMENT_M } from './LandMotionLimits.js';
import { hashSeed } from '../../utils/math.js';
import { CAMERA_ACCENT, CAMERA_MOVES } from './CameraMotion.js';

export const MOVE_KINDS = Object.freeze(['establish', 'push', 'reveal', 'settle', 'hold']);
export const NEUTRAL_MOVE = Object.freeze({ dolly: 0, yaw: 0, crane: 0, truck: 0, kind: 'rest' });
// Moves start only at the song's big structural turns, at least this far
// apart. Sections in between ride along: a new move every few seconds
// reads as a nervous, accidental camera rather than a directed one.
export const MIN_MOVE_MS = 12000;
// Each move starts on its section boundary, travels for part of the span
// and then holds still until the next turn, so every move has a visible
// start and end. Its travel time lies within these bounds.
export const MOVE_TRAVEL_FRAC = 0.6;
export const MOVE_TRAVEL_MS = Object.freeze([8000, 18000]);
// A meaningful energy turn earns a move. Climaxes reveal the whole range;
// quieter returns settle closer. Level sections keep their composition.
const ENERGY_TURN = 0.15;
// The closing move (the sunset shot) starts this long before the music's
// end (its cadence, else the file's end) and arrives on it.
export const FINALE_MS = 12000;
// Amplitudes, as fractions of the rail's eye-to-target distance D (yaw in
// radians). D is kilometres, so these are big on the ground and small on
// screen: a 2 km push toward a summit 20 km away. Tuned in CameraMotion.js.
export const MOVE_LIMITS = CAMERA_MOVES.limits;
// The song opens risen over the dark land and settles in as the sun comes up.
export const OPENING_MOVE = Object.freeze({ dolly: 0, yaw: 0, crane: 0.03, truck: 0, kind: 'rest' });
const FINALE = Object.freeze({ dolly: -.04, crane: .03 });

// User zoom: fx is the cropped fraction (or rail-distance fraction in dolly mode).
export const USER_FX_MAX = 0.72;
const USER_EASE_SEC = 0.18;
// Eye clearance over the static ground or water, metres. The rendered land
// sits higher than the DEM: the musical deformation lifts ridges by up to
// ~180 m (calibrateRangeMusic) and trees stand on top, so the eye keeps
// well above both. More from far up.
const CLEARANCE_MIN_M = 250;
const CLEARANCE_FRAC = 0.01;
const LOW_CLEARANCE_MIN_M = 50;
// The musical deformation's reach (calibrateRangeMusic bounds it near
// 180 m). It scales with the square of a point's height in the view's
// height range, so a desert floor barely moves while ridges move fully.
export const DEFORM_PAD_M = LAND_MAX_DISPLACEMENT_M;
// The zoom path is checked at least every terrain cell (so no ridge slips
// between samples), within these bounds.
const CLEARANCE_SAMPLES_MIN = 16;
const CLEARANCE_SAMPLES_MAX = 4096;
const DEFAULT_SAMPLE_STEP_M = 30;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smoother = (u) => u * u * u * (u * (u * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

const keyCache = new WeakMap();

/** Boundaries where the song turns: section starts at least MIN_MOVE_MS
 *  apart (and from the start and the finale), the biggest energy changes
 *  first, so moves land on the turns a listener actually hears. */
function structuralTurns(list, finaleAt) {
  const energyOf = (s) => clamp(Number(s?.relEnergy01 ?? 0.5) || 0, 0, 1);
  const cands = [];
  for (let i = 1; i < list.length; i++) {
    const t = Number(list[i]?.startMs);
    if (!(t >= MIN_MOVE_MS) || finaleAt - t < MIN_MOVE_MS) continue;
    cands.push({ tMs: t, section: list[i], delta: energyOf(list[i]) - energyOf(list[i - 1]) });
  }
  cands.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta) || x.tMs - y.tMs);
  const picked = [];
  for (const c of cands) {
    if (picked.every((p) => Math.abs(p.tMs - c.tMs) >= MIN_MOVE_MS)) picked.push(c);
  }
  return picked.sort((x, y) => x.tMs - y.tMs);
}

const travelMs = (span) => Math.min(span, clamp(MOVE_TRAVEL_FRAC * span, MOVE_TRAVEL_MS[0], MOVE_TRAVEL_MS[1]));

/** Keyframes {fromMs, tMs, dolly, yaw, crane, truck, kind}: the camera
 *  holds key k-1 until fromMs, eases to key k by tMs, then holds.
 *  `cadenceMs` is the music's last audible moment (EffectsMusic.lastAudibleMs);
 *  without one the finale is anchored to the file's end. */
export function cameraMoveKeys(sections, durationMs, seed = 0, cadenceMs = null, catalog = false) {
  const dur = Number(durationMs) || 0;
  if (!(dur > 0)) return [{ fromMs: 0, tMs: 0, ...NEUTRAL_MOVE }];
  const cadence = Number.isFinite(cadenceMs) ? clamp(cadenceMs, 0, dur) : dur;
  const cached = Array.isArray(sections) && keyCache.get(sections);
  if (cached && cached.dur === dur && cached.seed === seed && cached.cadence === cadence && cached.catalog === catalog) return cached.keys;
  const list = Array.isArray(sections) ? sections : [];
  const finaleAt = clamp(cadence - FINALE_MS, 0, dur);
  const energyOf = (s) => clamp(Number(s?.relEnergy01 ?? 0.5) || 0, 0, 1);
  // A song keeps one screen direction. Musical energy chooses the move;
  // the seed only selects which side of the same composition opens.
  const side = (hashSeed(`range-camera:${seed}`) & 1) ? -1 : 1;
  const keys = [{ fromMs: 0, tMs: 0, ...OPENING_MOVE }];
  // Spans: the opening, then one per structural turn, then the finale.
  const spans = [{ tMs: 0, section: list[0] || null, delta: 0, opening: true }, ...structuralTurns(list, finaleAt)];
  for (let i = 0; i < spans.length; i++) {
    const start = spans[i].tMs;
    const end = i + 1 < spans.length ? spans[i + 1].tMs : finaleAt;
    if (end - start < MOVE_TRAVEL_MS[0]) continue;
    const cur = keys.at(-1);
    const energy = energyOf(spans[i].section);
    const next = { ...cur, fromMs: start, tMs: start + travelMs(end - start) };
    if (spans[i].opening) {
      // A catalog view can carry the first phrase while the watershed
      // loads. Travel into it on a diagonal, keeping the distant crest
      // near centre as the foreground crosses the frame.
      next.kind = 'establish';
      next.crane = 0.008;
      next.dolly = lerp(...CAMERA_MOVES.establishDolly, energy);
      if (catalog) {
        next.dolly = lerp(...CAMERA_MOVES.catalogDolly, energy);
        next.truck = side * lerp(.008, .014, energy);
        next.yaw = -side * lerp(.012, .021, energy);
      }
    } else if (spans[i].delta >= ENERGY_TURN && energy >= .65) {
      // A climax opens the entire range: rise, ease back, and keep lateral
      // swing restrained so the reveal feels expansive rather than frantic.
      next.kind = 'reveal';
      next.dolly = lerp(...CAMERA_MOVES.revealDolly, energy);
      next.crane = lerp(.024, MOVE_LIMITS.crane[1], energy);
      next.yaw = side * lerp(...CAMERA_MOVES.revealYaw, energy);
      next.truck = side * lerp(...CAMERA_MOVES.revealTruck, energy);
    } else if (spans[i].delta >= ENERGY_TURN) {
      // A build leans into the subject, but keeps room for land in frame.
      next.kind = 'push';
      next.dolly = lerp(...CAMERA_MOVES.pushDolly, energy);
      next.crane = .012;
      next.yaw = side * .012;
      next.truck = side * .004;
    } else if (spans[i].delta <= -ENERGY_TURN) {
      // Quiet passages settle into a wider, still composition.
      next.kind = 'settle';
      next.dolly = lerp(...CAMERA_MOVES.settleDolly, energy);
      next.crane = .012;
      next.yaw = cur.yaw * .25;
      next.truck = cur.truck * .25;
    } else {
      next.kind = 'hold';
    }
    keys.push(next);
  }
  // The finale (the sunset): pull back wide and rise, easing the orbit
  // toward home, arriving as the music ends and holding through any tail.
  const last = keys.at(-1);
  const finaleFrom = Math.max(finaleAt, last.tMs);
  keys.push({
    fromMs: finaleFrom, tMs: Math.max(finaleFrom, cadence),
    ...FINALE, yaw: last.yaw * .35, truck: last.truck * .35, kind: 'finale',
  });
  if (Array.isArray(sections)) keyCache.set(sections, { dur, seed, cadence, catalog, keys });
  return keys;
}

const accentStep = (u) => { const t = clamp(u, 0, 1); return t * t * (3 - 2 * t); };

/** The camera's envelope for one pulse cue: a slow lean in, a hold on the
 *  turn and a long release (CAMERA_ACCENT). 0 outside its window. */
export function cameraAccentEnvelope(cue, timeMs) {
  const { leadMs, holdMs, releaseMs } = CAMERA_ACCENT;
  const age = timeMs - cue.timeMs;
  if (age <= -leadMs || age >= holdMs + releaseMs) return 0;
  if (age < 0) return accentStep((age + leadMs) / leadMs);
  if (age <= holdMs) return 1;
  return 1 - accentStep((age - holdMs) / releaseMs);
}

/** The accent at heard time from a compiled pulse: signed (yaw, truck) and
 *  unsigned (dolly, crane) weights. Neighbouring cues overlap and cross-fade
 *  instead of snapping between sides. A pulse without cues (a sampler
 *  function) keeps its own envelope. */
export function cameraAccentAt(pulse, timeMs) {
  if (Array.isArray(pulse?.cues)) {
    let signed = 0, lift = 0;
    for (const cue of pulse.cues) {
      if (cue.timeMs - CAMERA_ACCENT.leadMs > timeMs) break;
      const amount = (Number(cue.strength) || 0) * cameraAccentEnvelope(cue, timeMs);
      if (!(amount > 0)) continue;
      signed += (cue.sign < 0 ? -1 : 1) * amount;
      lift += amount;
    }
    return { signed: clamp(signed, -1, 1), lift: clamp(lift, 0, 1) };
  }
  const accent = typeof pulse === 'function' ? pulse(timeMs) : pulse?.at?.(timeMs);
  const amount = accent?.accent01 > 0 ? accent.accent01 : 0;
  return { signed: (accent?.sign < 0 ? -1 : 1) * amount, lift: amount };
}

/** The cinematic move offset at heard time `timeMs`. Neutral for previews.
 *  A compiled CinematicPulse adds bounded, alternating accents on trusted
 *  musical turns, on the camera's own slow envelope; it is sampled here,
 *  never integrated, so every seek lands on the same shot. */
export function rangeCameraMoveAt({ timeMs = 0, sections = null, durationMs = 0, seed = 0,
  cadenceMs = null, preview = false, pulse = null, catalog = false } = {}) {
  if (preview || !(durationMs > 0)) return NEUTRAL_MOVE;
  const keys = cameraMoveKeys(sections, durationMs, seed, cadenceMs, catalog);
  const t = clamp(Number(timeMs) || 0, 0, durationMs);
  // The key being travelled to (or held at): the last one that has begun.
  let k = 1;
  while (k < keys.length - 1 && keys[k + 1].fromMs <= t) k++;
  const a = keys[k - 1], b = keys[k] || a;
  const span = b.tMs - b.fromMs;
  const u = span > 0 ? smoother(clamp((t - b.fromMs) / span, 0, 1)) : (t >= b.tMs ? 1 : 0);
  const move = {
    dolly: lerp(a.dolly, b.dolly, u), yaw: lerp(a.yaw, b.yaw, u),
    crane: lerp(a.crane, b.crane, u), truck: lerp(a.truck, b.truck, u), kind: u > 0 && u < 1 ? b.kind : 'hold',
  };
  // A release still running when the closing move begins fades out with
  // that move's own easing instead of stopping on its first frame.
  const finaleFade = b.kind === 'finale' ? 1 - u : 1;
  if (!pulse || !(finaleFade > 0)) return move;
  const accent = cameraAccentAt(pulse, t);
  const signed = accent.signed * finaleFade, rise = accent.lift * finaleFade;
  if (!signed && !rise) return move;
  // Spend only the headroom left by the structural key, so an accent can
  // never push the eye outside the authored move limits.
  const headroom = (lo, hi, value, amount) => amount > 0 ? Math.min(amount, hi - value) : Math.max(amount, lo - value);
  const push = headroom(...MOVE_LIMITS.dolly, move.dolly, CAMERA_ACCENT.dolly * rise);
  const swing = headroom(...MOVE_LIMITS.yaw, move.yaw, CAMERA_ACCENT.yaw * signed);
  const lift = headroom(...MOVE_LIMITS.crane, move.crane, CAMERA_ACCENT.crane * rise);
  const truck = headroom(...MOVE_LIMITS.truck, move.truck, CAMERA_ACCENT.truck * signed);
  move.dolly = clamp(move.dolly + push, ...MOVE_LIMITS.dolly);
  move.yaw = clamp(move.yaw + swing, ...MOVE_LIMITS.yaw);
  move.crane = clamp(move.crane + lift, ...MOVE_LIMITS.crane);
  move.truck = clamp(move.truck + truck, ...MOVE_LIMITS.truck);
  return move;
}

function groundAt(heightAt, waterLevelM, x, z) {
  const h = heightAt ? heightAt(x, z) : NaN;
  const w = Number.isFinite(waterLevelM) ? waterLevelM : -Infinity;
  // Off the terrain package: no ground known. The view cone keeps the
  // frame on the map; the eye itself may legitimately hang past its edge.
  return Number.isFinite(h) ? Math.max(h, w) : (Number.isFinite(w) ? w : -Infinity);
}

/**
 * Apply a cinematic move and a user zoom to a rail pose.
 *   pose   { eyeM, targetM, fovYDeg } (cameraPoseAt)
 *   move   rangeCameraMoveAt() result, or null
 *   user   { fx, rx, uy } offset in multiples of the rail distance along
 *          forward/right/up, or null
 *   heightAt(x, z) -> metres (NaN off the map), waterLevelM: the floor.
 * Returns { eyeM, targetM, fovYDeg, userScale } where userScale (0..1) is
 * how much of the user offset the terrain allowed. Projection mode keeps
 * the eye in place and adds viewOffset { fx, rx, uy } for an off-axis crop.
 */
export function applyCameraMoves(pose, move, user, { heightAt = null, waterLevelM = null, sampleStepM = DEFAULT_SAMPLE_STEP_M, cone = null, heightRangeM = null, zoomMode = 'dolly' } = {}) {
  if (pose?.tour) return pose;
  const T0 = pose.targetM;
  const d0 = sub(T0, pose.eyeM);
  const D = Math.hypot(...d0);
  if (!(D > 1)) return { ...pose, userScale: 1 };
  // Clearance above the ground for every moved eye. A view authored lower
  // than the full clearance (a desert floor shot) keeps half its own
  // height above ground instead, never under LOW_CLEARANCE_MIN_M (plus the
  // deformation pad), so its moves stay clear and its zoom still works.
  const clearance = Math.max(CLEARANCE_MIN_M, CLEARANCE_FRAC * D);
  const above = pose.eyeM[1] - groundAt(heightAt, waterLevelM, pose.eyeM[0], pose.eyeM[2]);
  // The full clearance already covers deformation and trees; a low view's
  // reduced one adds the deformation back wherever the ground can rise.
  const low = above < clearance;
  const flight = low ? Math.max(LOW_CLEARANCE_MIN_M, 0.5 * above) : clearance;
  const [h0, h1] = Array.isArray(heightRangeM) ? heightRangeM : [0, 0];
  const deformPad = (g) => {
    if (!low) return 0;
    if (!(h1 > h0)) return DEFORM_PAD_M;
    const h = clamp((g - h0) / (h1 - h0), 0, 1);
    return DEFORM_PAD_M * h * h;
  };
  const floorAt = (p) => { const g = groundAt(heightAt, waterLevelM, p[0], p[2]); return g + flight + deformPad(g); };
  const marginAt = (p) => p[1] - floorAt(p);
  let eye = pose.eyeM, target = T0;
  if (move && move !== NEUTRAL_MOVE) {
    const yaw = move.yaw || 0;
    if (yaw) {
      // Orbit: swing the eye round a vertical axis through the target.
      const c = Math.cos(yaw), s = Math.sin(yaw), dx = eye[0] - T0[0], dz = eye[2] - T0[2];
      eye = [T0[0] + dx * c - dz * s, eye[1], T0[2] + dx * s + dz * c];
    }
    eye = add(eye, [0, 1, 0], (move.crane || 0) * D);
    eye = add(eye, sub(T0, eye), move.dolly || 0);
    if (move.truck) {
      const { right } = cameraBasis({ eyeM: eye, targetM: target });
      eye = add(eye, right, move.truck * D);
      target = add(target, right, move.truck * D);
    }
    // A move never takes the eye into a hillside: lift it clear instead.
    const floor = floorAt(eye);
    if (eye[1] < floor) eye = [eye[0], floor, eye[2]];
  }
  let userScale = 1;
  if (user && (user.fx || user.rx || user.uy)) {
    const { forward, right, up } = cameraBasis({ eyeM: eye, targetM: target });
    // Inside this view's own cone (see header), even on the first frame of
    // a narrower view, before the listener camera hears of it.
    const cx = cone ? user.fx * cone.tanX * 0.98 : Infinity, cy = cone ? user.fx * cone.tanY * 0.98 : Infinity;
    const rx = clamp(user.rx, -cx, cx), uy = clamp(user.uy, -cy, cy);
    if (zoomMode === 'projection') {
      // An off-axis crop changes magnification without revealing land that
      // was hidden from this eye when the terrain package was baked.
      return { eyeM: eye, targetM: target, fovYDeg: pose.fovYDeg, userScale: 1,
        viewOffset: { fx: clamp(user.fx, 0, USER_FX_MAX), rx, uy } };
    }
    const v = add(add(add([0, 0, 0], forward, user.fx * D), right, rx * D), up, uy * D);
    // Fly as far along the offset as the ground allows: the first sample
    // that would put the eye under its clearance stops the flight there.
    const need = Math.min(0, marginAt(eye));
    if (heightAt || Number.isFinite(waterLevelM)) {
      const step = Number.isFinite(sampleStepM) && sampleStepM > 0 ? sampleStepM : DEFAULT_SAMPLE_STEP_M;
      const n = Math.min(CLEARANCE_SAMPLES_MAX, Math.max(CLEARANCE_SAMPLES_MIN, Math.ceil(Math.hypot(...v) / step)));
      for (let i = 1; i <= n; i++) {
        const s = i / n, p = add(eye, v, s);
        if (marginAt(p) >= need) continue;
        // Refine between the last clear sample and this one, so an easing
        // zoom slows to a stop instead of stepping sample to sample.
        let lo = (i - 1) / n, hi = s;
        for (let k = 0; k < 8; k++) {
          const mid = (lo + hi) / 2, q = add(eye, v, mid);
          if (marginAt(q) >= need) lo = mid; else hi = mid;
        }
        userScale = lo;
        break;
      }
    }
    eye = add(eye, v, userScale);
    target = add(target, v, userScale);
  }
  return { eyeM: eye, targetM: target, fovYDeg: pose.fovYDeg, userScale };
}

/**
 * The listener's zoom. Input calls zoomAt(); the scene reads sample() once
 * per frame (eased, real-time, not song time) and reports back through
 * noteFrame() the frustum it drew with and how far the terrain let it fly.
 */
export class RangeUserCamera {
  constructor({ now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) } = {}) {
    this._now = now;
    this.reset();
  }

  reset() {
    this.target = { fx: 0, rx: 0, uy: 0 };
    this.current = { fx: 0, rx: 0, uy: 0 };
    this._sampledAt = null;
    this.userScale = 1;
    this.tan = { x: Math.tan((35 * Math.PI) / 360) * (16 / 9), y: Math.tan((35 * Math.PI) / 360) };
    this.lastFrameAt = -Infinity;
  }

  /** Whether a Range view drew recently enough for input to mean zoom. */
  isActive(now = this._now()) { return now - this.lastFrameAt < 600; }

  get zoomed() { return this.target.fx > 1e-4 || this.current.fx > 1e-4; }

  /** The scene's frame report: the drawn frustum's half-angle tangents and
   *  the fraction of the user offset the terrain allowed. */
  noteFrame({ tanX, tanY, userScale = 1, frameId = null } = {}) {
    // Both views draw during view-to-view travel: within one frame the
    // narrower cone and the shorter flight win.
    if (frameId != null && frameId === this._frameId) {
      tanX = Math.min(tanX, this._frameTan.x);
      tanY = Math.min(tanY, this._frameTan.y);
      userScale = Math.min(userScale, this.userScale);
    }
    this._frameId = frameId;
    this._frameTan = { x: tanX, y: tanY };
    if (Number.isFinite(tanX) && tanX > 0 && Number.isFinite(tanY) && tanY > 0
      && (tanX !== this.tan.x || tanY !== this.tan.y)) {
      // A new view (or a resize) can narrow the cone: re-clamp both offsets.
      this.tan = { x: tanX, y: tanY };
      this._clampToCone(this.target);
      this._clampToCone(this.current);
    }
    this.userScale = clamp(Number.isFinite(userScale) ? userScale : 1, 0, 1);
    this.lastFrameAt = this._now();
  }

  /**
   * Zoom by `factor` (> 1 in, < 1 out) toward the point at normalized
   * device coordinates (ndcX, ndcY), -1..1 with y up. Each step covers the
   * same fraction of the distance left to the target, so zoom feels even.
   */
  zoomAt(factor, ndcX = 0, ndcY = 0) {
    if (!(factor > 0) || factor === 1) return;
    // Ground stopped the flight short: start from where the camera is.
    if (this.userScale < 0.999) {
      for (const o of [this.target, this.current]) { o.fx *= this.userScale; o.rx *= this.userScale; o.uy *= this.userScale; }
      this.userScale = 1;
    }
    const t = this.target;
    const remaining = 1 - t.fx;
    const step = remaining - remaining / factor;
    const nx = clamp(ndcX, -1, 1), ny = clamp(ndcY, -1, 1);
    const fx0 = t.fx;
    t.fx = clamp(t.fx + step, 0, USER_FX_MAX);
    // The eye moves along the ray under the pointer, in or out, by the
    // forward distance actually taken (at the cap, none: no sideways pan).
    const taken = t.fx - fx0;
    t.rx += taken * nx * this.tan.x;
    t.uy += taken * ny * this.tan.y;
    if (t.fx < 1e-4) { t.fx = 0; t.rx = 0; t.uy = 0; }
    this._clampToCone(t);
  }

  /** Keep an offset inside the authored view cone (see header), a hair in. */
  _clampToCone(o) {
    const cx = o.fx * this.tan.x * 0.98, cy = o.fx * this.tan.y * 0.98;
    o.rx = clamp(o.rx, -cx, cx);
    o.uy = clamp(o.uy, -cy, cy);
  }

  /** The eased offset for this frame. */
  sample(now = this._now()) {
    const dt = this._sampledAt == null ? 1 : Math.max(0, (now - this._sampledAt) / 1000);
    this._sampledAt = now;
    const k = 1 - Math.exp(-dt / USER_EASE_SEC);
    const c = this.current, t = this.target;
    for (const key of ['fx', 'rx', 'uy']) {
      c[key] += (t[key] - c[key]) * k;
      if (Math.abs(t[key] - c[key]) < 1e-5) c[key] = t[key];
    }
    return { fx: c.fx, rx: c.rx, uy: c.uy };
  }
}

/** The page's one listener camera: main.js feeds it input, the Range frame
 *  snapshots it, RangeScene reports back to it. */
export const rangeUserCamera = new RangeUserCamera();
