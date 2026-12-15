import { clamp01, hashSeed, lerp, smoothstep } from '../../utils/math.js';
import { stereoFieldAt } from '../../audio/StereoField.js';
import { scenePoseAt } from '../terrain/SceneTravel.js';
import { inlandFlightPose } from './InlandFlight.js';
import { terrainHeightAt } from './TerrainMesh.js';

// Trace a divide, a central shoulder and a drainage for each passage. Use
// the planned camera at the middle of the passage, never the frame at which
// it first happened to draw. A seek and a slow renderer get the same paths.
const STEPS = 16;

function trace(pose, height, side, sign, cellM) {
  const [ex, ey, ez] = pose.eyeM;
  const [tx, ty, tz] = pose.targetM;
  const range = Math.hypot(tx - ex, tz - ez);
  if (range < 1) return null;
  const fx = (tx - ex) / range, fz = (tz - ez) / range;
  const half = Math.tan(pose.fovYDeg * Math.PI / 360);
  const angle = Math.atan2(ty - ey, range);
  const rx = fx - side * half * fz, rz = fz + side * half * fx;
  let horizon = -Infinity, best = -Infinity, distance = 0;
  // A new maximum slope along this bearing is visible over nearer land.
  // Prefer a local crest for the melody, an open hollow for the low end.
  for (let d = 290; d < 24000; d *= 1.19) {
    const x = ex + rx * d, z = ez + rz * d;
    const y = height(x, z), slope = (y - ey) / d;
    if (!(slope > horizon)) continue;
    horizon = slope;
    const screenY = Math.tan(Math.atan(slope) - angle) / half;
    if (Math.abs(screenY) > .86) continue;
    const r = Math.max(2 * cellM, .055 * d);
    const a = height(x - rx * r, z - rz * r), b = height(x + rx * r, z + rz * r);
    const prominence = sign * (2 * y - a - b) / r;
    // The visible crop can be considerably tighter than the planned lens.
    // Prefer hollows and ridges that survive that crop, retaining the edge
    // candidates as a fallback where there is no interior sight line.
    const score = Math.min(.6, prominence) - .42 * Math.abs(screenY + (sign > 0 ? .11 : .36))
      - 1.8 * Math.max(0, Math.abs(screenY) - .4)
      - .18 * Math.abs(Math.log(d / (sign > 0 ? 3600 : 1850)));
    if (score > best) { best = score; distance = d; }
  }
  if (!distance) return null;
  const step = Math.max(cellM, distance * half * .029);
  const path = new Float64Array(2 * (STEPS + 1));
  let x = ex + rx * distance, z = ez + rz * distance;
  const sightSlope = sign > 0 ? Math.max(0, (height(x, z) - ey) / distance + .05) : 0;
  for (let i = 0; i <= STEPS; ++i) {
    if (i) {
      const cx = x - fz * step * sign, cz = z + fx * step * sign;
      // Follow the locally highest apparent crest, or lowest gully floor.
      // A small turning cost keeps a flat shelf from drifting off sideways.
      let value = -Infinity;
      for (let j = -2; j <= 2; ++j) {
        const px = cx + fx * step * j, pz = cz + fz * step * j;
        const v = sign * height(px, pz) - step * j * (sightSlope + .028 * j);
        if (v > value) { value = v; x = px; z = pz; }
      }
      if (!Number.isFinite(value)) return null;
    }
    path[i * 2] = x;
    path[i * 2 + 1] = z;
  }
  return { path, inverseRadius: 1 / Math.max(6, distance * half * .117) };
}

const PASSAGE_MS = 6400;

function passageFade(position) {
  return smoothstep(0, .14, Math.min(position, 1 - position));
}

function presenceAt(fx) {
  return smoothstep(.01, .19, Math.max(fx.energy || 0, fx.melody || 0, fx.bass || 0));
}

// Counterform's three-way handoff, evaluated from causal heard-time filters.
// Width already glides over 300 ms. Widen the overlap windows so a short
// transient can focus a spot without rapidly moving the lead to a new slope.
export function terrainLightAt(stereo, timeMs, ridge, fx) {
  const field = { ...stereoFieldAt(stereo, timeMs),
    lowBurst01: ridge?.lowBurst01 ?? 0, highBurst01: ridge?.highBurst01 ?? 0 };
  if (!Number.isFinite(ridge?.register01)) return field;
  const tone = .26 * ridge.register01 + .16 * (1 - clamp01(ridge.bassPressure01));
  const selector = stereo ? tone + .58 * field.width : tone / .42;
  const a = smoothstep(.32, .48, selector), b = smoothstep(.52, .68, selector);
  const phase = timeMs / PASSAGE_MS;
  const { energy = 0, bass = 0, melody = 0, treble = 0, kick = 0 } = fx;
  const power = .35 + .40 * energy + .18 * bass + .14 * melody + .11 * treble + .08 * kick;
  return { ...field, valley: 1 - a, shoulder: a - b, crest: b,
    master: presenceAt(fx) * passageFade(phase - Math.floor(phase)) * clamp01(power) };
}

function planLights(p, seed, route, tour, block) {
  const travelMs = route ? p.inlandFlight.travelMs : tour?.durationMs;
  const timeMs = Math.min((block + .5) * PASSAGE_MS, travelMs || Infinity);
  const heightAt = (x, z) => terrainHeightAt(p.data, x, z);
  let pose = scenePoseAt(p.view, { tour, timeMs });
  if (route) {
    const progress01 = clamp01(timeMs / Math.max(1, travelMs));
    pose = inlandFlightPose(pose, route, { gain: 1, timeMs, travelMs, progress01 }, { heightAt });
  }
  const hash = hashSeed(`${seed}/terrain-light/${block}`);
  const side = (hash & 1 ? -1 : 1) * (.23 + .53 * ((hash >>> 1) & 255) / 255);
  const cell = p.data.grid?.cellSizeM || 10;
  return { seed, route, tour, block,
    divide: trace(pose, heightAt, side - .22, 1, cell),
    shoulder: trace(pose, heightAt, -.22, 1, cell),
    valley: trace(pose, heightAt, .22 - side, -1, cell) };
}

function along(path, t, axis) {
  const k = t * STEPS, i = Math.min(STEPS - 1, Math.floor(k)), a = 2 * i + axis;
  return lerp(path[a], path[a + 2], k - i);
}

function place(light, trace, t, intensity, radiusScale) {
  light.set(along(trace.path, t, 0), along(trace.path, t, 1), trace.inverseRadius / radiusScale, intensity);
}

export function syncTerrainMusicLights(p, frame) {
  const { uCrestLight, uValleyLight, uCrestWake, uShoulderLight, uShoulderSplit } = p.uniforms;
  if (!uCrestLight) return;
  const crest = uCrestLight.value, valley = uValleyLight.value, wake = uCrestWake.value;
  crest.set(0, 0, 0, 0);
  valley.set(0, 0, 0, 0);
  wake.set(0, 0, 0, 0);
  uShoulderLight?.value.set(0, 0, 0, 0);
  uShoulderSplit?.value.set(0, 0);
  const { effects: fx, seed, timeMs, beatTransport: beat } = frame;
  if (!fx || !(timeMs > 0) || (!p.data?.groundAt && !p.data?.byIndex) || !p.view?.camera?.eyeStartM) return;
  // Physical presence, never a lingering atmosphere envelope alone.
  const energy = fx.energy || 0, melody = fx.melody || 0, bass = fx.bass || 0;
  const presence = presenceAt(fx);
  if (!presence) return;
  // Keep the geography independent of local tempo edits. Beat phase
  // accelerates travel on the beat and returns smoothly to zero offset.
  const phase = timeMs / PASSAGE_MS, block = Math.floor(phase), position = phase - block;
  const fade = passageFade(position);
  const pulse = beat?.freeTime ? 0 : beat?.phase01 || 0;
  const travel = position + .047 * fade * (pulse - smoothstep(0, 1, pulse));
  // The two traces run in opposite directions. A positive RMS balance
  // moves both to camera right. Taper the offset to zero at the endpoints
  // so a hard pan cannot leave the surveyed path or move the next passage.
  const field = frame.terrainLight;
  const offset = .72 * travel * (1 - travel) * (field?.balance || 0);
  const t = travel + offset;
  // Spread diffuse passages and focus short attacks in their own register.
  // Keep the burst focus, silence gate and electrical arrival timing intact.
  const spread = 1 + .42 * clamp01(field?.width);
  const envelope = presence * fade;
  const route = frame.songprintOrbitEnabled !== false && frame.performance?.songprintOrbit
    && p.inlandFlight?.route?.kind === 'inland' ? p.inlandFlight.route : null;
  const tour = p.cameraTour || p.view.tour;
  let plan = p.terrainLights;
  if (!plan || plan.block !== block || plan.seed !== seed || plan.route !== route || plan.tour !== tour) {
    plan = p.terrainLights = planLights(p, seed, route, tour, block);
  }
  let valleyPower, crestPower;
  if (field?.master != null) {
    // Share missing receivers' power among the remaining surveyed paths.
    // The lead never jumps to an invented location on a clipped map.
    const shoulder = uShoulderLight && uShoulderSplit && plan.shoulder;
    const count = Number(!!plan.valley) + Number(!!plan.divide) + Number(!!shoulder);
    if (!count) return;
    const spare = ((plan.valley ? 0 : field.valley) + (plan.divide ? 0 : field.crest)
      + (shoulder ? 0 : field.shoulder)) / count;
    valleyPower = field.master * (field.valley + spare);
    crestPower = field.master * (field.crest + spare);
    if (shoulder && field.shoulder + spare > 0) {
      // A pair of facets opens along a measured spur. One shared light
      // budget keeps the centre from whitening when the sides meet.
      place(uShoulderLight.value, shoulder, t, field.master * (field.shoulder + spare), 1.45 * spread);
      const path = shoulder.path;
      const dx = path[2 * STEPS] - path[0], dz = path[2 * STEPS + 1] - path[1];
      const split = (.13 + .35 * field.width + .13 * field.highBurst01) / Math.max(1, Math.hypot(dx, dz));
      uShoulderSplit.value.set(dx * split, dz * split);
    }
  } else {
    // Unscored previews and callers without a ridge history use the two
    // original local receivers.
    valleyPower = envelope * (.17 + .46 * bass + .19 * energy + .16 * (fx.kick || 0));
    crestPower = envelope * (.25 + .48 * melody + .25 * energy + .16 * (fx.treble || 0));
  }
  if (plan.valley) place(valley, plan.valley, travel - offset, valleyPower,
    spread * (1 - .38 * clamp01(field?.lowBurst01)));
  if (!plan.divide) return;
  place(crest, plan.divide, t, crestPower,
    spread * (1 - .38 * clamp01(field?.highBurst01)));
  // A held loud passage, repeated beats and decorative section cuts do
  // not warrant a discharge. Reserve it for a major change or summit cue.
  const lift = smoothstep(.55, .88, frame.music?.landMoment01 || 0) * smoothstep(.28, .65, fx.atmosphere || 0);
  const summit = smoothstep(.2, .76, frame.performance?.songprintWeather?.summitLight01 || 0);
  const electric = envelope * Math.max(lift, summit) * (1 - (frame.storm?.flash || 0));
  if (!(electric > 0)) return;
  const path = plan.divide.path, tail = Math.max(0, t - .42), mid = (tail + t) * .5;
  const x = along(path, tail, 0), z = along(path, tail, 1);
  const dx = x - crest.x, dz = z - crest.y;
  // Signed sagitta, as a fraction of the chord, fits the bend in one float.
  const bow = ((along(path, mid, 1) - z) * dx - (along(path, mid, 0) - x) * dz) / Math.max(1, dx * dx + dz * dz);
  wake.set(x, z, electric, bow);
}

// Shared in the terrain and tree passes, before exposure and aerial
// perspective. On grazing slopes one grid pixel spans many metres along
// the line of sight. Broaden only that axis so the core survives travel.
export const TERRAIN_MUSIC_GLSL = `
  uniform vec4 uCrestLight, uValleyLight, uShoulderLight; // east, south, inverse radius, power
  uniform vec2 uShoulderSplit;
  float localMusicLight(vec2 xz, vec2 ray, float minScale, vec4 light) {
    // Give the solo pool a broader skirt. Keep the wind and the electrical
    // wake on their original radii, independent of this lighting response.
    vec2 q = (xz - light.xy) * max(light.z, minScale) * (1. - .48 * min(1., light.w));
    float depth = dot(q, ray);
    float r2 = dot(q, q) - .94 * depth * depth;
    float rim = max(0., 1. - r2);
    return light.w * (.061 * rim * rim * rim + .63 * (1. - smoothstep(0., .055, r2)));
  }
  vec3 terrainMusicLight(vec2 xz, float dist, float face, float spine, float drainage) {
    float invDist = 1. / max(1., dist);
    vec2 ray = (xz - uCameraPos.xz) * invDist * (1. - smoothstep(.04, .36, face));
    float cool = localMusicLight(xz, ray, 13. * invDist, uCrestLight);
    float warm = localMusicLight(xz, ray, 13. * invDist, uValleyLight);
    vec3 light = vec3(.014, 1., .82) * cool * (.9 + .56 * spine)
      + vec3(1., .325, .029) * warm * (.62 + .65 * drainage);
    if (uShoulderLight.w > 0.) {
      vec2 q = (xz - uShoulderLight.xy) * max(7. * invDist, uShoulderLight.z);
      float flank = dot(q, uShoulderSplit);
      q -= sign(flank) * uShoulderSplit;
      float depth = dot(q, ray);
      float r2 = dot(q, q) - .90 * depth * depth;
      float beam = .10 * (1. - smoothstep(.05, .58, r2)) + .55 * (1. - smoothstep(0., .07, r2));
      vec3 tint = mix(vec3(1., .53, .18), vec3(.21, .92, .85), smoothstep(-.055, .055, flank));
      light += tint * (beam * (.75 + .45 * spine) * uShoulderLight.w);
    }
    return light;
  }
`;

export const CREST_WAKE_GLSL = `
  uniform vec4 uCrestWake;
  vec3 electricalCrest(vec2 xz, float spine, float grazing) {
    if (uCrestWake.z <= 0.) return vec3(0.);
    vec2 p = xz - uCrestLight.xy;
    vec2 chord = uCrestWake.xy - uCrestLight.xy;
    float k = clamp(dot(p, chord) / max(1., dot(chord, chord)), 0., 1.);
    vec2 bow = vec2(-chord.y, chord.x) * (4. * k * (1. - k) * uCrestWake.w);
    vec2 delta = (p - k * chord - bow) * uCrestLight.z;
    float d2 = dot(delta, delta);
    float rib = max(spine, .65 * grazing);
    float spark = .88 * (1. - smoothstep(.001, .028, d2)) + .14 * (1. - smoothstep(.03, .42, d2));
    return vec3(.62, .18, 1.) * (spark * (.16 + .84 * rib) * (1. - k * k) * uCrestWake.z);
  }
`;
