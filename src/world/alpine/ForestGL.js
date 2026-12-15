import { CROWN_GLSL } from './ForestProfile.js';
import { HORIZON_GLSL } from './TerrainOcclusion.js';
import { CINEMATIC_LIGHTING_GLSL } from './CinematicLighting.js';
import { SUMMIT_LIGHT_GLSL } from './SongprintAtmosphere.js';
import { TERRAIN_MUSIC_GLSL } from './TerrainMusicLight.js';
export { CROWN_GLSL, crownHalfWidth } from './ForestProfile.js';
// Range v2 forest instances on the GPU (Task 10): near conifers as small
// instanced meshes, the middle distance as instanced camera-facing
// silhouettes, and beyond that the canopy texture inside the terrain
// shader. Roots move with the shared musical deformation (DEFORM_GLSL);
// wind is a pure function of heard time and each tree's id, so pause holds
// and seeks reconstruct. Each kick also sends a gust front across the
// frame: crowns bend and catch light as it passes (gustAt). Light, sky
// fill and aerial perspective match the terrain so trees sit in the same
// air.
import { STORM_GLSL } from './RangeStorm.js';
import { DEFORM_GLSL, gustUniforms, useSlotRise } from './TerrainMaterial.js';
import { GUST_FRONTS, GUST_SWEEP_SEC } from './Gust.js';

import { MIST_GLSL, mistFlowUniforms } from './RangeAtmosphere.js';
import { OPENING_COVERAGE_GLSL } from './OpeningCoverage.js';
import { buildConiferAsset, familyFor, variantFor, FOREST_FAMILIES, FOREST_VARIANTS } from './ForestSpeciesAssets.js';
import { forestBatchFootprintPx, forestDetailWeight } from './ForestDetail.js';
import { riseFromUniforms } from './LandRise.js';
import { WIND_SWAY, GUST_LEAN, STORM_LEAN, WIND_DIR, WIND_MAX_GAIN, FOREST_MAX_LEAN } from './ForestWind.js';
import { setTerrainDrawMode } from './RailDraw.js';
import { restoreForestCulling } from './ForestCulling.js';
import { tourForestCount, tourForestBytes, tourUniverse, tourForestIndex, TOUR_KEY_SCALE } from './TourForest.js';
export { WIND_SWAY, GUST_LEAN, STORM_LEAN, WIND_DIR, WIND_MAX_GAIN, FOREST_MAX_LEAN };

// Match the terrain canopy's actual-camera handoff, including mirrors.
// Placement uses the closest point on the entire route, so its 8 km edge
// alone cannot describe what the current camera sees.
const FOREST_DISTANCE_GLSL = /* glsl */`
  ${OPENING_COVERAGE_GLSL}
  uniform vec4 uFarForest;
  float forestInstanceWeight(float distanceM, float startM, float endM) {
    if (endM <= startM) return 1.0;
    return 1.0 - smoothstep(startM, endM, distanceM);
  }
`;

const GUST_ATTACK_SEC = 0.7;
const GUST_DECAY_SEC = 2.4;
/** Crown brightening at a full gust: needles turning their pale sides up. */
const GUST_SHEEN = 0.05;
const GUST_SHEEN_DECAY_SEC = 1.0;

export const TREE_COMMON = /* glsl */`
  ${DEFORM_GLSL}
  uniform float uTime;
  // Gust fronts in flight: seconds since each front's kick, its strength,
  // and its way across the frame (+1 left to right, -1 right to left).
  uniform float uGustAge[${GUST_FRONTS}];
  uniform float uGustAmp[${GUST_FRONTS}];
  uniform float uGustDir[${GUST_FRONTS}];
  uniform float uForestKeep;
  uniform vec3 uCameraPos;
  // The score and storm's wind (ForestWind): x sway gain, y downwind lean.
  uniform vec2 uWind;
  uniform vec4 uValleyLight;
  in vec3 iPos;
  in vec2 iSize;   // height, width (metres)
  in vec2 iVar;    // variant, id 0..1
  out vec3 vWorld;
  out vec2 vLocal;  // x across (-.5...5), y up (0..1)
  out float vVar;
  out float vId;
  out float vGust;
  out float vRiseK;
  vec3 rootOf() { vec3 r = iPos; r.y += deformAt(iPos); return r; }
  bool hiddenByGlacier() {
    vec3 ice = glacierAt(iPos);
    return ice.x > 0.5 || iVar.y > ice.z;
  }
  // A gust front's envelope where it has reached: a quick rise, then a
  // settle over decay seconds (the shape of ridgeKickEnv).
  float gustEnv(float age, float decay) {
    if (age < 0.0) return 0.0;
    return age < ${GUST_ATTACK_SEC.toFixed(3)} ? age / ${GUST_ATTACK_SEC.toFixed(3)} : exp(-(age - ${GUST_ATTACK_SEC.toFixed(3)}) / decay);
  }
  // How the passing fronts press on this tree: x the signed lean (slow
  // settle, along each front's way), y the sheen (only the front itself,
  // so it reads as a moving band). A front sweeps across the frame in
  // GUST_SWEEP_SEC, so where a tree stands on screen, not how far away it
  // is, decides when it arrives.
  vec2 gustAt() {
    vec4 c = projectionMatrix * viewMatrix * vec4(iPos, 1.0);
    float sx = clamp(c.x / max(c.w, 1e-3), -1.2, 1.2);
    float lean = 0.0, sheen = 0.0;
    for (int i = 0; i < ${GUST_FRONTS}; i++) {
      float age = uGustAge[i] - ((sx * uGustDir[i]) * 0.5 + 0.5) * ${GUST_SWEEP_SEC.toFixed(3)} - iVar.y * 0.06;
      lean += uGustDir[i] * gustEnv(age, ${GUST_DECAY_SEC.toFixed(3)}) * uGustAmp[i];
      sheen = max(sheen, gustEnv(age, ${GUST_SHEEN_DECAY_SEC.toFixed(3)}) * uGustAmp[i]);
    }
    return vec2(clamp(lean, -1.0, 1.0), sheen);
  }
  vec2 windAt(float y01) {
    float ph = iVar.y * 6.2831;
    float s = sin(uTime * 0.65 + ph) * 0.6 + sin(uTime * 1.45 + ph * 1.7) * 0.25;
    vec2 sway = vec2(s, s * 0.4) * ${WIND_SWAY.toFixed(3)} * uWind.x;
    // The gust leans crowns the way the front travels (camera right in xz).
    vec2 gust = gustAt();
    vGust = gust.y;
    vec2 lean = normalize(vec2(viewMatrix[0][0], viewMatrix[2][0]) + 1e-5) * gust.x * ${GUST_LEAN.toFixed(3)};
    // Downwind along the fixed world wind the clouds drift on, not camera right.
    lean += vec2(${WIND_DIR[0].toFixed(6)}, ${WIND_DIR[1].toFixed(6)}) * uWind.y;
    // A soft local gust rolls out ahead of the low notes in the valley.
    // Measure at the root, so the mesh, billboard and depth passes agree.
    vec2 delta = (iPos.xz - uValleyLight.xy) * (.45 * uValleyLight.z);
    float pressure = max(0., 1. - dot(delta, delta));
    lean += delta * (.068 * pressure * uValleyLight.w);
    return (sway + lean) * iSize.x * y01 * y01;
  }
`;

const MESH_VERT = /* glsl */`
  invariant gl_Position;
  ${TREE_COMMON}
  in vec4 aBranch;
  in float iLodWeight;
  flat out float vLodWeight;
  flat out float vLodId;
  out vec4 vBranch;
  out vec3 vNormal;
  out float vOcc;
  void main() {
    vLodWeight = iLodWeight;
    vLodId = iVar.y;
    // Hidden trees avoid all profile, wind and gust work in both passes.
    if (iVar.y > uForestKeep || hiddenByGlacier()) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return;
    }
    vec3 root = rootOf();
    float base = crownBase(iVar.x, iVar.y);
    float y01 = aBranch.w > .5 ? base + (1.0 - base) * position.y : position.y;
    // One rotation per tree keeps the authored spacing between sprays;
    // each branch then swings a little on its own.
    float angle = 6.283185 * fract(sin(iVar.y * 127.1) * 43758.5453)
      + (fract(sin(iVar.y * 91.7 + aBranch.x * 311.7) * 43758.5453) - .5) * .7 * aBranch.w;
    vec2 radial = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * position.xz;
    float jitter = mix(.85, 1.15, fract(sin(iVar.y * 269.5 + aBranch.x * 183.3) * 43758.5453));
    float side = radial.x < 0.0 ? -1.0 : 1.0;
    float radius = crownHalfWidth(iVar.x, y01, iVar.y, side) / crownRatio(iVar.x) * iSize.y * jitter;
    vec2 xz = radial * (aBranch.w > .5 ? radius : (.12 + .14 * iVar.y) * (1.0 - .94 * y01));
    vec2 w = windAt(y01);
    vec3 p = root + vec3(xz.x + w.x, y01 * iSize.x, xz.y + w.y);
    // The rise lowers the whole tree with the land under it (LandRise.js).
    vRiseK = 1.0 + riseGrad(p).y;
    p.y += riseLift(p);
    vWorld = p;
    vLocal = vec2(position.x, y01);
    vVar = iVar.x; vId = iVar.y;
    vec2 nr = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * normal.xz;
    vNormal = normalize(vec3(nr.x, aBranch.w > .5 ? normal.y : .005, nr.y));
    vBranch = aBranch;
    // Crown self-occlusion: foliage near the stem and low in the crown sits
    // inside the canopy and sees less sky and sun than the outer sprays.
    float outer = smoothstep(.05, .85, length(position.xz));
    vOcc = aBranch.w > .5 ? mix(.5, 1.0, outer) * mix(.82, 1.0, smoothstep(.1, .9, position.y)) : .75;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

const BOARD_VERT = /* glsl */`
  invariant gl_Position;
  ${TREE_COMMON}
  out vec3 vRight;
  out vec3 vToCam;
  out vec2 vSize;
  uniform vec2 uViewportPx;
  void main() {
    if (iVar.y > uForestKeep || hiddenByGlacier()) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return;
    }
    vec3 root = rootOf();
    vec3 toCam = uCameraPos - root;
    toCam.y = 0.0;
    toCam = normalize(toCam);
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
    float y01 = position.y;
    vec2 w = windAt(y01);
    vec3 centre = root + vec3(w.x, position.y * iSize.x, w.y);
    vec3 risenCentre = centre;
    risenCentre.y += riseLift(centre);
    vec4 clip = projectionMatrix * viewMatrix * vec4(risenCentre, 1.0);
    float widthPx = iSize.y * projectionMatrix[1][1] * .5 * uViewportPx.y / max(clip.w, .001);
    // Reserve a pixel on each side for the silhouette footprint filter.
    // Its tent kernel preserves crown area as narrow trees cross pixels.
    float grow = max(2.0, widthPx + 2.0) / max(widthPx, .001);
    vec3 p = centre + right * position.x * iSize.y * grow;
    vRiseK = 1.0 + riseGrad(p).y;
    p.y += riseLift(p);
    vWorld = p;
    vLocal = vec2(position.x * grow, position.y);
    vSize = iSize;
    vVar = iVar.x; vId = iVar.y;
    vRight = right; vToCam = toCam;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

// Tour forest windows (TourForest.js): each tour instance carries its
// membership of the outgoing and incoming windows' sets. The tour's mesh
// shaders hide a tree that is not a mesh at this fade; its board shaders
// hide one that is, so each tree draws exactly once. Built by substitution:
// the rail's shader strings stay as they are.
const TOUR_HIDE = 'if (iVar.y > uForestKeep || hiddenByGlacier()) {';
const TOUR_GLSL = /* glsl */`
  in float iTour;          // bit 0: in the outgoing window's set; bit 1: in the incoming one
  uniform float uTourFade;
  bool tourMesh() {
    float key = fract(iVar.y * ${TOUR_KEY_SCALE.toFixed(1)});
    bool inA = mod(iTour, 2.0) > .5, inB = iTour > 1.5;
    return inB ? (inA || key < uTourFade) : (inA && key >= uTourFade);
  }
`;
/** A tree vertex shader for the tour layer: the mesh's hides trees that
 *  are not meshes now (`board` false), the board's those that are. */
export function tourVertexShader(src, board) {
  for (const part of [TOUR_HIDE, 'void main() {']) {
    if (src.split(part).length !== 2) throw new Error(`tour shader: ${part} must occur exactly once`);
  }
  return src.replace('void main() {', `${TOUR_GLSL}\n  void main() {`)
    .replace(TOUR_HIDE, `if (iVar.y > uForestKeep || hiddenByGlacier() || ${board ? '' : '!'}tourMesh()) {`);
}

const SHADE = /* glsl */`
  ${FOREST_DISTANCE_GLSL}
  ${CINEMATIC_LIGHTING_GLSL}
  ${SUMMIT_LIGHT_GLSL}
  ${TERRAIN_MUSIC_GLSL}
  ${HORIZON_GLSL}
  // The grid (uGridOrigin/uGridExtent, for the baked horizon).
  ${DEFORM_GLSL}
  uniform vec3 uLightDir;
  uniform vec3 uLightColor;
  uniform vec3 uSkyZenith;
  uniform vec3 uSkyHorizon;
  uniform vec3 uAirColor;
  uniform float uAirDensity;
  uniform float uAirHeightFalloff;
  uniform float uAmbientScale;
  uniform float uMoonAmbientScale;
  uniform float uSolarTransmission;
  uniform float uExposure;
  uniform vec3 pForestNear;
  uniform vec3 pForestFar;
  uniform float uDiag;
  uniform vec4 uNarrative;
  uniform vec4 uStorm;
  uniform mat4 uViewProj;
  uniform float uTime;
  in float vGust;
  in float vRiseK; // the rise's vertical stretch where this needle stood
  ${MIST_GLSL}
  ${STORM_GLSL}
  vec3 tonemap(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  // Crown self-occlusion of the fragment being shaded (1 = open).
  float gTreeOcc = 1.0;
  vec4 shadeTree(vec3 n, vec3 world, float core) {
    float dist = length(world - uCameraPos);
    vec3 base = mix(pForestNear, pForestFar, smoothstep(1500.0, 12000.0, dist));
    base *= 0.8 + 0.4 * fract(vVar * 0.37 + vId * 3.1) ;
    #if defined(BOARD_CROWN) || defined(MESH_CROWN)
      vec3 tint = vVar < .5 ? vec3(1.04, 1.02, .94) : vVar < 1.5 ? vec3(.95, 1.01, 1.06) : vVar < 2.5 ? vec3(.94, .94, .98) : vec3(.98, 1.01, .96);
      base *= tint * mix(.65, 1.0, smoothstep(.1, .85, vLocal.y)) * mix(1.0, .78, core);
    #else
      base *= mix(0.55, 1.0, core);
    #endif
    // Tips catch the sky: crowns read against the forest behind them.
    #if defined(BOARD_CROWN) || defined(MESH_CROWN)
      base *= 1.0 + .12 * smoothstep(.55, .95, vLocal.y);
    #else
      base *= 1.0 + 0.5 * smoothstep(0.55, 0.95, vLocal.y);
    #endif
    float wrap = 0.3;
    float key = max((dot(n, uLightDir) + wrap) / (1.0 + wrap), 0.0);
    float sunVis = 1.0;
    if (uCinematic.x > .5) {
      sunVis = sunHorizonVisibility((world.xz - uGridOrigin) / uGridExtent, stretchedLight(uLightDir, vRiseK));
      wrap = uCinematic.w + .10;
      key = max((dot(n, uLightDir) + wrap) / (1.0 + wrap), 0.0) * mix(uCinematic.z, 1.0, sunVis);
    }
    float opening = stormOpening(world);
    float receiverShadow = stormShadow(opening);
    vec3 hemi = mix(uSkyHorizon * 0.55, uSkyZenith, 0.5 + 0.5 * n.y) * stormAmbient(uAmbientScale, uMoonAmbientScale, opening);
    if (uCinematic.x > .5) hemi = cinematicFill(hemi, key);
    hemi = receiverFill(hemi, uReceiverFillMin);
    vec3 lit = base * (hemi * (0.55 + 0.45 * core) * gTreeOcc + uLightColor * key * mix(.6, 1.0, gTreeOcc) * receiverShadow);
    if (uCinematic.x > .5) {
      lit = base * (hemi * (0.55 + 0.45 * core) * gTreeOcc + cinematicKey(uLightColor) * key * mix(.6, 1.0, gTreeOcc) * receiverShadow);
    }
    lit += base * uLightColor * (key * sunVis * gTreeOcc * receiverShadow * summitLight(world));
    // As the storm breaks, the same sunlit swathes as the ground beneath.
    lit += base * uLightColor * key * uStorm.z * opening * 0.85;
    // Thin crown edges transmit a solar backlight. Both real conifers and
    // alpha-tested silhouettes use their own normal/core with this shared
    // response; key radiance already contains visibility exactly once.
    vec3 toViewer = normalize(uCameraPos - world);
    float backlight = pow(max(dot(-uLightDir, toViewer), 0.0), 2.0);
    float backface = max(-dot(n, uLightDir), 0.0);
    float crown = smoothstep(0.15, 0.8, vLocal.y);
    lit += terrainMusicLight(world.xz, dist, .11, crown, crown) * (.27 + .55 * crown);
    float thin = mix(0.35, 1.0, 1.0 - core);
    lit += base * uLightColor * (uSolarTransmission * backlight * backface * crown * thin) * sunVis;
    // A passing gust turns the crowns' pale sides up to the sky and key
    // light. Added rather than scaled, so it reads at night too.
    if (uCinematic.x > .5) {
      lit += (cinematicFill(uSkyHorizon * uAmbientScale * 0.5, key) + uLightColor * 0.5 * sunVis) * (${GUST_SHEEN.toFixed(3)} * vGust * crown);
    } else {
      lit += (uSkyHorizon * uAmbientScale * 0.5 + uLightColor * 0.5) * (${GUST_SHEEN.toFixed(3)} * vGust * crown);
    }
    float heightTerm = exp(-max(0.0, world.y - uCameraPos.y * 0.25) * uAirHeightFalloff);
    float air = 1.0 - exp(-dist * uAirDensity * (0.35 + 0.65 * heightTerm));
    float mistCrown;
    float mist = mistAmount(uCameraPos, world, mistCrown);
    vec3 surface = tonemap(lit * uExposure);
    if (uCinematic.x > .5) {
      mist = cinematicMistAmount(mist, dist, uMistFill);
      surface = cinematicGrade(surface);
      air = cinematicAirAmount(dist, heightTerm, uAirDensity);
    }
    vec3 mistColor = mistColorAt(uCameraPos, world);
    vec3 airColor = uAirColor;
    if (uCinematic.x > .5) {
      mistColor = cinematicMistColor(mistColor, uSkyZenith, dist);
      mistColor = mix(mistColor, uMistColor, mistCrown);
      airColor = cinematicMistColor(airColor, uSkyZenith, dist);
    }
    // Forward scatter toward the key, as the ground's mist (no cloud
    // transmission reaches the trees).
    mistColor = min(mistColor + uLightColor * 0.07 * mistPhase(normalize(world - uCameraPos), uLightDir)
      * (1.0 - uStorm.x), vec3(0.9));
    vec3 color = mix(surface, mistColor, mist);
    color = mix(color, airColor, clamp(air, 0.0, 0.96));
    color = mix(color, rainColor(), rainVeil(world, dist) * 0.8);
    if (uDiag > 0.5) return vec4(1.0, 0.0, 1.0, 1.0);
    color = mix(uSkyHorizon, color, uNarrative.z);
    return vec4(pow(max(color, 0.0), vec3(1.0 / 2.2)), 1.0);
  }
`;

const MESH_FRAG = /* glsl */`
  precision highp float;
  uniform vec3 uCameraPos;
  in vec3 vWorld; in vec2 vLocal; in float vVar; in float vId; in vec3 vNormal; in vec4 vBranch; in float vOcc;
  flat in float vLodWeight;
  flat in float vLodId;
  out vec4 outColor;
  ${SHADE}
  MESH_COVERAGE
  void main() {
    gTreeOcc = vOcc;
    float cov = meshCoverage() * forestInstanceWeight(length(uCameraPos - vWorld), uFarForest.x, uFarForest.y)
      * forestCoverageWeight((vWorld.xz - uGridOrigin) / uGridExtent, uTourEye.w, 1.0 - uLandRise.x);
    // Every quad lane contributes before coverage can terminate a fragment.
    float phase = vBranch.y * 6.283185 * 8.0 + vBranch.x * 11.0 + vId * 31.0;
    float detail = 1.0 - smoothstep(.25, .5, fwidth(phase) / 6.283185);
    if (!forestLodSelected()) discard;
    #ifdef FOREST_CORE
      if (cov < 254.5 / 255.0) discard;
      cov = 1.0;
    #elif defined(FOREST_BLEND)
      if (cov < 1.0 / 255.0) discard;
      // Solid interiors were already depth-tested and drawn in layer zero.
      if (cov >= 254.5 / 255.0) discard;
    #else
      if (cov < .5) discard;
      cov = 1.0;
    #endif
    vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
    n = normalize(n + .08 * detail * sin(phase) * vec3(1.0, .3, -.7) * vBranch.w);
    float core = mix(.75, .9 - .4 * vBranch.z, vBranch.w);
    vec3 color = shadeTree(n, vWorld, core).rgb;
    #ifdef FOREST_DEBUG
      color = vec3(1.0, 0.0, 0.0);
    #endif
    outColor = vec4(color * cov, cov);
  }
`;

const SILHOUETTE = /* glsl */`
  ${CROWN_GLSL}
  // Integral of the unit-radius triangular screen-space footprint.
  float footprintCDF(float x) {
    float t = clamp(x, -1.0, 1.0);
    return t < 0.0 ? .5 * (t + 1.0) * (t + 1.0) : 1.0 - .5 * (1.0 - t) * (1.0 - t);
  }
  float treeCoverage(vec2 l, out float core, out float side) {
    float dv = fwidth(l.y), fw = max(fwidth(l.x), .000001);
    // Preserve placed dimensions here; elevation/proportion traits are Phase 2.
    float scale = 1.0 / crownRatio(vVar);
    float left = crownHalfWidthFiltered(vVar, l.y, vId, -1.0, dv) * scale;
    float right = crownHalfWidthFiltered(vVar, l.y, vId, 1.0, dv) * scale;
    // A physical bole, especially below the lodgepole's high crown.
    float bole = (.12 + .14 * vId) / max(vSize.y, .001)
      * (1.0 - smoothstep(crownBase(vVar, vId), crownBase(vVar, vId) + .035, l.y));
    left = max(left, bole); right = max(right, bole);
    float hw = l.x < 0.0 ? left : right;
    // Integrate edges at every width: resolving a crown's lighting does not
    // stop its outline from crossing pixel boundaries.
    float filtered = footprintCDF((right - l.x) / fw) - footprintCDF((-left - l.x) / fw);
    float widthPx = (left + right) / fw;
    // Keep mean lighting while the cross-section is only a few pixels wide.
    float resolved = smoothstep(4.0, 8.0, widthPx);
    // An unresolved pixel sees the crown's mean, not a flashing flank normal.
    core = mix(.5, clamp(1.0 - abs(l.x) / max(hw, .001), 0.0, 1.0), resolved);
    side = clamp(l.x / max(hw, .001), -1.0, 1.0) * resolved;
    return filtered;
  }
`;

const BOARD_FRAG = /* glsl */`
  precision highp float;
  uniform vec3 uCameraPos;
  in vec3 vWorld; in vec2 vLocal; in float vVar; in float vId; in vec3 vRight; in vec3 vToCam; in vec2 vSize;
  out vec4 outColor;
  ${SHADE}
  ${SILHOUETTE}
  void main() {
    float core, side;
    float cov = treeCoverage(vLocal, core, side) * forestInstanceWeight(length(uCameraPos - vWorld), uFarForest.x, uFarForest.y)
      * forestCoverageWeight((vWorld.xz - uGridOrigin) / uGridExtent, uTourEye.w, 1.0 - uLandRise.x);
    #ifdef FOREST_BLEND
      if (cov < 1.0 / 255.0) discard;
    #else
      if (cov < .5) discard;
      cov = 1.0;
    #endif
    float tilt = vVar < .5 ? .25 : vVar < 1.5 ? .4 : vVar < 2.5 ? .25 : .5;
    vec3 n = normalize(vRight * side + vec3(0.0, tilt, 0.0) + vToCam * sqrt(max(0.0, 1.0 - side * side)));
    vec3 color = shadeTree(n, vWorld, core).rgb;
    #ifdef FOREST_DEBUG
      color = vec3(0.0, 0.0, 1.0);
    #endif
    outColor = vec4(color * cov, cov);
  }
`;

const BOARD_DEPTH_FRAG = /* glsl */`
  precision highp float;
  uniform vec3 uCameraPos;
  uniform vec2 uGridOrigin, uGridExtent, uLandRise;
  uniform vec4 uTourEye;
  ${FOREST_DISTANCE_GLSL}
  in vec3 vWorld; in vec2 vLocal; in float vVar; in float vId; in vec3 vRight; in vec3 vToCam; in vec2 vSize;
  out vec4 outColor;
  ${SILHOUETTE}
  void main() { float core, side; if (treeCoverage(vLocal, core, side) * forestInstanceWeight(length(uCameraPos - vWorld), uFarForest.x, uFarForest.y)
    * forestCoverageWeight((vWorld.xz - uGridOrigin) / uGridExtent, uTourEye.w, 1.0 - uLandRise.x) < .5) discard; outColor = vec4(0.0); }
`;
const MESH_DEPTH_FRAG = /* glsl */`
  precision highp float;
  uniform vec2 uGridOrigin, uGridExtent, uLandRise;
  uniform vec4 uTourEye;
  ${FOREST_DISTANCE_GLSL}
  uniform vec3 uCameraPos;
  in vec3 vWorld; in vec3 vNormal; in vec4 vBranch; in float vId;
  flat in float vLodWeight;
  flat in float vLodId;
  out vec4 outColor;
  MESH_COVERAGE
  void main() {
    float cov = meshCoverage() * forestInstanceWeight(length(uCameraPos - vWorld), uFarForest.x, uFarForest.y)
      * forestCoverageWeight((vWorld.xz - uGridOrigin) / uGridExtent, uTourEye.w, 1.0 - uLandRise.x);
    if (!forestLodSelected()) discard;
    #ifdef FOREST_CORE
      if (cov < 254.5 / 255.0) discard;
    #else
      if (cov < .5) discard;
    #endif
    outColor = vec4(0.0);
  }
`;

// Both twins use exactly the same normal and branch-coordinate coverage.
const MESH_COVERAGE = /* glsl */`
  // Screen pixels and a flat instance id give both geometries exactly the
  // same deterministic choice in colour/core/depth. No time or world-space
  // interpolation enters the pattern. Each render target has its own grid.
  float forestLodNoise() {
    uvec2 px = uvec2(floor(gl_FragCoord.xy));
    uint h = px.x * 0x9e3779b9u ^ px.y * 0x85ebca6bu ^ uint(vLodId * 65535.0 + .5);
    h ^= h >> 16u; h *= 0x7feb352du;
    h ^= h >> 15u; h *= 0x846ca68bu;
    h ^= h >> 16u;
    return float(h & 0x00ffffffu) / 16777216.0;
  }
  bool forestLodSelected() {
    // Full=+w, lite=-(1-w); ordinary meshes use the default +1.
    if (abs(vLodWeight) >= 1.0) return true;
    float threshold = vLodWeight < 0.0 ? 1.0 + vLodWeight : vLodWeight;
    bool detail = forestLodNoise() < threshold;
    return vLodWeight < 0.0 ? !detail : detail;
  }
  float meshCoverage() {
    vec3 n = normalize(vNormal), eye = normalize(uCameraPos - vWorld);
    float facing = dot(n, eye);
    // The trunk's silhouette fades where it turns edge-on. Foliage sprays
    // are thin cards: their outline is the ragged contour below instead.
    float edge = mix(clamp(abs(facing) / max(fwidth(facing), .000001), 0.0, 1.0), 1.0, vBranch.w);
    float phase = vBranch.y * 6.283185 * 12.0 + vBranch.x * 13.0 + vId * 23.0;
    float detail = 1.0 - smoothstep(.25, .5, fwidth(phase) / 6.283185);
    // Needle tufts: an irregular serrated edge (two incommensurate
    // periods), deeper on the sprays than on the trunk.
    float tuft = (.5 + .5 * sin(phase)) * (.55 + .45 * sin(phase * .37 + vBranch.x * 29.0 + vId * 7.0));
    float cut = 1.0 - mix(.14, .26, vBranch.w) * detail * tuft;
    float fringe = clamp(.5 + (cut - vBranch.z) / max(fwidth(vBranch.z), .000001), 0.0, 1.0);
    return edge * mix(1.0, fringe, vBranch.w);
  }
`;

// Allow 8 MiB for JS numeric-array growth, typed conversion and position /
// normal / branch copies while assets are built. This is an accounting
// allowance, not a measurement of a JavaScript engine or driver heap.
export const FOREST_ASSET_BUILD_BYTES = 8 * 1024 ** 2;
export const forestGroupingBytes = count => count * 16 + 64 * 1024;
/** Additional CPU ownership for span indices/cell starts and their build
 * scratch. C<=N cells: retained 4N+4C, scratch 4N+4C; GPU arrays are unchanged. */
export const forestSpanBytes = count => count > 0 ? count * 16 + 64 * 1024 : 0;

/** A near conifer asset (ForestSpeciesAssets.js) as indexed geometry; the
 *  vertex shader maps its coordinates to each tree's species and size. */
export function coniferGeometry(THREE, { lod = 1, family = 1, variant = 0 } = {}) {
  const a = buildConiferAsset({ family, variant, lod });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(a.position, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(a.normal, 3));
  geo.setAttribute('aBranch', new THREE.Float32BufferAttribute(a.branch, 4));
  geo.setIndex(new THREE.BufferAttribute(a.index, 1));
  geo.userData.asset = a.stats;
  return geo;
}

export function billboardGeometry(THREE) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
  return geo;
}

/** A second representation of an instanced batch: the same per-instance
 *  attributes (no extra bytes, same trees) over another base asset. */
function reinstanced(THREE, base, source) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  for (const [k, v] of Object.entries(base.attributes)) geo.setAttribute(k, v);
  for (const k of ['iPos', 'iSize', 'iVar']) geo.setAttribute(k, source.attributes[k]);
  geo.instanceCount = source.instanceCount;
  return geo;
}

/** Instanced geometry for a subset of placed trees. */
function instanced(THREE, base, instances, stride, indices, spans = false) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  for (const [k, v] of Object.entries(base.attributes)) geo.setAttribute(k, v);
  const n = indices.length;
  const p = new Float32Array(n * 3), s = new Float32Array(n * 2), v = new Float32Array(n * 2);
  indices.forEach((i, k) => {
    const o = i * stride;
    p[k * 3] = instances[o]; p[k * 3 + 1] = instances[o + 1]; p[k * 3 + 2] = instances[o + 2];
    s[k * 2] = instances[o + 3]; s[k * 2 + 1] = instances[o + 4];
    v[k * 2] = instances[o + 5]; v[k * 2 + 1] = instances[o + 6];
  });
  // The static mesh's same buffers can start at a contiguous tree offset,
  // like the tour twins. No repacking or ordering change is involved.
  const attribute = (array, size) => spans
    ? new THREE.InterleavedBufferAttribute(new THREE.InstancedInterleavedBuffer(array, size, 1), size, 0)
    : new THREE.InstancedBufferAttribute(array, size);
  geo.setAttribute('iPos', attribute(p, 3));
  geo.setAttribute('iSize', attribute(s, 2));
  geo.setAttribute('iVar', attribute(v, 2));
  geo.instanceCount = n;
  return { geo, bytes: p.byteLength + s.byteLength + v.byteLength };
}

/**
 * Forest objects per band. `uniforms` are the terrain's (shared light,
 * air, deformation, palette); forest adds uTime (heard seconds, for wind),
 * uGustAge/uGustAmp/uGustDir (the kicks' gust fronts)
 * and uForestKeep (the quality rung's stable fraction, applied per id in
 * the vertex shader, so a rung change never rebuilds the forest).
 * Returns { byBand: { far: [...Mesh], mid, near }, depth: [...Mesh],
 * depthByBand: { far, mid, near } (depth meshes per band), bytes, counts, dispose }.
 *
 * `tour` ({ seed }, the placement seed) adds a two-camera forest's tour
 * layer (forest.tour, TourForest.js): on its shot tour the view draws each
 * mesh-ring tree as a mesh only near the current window's camera path, and
 * every other one as a billboard. Its objects start hidden; the rail draws
 * exactly what it draws without the layer.
 */
export function createForest(THREE, placed, uniforms, { partitioned = true, forestDebug = false, tour = null, slotRise = false } = {}) {
  const instanceStride = placed.stride;
  const tourTrees = tourForestCount(placed);
  const tourLayer = !!tour && !!placed.railCount && tourTrees > 0;
  const tourBytes = tourLayer ? tourForestBytes(placed) : 0;
  const u = { ...uniforms, ...mistFlowUniforms(THREE, uniforms), uTime: uniforms.uTime || { value: 0 }, uForestKeep: uniforms.uForestKeep || { value: 1 },
    uOpeningCoverage: uniforms.uOpeningCoverage || { value: null },
    uFarForest: uniforms.uFarForest || { value: new THREE.Vector4() },
    uSummitLight: uniforms.uSummitLight || { value: new THREE.Vector4(0, 0, 0, 0) },
    uCrestLight: uniforms.uCrestLight || { value: new THREE.Vector4(0, 0, 0, 0) },
    uValleyLight: uniforms.uValleyLight || { value: new THREE.Vector4(0, 0, 0, 0) },
    uShoulderLight: uniforms.uShoulderLight || { value: new THREE.Vector4(0, 0, 0, 0) },
    uShoulderSplit: uniforms.uShoulderSplit || { value: new THREE.Vector2(0, 0) },
    uSummitFalloff: uniforms.uSummitFalloff || { value: new THREE.Vector3() },
    uCinematic: uniforms.uCinematic || { value: new THREE.Vector4(0, 1, .5, .18) },
    uCinematicAir: uniforms.uCinematicAir || { value: new THREE.Vector4(1, 1, 0, 0) },
    uHorizon: uniforms.uHorizon || { value: null }, uHorizonSize: uniforms.uHorizonSize || { value: new THREE.Vector2() },
    uGridOrigin: uniforms.uGridOrigin || { value: new THREE.Vector2() }, uGridExtent: uniforms.uGridExtent || { value: new THREE.Vector2(1, 1) },
    uStorm: uniforms.uStorm || { value: new THREE.Vector4() },
    uRainSeed: uniforms.uRainSeed || { value: 0 }, uWind: uniforms.uWind || { value: new THREE.Vector2(1, 0) },
    uReceiverFillMin: uniforms.uReceiverFillMin || { value: 0 },
    uViewProj: uniforms.uViewProj || { value: new THREE.Matrix4() },
    uViewportPx: uniforms.uViewportPx || { value: new THREE.Vector2(1, 1) },
    ...(uniforms.uGustAge ? {} : gustUniforms()) };
  // The six forest materials over one pair of vertex shaders: created in
  // this order (their ids order the opaque sort), with these defines,
  // blending and depth state.
  const shaderSet = (meshVert, boardVert, uniforms) => {
    const mat = (vert, frag, depth = false) => {
      const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vert, fragmentShader: frag, uniforms });
      // Ordinary mesh-ring assets have no LOD scalar; they keep full coverage.
      m.defaultAttributeValues.iLodWeight = [1];
      if (forestDebug && !depth) m.defines.FOREST_DEBUG = 1;
      // A composed stage: roots stand on their own slot's rise (LandRise.js).
      if (slotRise) useSlotRise(m);
      if (depth) m.colorWrite = false;
      else if (partitioned) { m.depthFunc = THREE.LessEqualDepth; m.depthWrite = false; }
      return m;
    };
    const set = {
      mesh: mat(`${CROWN_GLSL}\n${meshVert}`, MESH_FRAG.replace('MESH_COVERAGE', MESH_COVERAGE)),
      meshDepth: mat(`${CROWN_GLSL}\n${meshVert}`, MESH_DEPTH_FRAG.replace('MESH_COVERAGE', MESH_COVERAGE), true),
      meshCore: mat(`${CROWN_GLSL}\n${meshVert}`, MESH_FRAG.replace('MESH_COVERAGE', MESH_COVERAGE)),
      meshCoreDepth: mat(`${CROWN_GLSL}\n${meshVert}`, MESH_DEPTH_FRAG.replace('MESH_COVERAGE', MESH_COVERAGE), true),
      board: mat(boardVert, BOARD_FRAG), boardDepth: mat(boardVert, BOARD_DEPTH_FRAG, true),
    };
    set.board.defines.BOARD_CROWN = 1;
    set.mesh.defines.MESH_CROWN = 1;
    set.meshCore.defines.MESH_CROWN = 1;
    set.meshCore.defines.FOREST_CORE = 1; set.meshCoreDepth.defines.FOREST_CORE = 1;
    if (partitioned) {
      for (const m of [set.mesh, set.board]) {
        m.defines.FOREST_BLEND = 1;
        m.transparent = true; m.premultipliedAlpha = true; m.blending = THREE.CustomBlending;
        m.blendEquation = m.blendEquationAlpha = THREE.AddEquation;
        m.blendSrc = m.blendSrcAlpha = THREE.OneFactor;
        m.blendDst = m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
      }
    }
    for (const m of Object.values(set)) m.side = THREE.DoubleSide;
    return set;
  };
  const materials = shaderSet(MESH_VERT, BOARD_VERT, u);
  // Base assets are built only for the (lod, family, variant) batches a
  // forest actually uses, and shared by every instance batch of that kind.
  const bases = new Map();
  const assetFor = (lod, family, variant) => {
    const key = `${lod}:${family}:${variant}`;
    if (!bases.has(key)) bases.set(key, coniferGeometry(THREE, { lod, family, variant }));
    return bases.get(key);
  };
  const baseBoard = billboardGeometry(THREE);
  const byBand = { far: [], mid: [], near: [] }, depth = [], depthByBand = { far: [], mid: [], near: [] }, geos = [], detailGroups = [];
  const bandName = ['far', 'mid', 'near'];
  let bytes = 0;
  const counts = { meshDetail: 0, mesh: 0, billboard: 0 };
  const batches = { meshDetail: 0, mesh: 0, billboard: 0 };
  // Each batch's trees that its rail places alike lead it (ForestCover): a
  // view on its rail draws only those, plus the rail-only batches the tour
  // never draws (RailDraw.js). Copied out: no closure here may retain the
  // placement buffers.
  const modeGeometries = [], railCount = placed.railCount ? { ...placed.railCount } : null;
  // With the tour layer, the tour draws its mesh-ring trees from the layer:
  // every static mesh-ring batch draws none of them there (tourStatic).
  const tourSources = [];
  // nearLod tags the detail ring's paired assets. Their original seven
  // per-tree floats remain shared; each batch adds only one GPU scalar.
  const addBatch = (kind, base, data, idx, b, colorMat, depthMat, { from = null, nearLod = null, railOnly = false } = {}) => {
    let geo;
    if (from) geo = reinstanced(THREE, base, from);
    else {
      const built = instanced(THREE, base, data, instanceStride, idx, kind !== 'billboard');
      geo = built.geo;
      bytes += built.bytes;
      counts[kind] += idx.length;
      batches[kind]++;
    }
    if (nearLod) {
      const weight = new THREE.InstancedBufferAttribute(new Float32Array([nearLod === 'detail' ? 1 : 0]), 1, false, idx.length);
      weight.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('iLodWeight', weight);
      bytes += weight.array.byteLength;
    }
    geo.userData.asset = base.userData.asset;
    // Mesh trees draw a conservative contiguous span in their original order.
    if (kind !== 'billboard') geo.userData.forestCull = { uniforms: u, prefix: true, spans: true };
    geos.push(geo);
    const railLimit = railCount?.[kind];
    if (railOnly) {
      geo.userData.instanceCounts = { rail: idx.length, tour: 0 };
      setTerrainDrawMode(geo, 'rail');
      modeGeometries.push(geo);
    } else if (railLimit != null) {
      let rail = 0;
      while (rail < idx.length && idx[rail] < railLimit) rail++;
      if (tourLayer && kind !== 'billboard') {
        geo.userData.instanceCounts = { rail, tour: 0 };
        setTerrainDrawMode(geo, 'rail');
        modeGeometries.push(geo);
      } else if (rail < idx.length) {
        geo.userData.instanceCounts = { rail, tour: idx.length };
        setTerrainDrawMode(geo, 'rail');
        modeGeometries.push(geo);
      }
    }
    const tag = (mesh) => {
      if (nearLod) { mesh.userData.nearLod = nearLod; mesh.visible = nearLod === 'detail'; }
      if (tourLayer && kind !== 'billboard') mesh.userData.tourStatic = true;
      return mesh;
    };
    if (partitioned && kind !== 'billboard') {
      // Instanced objects cannot sort individual trees. Restore their solid
      // interiors before soft edges, including self-occluding branch skirts.
      const core = tag(new THREE.Mesh(geo, materials.meshCore)); core.frustumCulled = false;
      const coreDepth = tag(new THREE.Mesh(geo, materials.meshCoreDepth)); coreDepth.frustumCulled = false;
      const bandDepth = tag(new THREE.Mesh(geo, materials.meshCoreDepth)); bandDepth.frustumCulled = false;
      byBand[bandName[b]].push(core); depth.push(coreDepth); depthByBand[bandName[b]].push(bandDepth);
    }
    const m = tag(new THREE.Mesh(geo, colorMat)); m.frustumCulled = false;
    if (partitioned) { m.renderOrder = 1; m.layers.set(1); }
    const d = tag(new THREE.Mesh(geo, depthMat)); d.frustumCulled = false;
    if (partitioned) d.layers.set(2);
    byBand[bandName[b]].push(m);
    depth.push(d);
    // A second depth mesh (same geometry and material) for the band's own
    // depth scene: a mesh has one parent scene.
    const db = tag(new THREE.Mesh(geo, depthMat)); db.frustumCulled = false;
    if (partitioned) db.layers.set(2);
    depthByBand[bandName[b]].push(db);
    return geo;
  };
  // The tour layer (forest.tour): one twin per static mesh-ring batch that
  // the tour draws, filled with that batch's trees near the window's path
  // (TourForest.js), and per band one demote board holding every mesh-ring
  // tree, which draws those that are not meshes now. All start hidden and
  // empty; no twin is switched (instanceCounts). Each render draws a twin's
  // span (ForestCulling forestSpan, forestCull.spans): the contiguous run
  // of the trees it holds, in their order, from the first to the last whose
  // own box can reach that render's volume, bound over the prefix it draws
  // (forestCull.prefix); none when no tree can. tour.spans false culls a
  // twin whole, like a static batch. The boards, like every billboard, are
  // never culled.
  const tourByBand = { far: [], mid: [], near: [] }, tourDepth = [], tourDepthByBand = { far: [], mid: [], near: [] };
  const twins = [], boards = [], tourDetailGroups = [], tourGeos = [], twinOf = new Map();
  let tourMaterials = null, tourU = null;
  const dynamic = (array, size, meshPerAttribute = 1) => {
    const a = new THREE.InstancedBufferAttribute(array, size, false, meshPerAttribute);
    a.setUsage(THREE.DynamicDrawUsage);
    return a;
  };
  // addBatch's partitioned layout, over the tour's materials.
  const addTourMeshes = (geo, b, mats, nearLod = null) => {
    const tag = (mesh) => {
      mesh.frustumCulled = false; mesh.visible = false; mesh.userData.tourLayer = true;
      if (nearLod) mesh.userData.nearLod = nearLod;
      return mesh;
    };
    if (partitioned && mats.core) {
      const core = tag(new THREE.Mesh(geo, mats.core));
      const coreDepth = tag(new THREE.Mesh(geo, mats.coreDepth));
      const bandDepth = tag(new THREE.Mesh(geo, mats.coreDepth));
      tourByBand[bandName[b]].push(core); tourDepth.push(coreDepth); tourDepthByBand[bandName[b]].push(bandDepth);
    }
    const m = tag(new THREE.Mesh(geo, mats.color));
    if (partitioned) { m.renderOrder = 1; m.layers.set(1); }
    const d = tag(new THREE.Mesh(geo, mats.depth));
    if (partitioned) d.layers.set(2);
    tourByBand[bandName[b]].push(m); tourDepth.push(d);
    const db = tag(new THREE.Mesh(geo, mats.depth));
    if (partitioned) db.layers.set(2);
    tourDepthByBand[bandName[b]].push(db);
  };
  // A twin's per-tree attributes read their buffers through an offset
  // (InterleavedBufferAttribute, stride = item size), so a render can draw
  // any contiguous span of its trees: ForestCulling swaps in attributes
  // whose offset starts at the span's first tree (forestCull.spans).
  const spanned = (array, size) => {
    const data = new THREE.InstancedInterleavedBuffer(array, size, 1);
    data.setUsage(THREE.DynamicDrawUsage);
    return new THREE.InterleavedBufferAttribute(data, size, 0);
  };
  const twinGeometry = (base, n) => {
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    for (const [k, v] of Object.entries(base.attributes)) geo.setAttribute(k, v);
    geo.setAttribute('iPos', spanned(new Float32Array(3 * n), 3));
    geo.setAttribute('iSize', spanned(new Float32Array(2 * n), 2));
    geo.setAttribute('iVar', spanned(new Float32Array(2 * n), 2));
    geo.setAttribute('iTour', spanned(new Uint8Array(n), 1));
    geo.instanceCount = 0;
    geo.userData.asset = base.userData.asset;
    geo.userData.forestCull = { uniforms: u, prefix: true, spans: tour.spans !== false };
    tourGeos.push(geo);
    return geo;
  };
  // The twins, in static batch order, and their materials: created after
  // every static mesh-ring batch and before the static boards, so object
  // ids keep today's mesh-before-board order where their depths tie.
  const buildTwins = () => {
    tourU = { ...u, uTourFade: { value: 1 } };
    tourMaterials = shaderSet(tourVertexShader(MESH_VERT, false), tourVertexShader(BOARD_VERT, true), tourU);
    for (const m of Object.values(tourMaterials)) m.defines.FOREST_TOUR = 1;
    const mats = { core: tourMaterials.meshCore, coreDepth: tourMaterials.meshCoreDepth, color: tourMaterials.mesh, depth: tourMaterials.meshDepth };
    for (const { kindIndex, b, g, family, variant, n } of tourSources) {
      twinOf.set(`${kindIndex}:${b}:${g}`, twins.length);
      if (kindIndex === 1) {
        const detail = twinGeometry(assetFor(1, family, variant), n);
        addTourMeshes(detail, b, mats);
        twins.push({ detail, lite: null, n });
        continue;
      }
      const detail = twinGeometry(assetFor(0, family, variant), n);
      detail.setAttribute('iLodWeight', dynamic(new Float32Array([1]), 1, n));
      addTourMeshes(detail, b, mats, 'detail');
      const lite = reinstanced(THREE, assetFor(1, family, variant), detail);
      lite.setAttribute('iTour', detail.attributes.iTour);
      lite.setAttribute('iLodWeight', dynamic(new Float32Array([0]), 1, n));
      lite.userData.asset = assetFor(1, family, variant).userData.asset;
      lite.userData.forestCull = { uniforms: u, prefix: true, spans: tour.spans !== false };
      tourGeos.push(lite);
      addTourMeshes(lite, b, mats, 'lite');
      tourDetailGroups.push({ key: `${b}:${g}`, detail, lite, qualityBase: assetFor(1, family, variant), pixelBase: assetFor(2, family, variant) });
      twins.push({ detail, lite, n });
    }
  };
  const sources = (trees, railOnly) => [
    ['meshDetail', trees.meshDetail || new Float32Array(), 0, materials.mesh, materials.meshDepth, railOnly],
    ['mesh', trees.mesh || new Float32Array(), 1, materials.mesh, materials.meshDepth, railOnly],
    ['billboard', trees.billboard || new Float32Array(), null, materials.board, materials.boardDepth, railOnly],
  ];
  for (const [kind, data, lod, colorMat, depthMat, railOnly] of [
    ...sources(placed, false), ...(placed.railOnly ? sources(placed.railOnly, true) : []),
  ]) {
    const n = data.length / instanceStride;
    if (tourLayer && lod == null && !railOnly) buildTwins();
    for (let b = 0; b < 3; b++) {
      if (lod == null) {
        const idx = [];
        for (let i = 0; i < n; i++) if (data[i * instanceStride + 7] === b) idx.push(i);
        if (idx.length) addBatch(kind, baseBoard, data, idx, b, colorMat, depthMat, { railOnly });
        continue;
      }
      // One instanced batch per species family and variant: the tree's id
      // picks its variant, its species the family (never per-frame).
      const groups = Array.from({ length: FOREST_FAMILIES * FOREST_VARIANTS }, () => []);
      for (let i = 0; i < n; i++) {
        const o = i * instanceStride;
        if (data[o + 7] !== b) continue;
        groups[familyFor(data[o + 5]) * FOREST_VARIANTS + variantFor(data[o + 6])].push(i);
      }
      groups.forEach((idx, g) => {
        if (!idx.length) return;
        const family = Math.floor(g / FOREST_VARIANTS), variant = g % FOREST_VARIANTS;
        if (tourLayer && !railOnly) tourSources.push({ kindIndex: lod === 0 ? 0 : 1, b, g, family, variant, n: idx.length });
        if (lod !== 0) { addBatch(kind, assetFor(lod, family, variant), data, idx, b, colorMat, depthMat, { railOnly }); return; }
        const geo = addBatch(kind, assetFor(0, family, variant), data, idx, b, colorMat, depthMat, { nearLod: 'detail', railOnly });
        const lite = addBatch(kind, assetFor(1, family, variant), data, idx, b, colorMat, depthMat, { from: geo, nearLod: 'lite', railOnly });
        // A rail-only batch and its shared twin are one batch of the rail's
        // own forest: they take one weight (updateDetailView).
        detailGroups.push({ key: `${b}:${g}`, detail: geo, lite, qualityBase: assetFor(1, family, variant), pixelBase: assetFor(2, family, variant) });
      });
    }
  }
  const assets = [...bases.values()].map(g => g.userData.asset);
  const every = [...Object.values(byBand).flat(), ...depth, ...Object.values(depthByBand).flat()];
  let tourApi = null;
  if (tourLayer) {
    // U: the mesh-ring records, band-major (TourForest.tourUniverse). Each
    // twin holds a batch's trees in its static order.
    const universe = tourUniverse(placed, (kind, band, group) => twinOf.get(`${kind}:${band}:${group}`));
    const index = tourForestIndex({ ...universe, seed: tour.seed });
    const { pos, size, vars, batchOf, bandStart } = universe, N = index.count, words = index.words;
    const capacity = new Int32Array(twins.length);
    for (let i = 0; i < N; i++) capacity[batchOf[i]]++;
    twins.forEach((t, i) => { if (capacity[i] !== t.n) throw new Error(`tour twin ${i} holds ${t.n} of ${capacity[i]} trees`); });
    const boardFlags = new Uint8Array(N);
    const boardMats = { color: tourMaterials.board, depth: tourMaterials.boardDepth };
    for (let b = 0; b < 3; b++) {
      const s0 = bandStart[b], s1 = bandStart[b + 1];
      if (s1 <= s0) continue;
      const geo = new THREE.InstancedBufferGeometry();
      geo.index = baseBoard.index;
      for (const [k, v] of Object.entries(baseBoard.attributes)) geo.setAttribute(k, v);
      geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(pos.subarray(3 * s0, 3 * s1), 3));
      geo.setAttribute('iSize', new THREE.InstancedBufferAttribute(size.subarray(2 * s0, 2 * s1), 2));
      geo.setAttribute('iVar', new THREE.InstancedBufferAttribute(vars.subarray(2 * s0, 2 * s1), 2));
      geo.setAttribute('iTour', dynamic(boardFlags.subarray(s0, s1), 1));
      geo.instanceCount = s1 - s0;
      geo.userData.asset = baseBoard.userData.asset;
      tourGeos.push(geo);
      addTourMeshes(geo, b, boardMats);
      boards.push(geo);
    }
    const tourEvery = [...Object.values(tourByBand).flat(), ...tourDepth, ...Object.values(tourDepthByBand).flat()];
    const staged = twins.map(t => ({ pos: t.detail.attributes.iPos.array, size: t.detail.attributes.iSize.array,
      vars: t.detail.attributes.iVar.array, flag: t.detail.attributes.iTour.array }));
    const k = new Int32Array(twins.length);
    let appliedA = null, appliedB = null;
    tourApi = {
      index, bytes: tourBytes, byBand: tourByBand, depth: tourDepth, depthByBand: tourDepthByBand, every: tourEvery,
      uniforms: tourU, materials: tourMaterials, twins, boards, boardFlags, detailGroups: tourDetailGroups,
      active: false, serial: 0, refills: 0,
      /** Draw a schedule state ({ a, b, f }, TourForestSchedule): refill
       *  the twins and board flags when its window sets are not the ones
       *  drawn, else set only the fade. True when it refilled. */
      apply(state) {
        if (!tourApi.active) return false;
        const A = state.a.bits, B = state.b.bits;
        if (A === appliedA && B === appliedB) {
          if (tourU.uTourFade.value !== state.f) { tourU.uTourFade.value = state.f; tourApi.serial++; }
          return false;
        }
        restoreForestCulling();
        k.fill(0);
        boardFlags.fill(0);
        for (let w = 0; w < words; w++) {
          const a = A[w], b = B[w];
          for (let m = a | b; m; m &= m - 1) {
            const bit = m & -m, i = 32 * w + 31 - Math.clz32(bit), bits = (a & bit ? 1 : 0) | (b & bit ? 2 : 0);
            boardFlags[i] = bits;
            const t = batchOf[i], j = k[t]++, out = staged[t];
            out.pos[3 * j] = pos[3 * i]; out.pos[3 * j + 1] = pos[3 * i + 1]; out.pos[3 * j + 2] = pos[3 * i + 2];
            out.size[2 * j] = size[2 * i]; out.size[2 * j + 1] = size[2 * i + 1];
            out.vars[2 * j] = vars[2 * i]; out.vars[2 * j + 1] = vars[2 * i + 1];
            out.flag[j] = bits;
          }
        }
        for (let t = 0; t < twins.length; t++) {
          const { detail, lite } = twins[t], n = k[t];
          detail.instanceCount = n;
          if (lite) lite.instanceCount = n;
          for (const name of ['iPos', 'iSize', 'iVar', 'iTour']) {
            const data = detail.attributes[name].data;
            data.clearUpdateRanges();
            if (n) { data.addUpdateRange(0, n * data.stride); data.needsUpdate = true; }
          }
        }
        for (const g of boards) g.attributes.iTour.needsUpdate = true;
        tourU.uTourFade.value = state.f;
        appliedA = A; appliedB = B;
        tourApi.serial++; tourApi.refills++;
        return true;
      },
      /** The view's camera mode: the layer draws only on the tour. */
      setMode(mode) {
        // A culled render's 0 must not come back over the counts set here.
        restoreForestCulling();
        tourApi.active = mode === 'tour';
        appliedA = appliedB = null;
        tourU.uTourFade.value = 1;
        if (!tourApi.active) for (const t of twins) { t.detail.instanceCount = 0; if (t.lite) t.lite.instanceCount = 0; }
        tourApi.serial++;
      },
      /** Show every tour object for a compile check, and hide them again. */
      setCompileVisible(on) { for (const m of tourEvery) m.visible = !!on; },
    };
  }
  const tourEvery = tourApi?.every || [];
  const setWeight = (geometry, value) => {
    const a = geometry.attributes.iLodWeight;
    if (a.getX(0) !== Math.fround(value)) { a.setX(0, value); a.needsUpdate = true; }
  };
  const setLiteAsset = (group, pixel) => {
    const base = pixel ? group.pixelBase : group.qualityBase;
    group.lite.userData.asset = base.userData.asset;
    if (group.lite.index === base.index) return;
    group.lite.setIndex(base.index);
    for (const [name, attribute] of Object.entries(base.attributes)) group.lite.setAttribute(name, attribute);
  };
  const forest = {
    byBand, depth, depthByBand, bytes, counts, batches, assets, modeGeometries, uniforms: u, nearDetail: true, shown: true, pixelatedDetail: false, detailView: null,
    tour: tourApi,
    /** Narrative visibility and the governor cap also apply while a pixel
     * footprint blends the paired assets. No placement counts change. */
    applyVisibility({ shown = forest.shown, nearDetail = forest.nearDetail } = {}) {
      // setLiteAsset changes a lite twin's attributes: no render that threw
      // may still hold a span in them (ForestCulling.js).
      restoreForestCulling();
      forest.shown = !!shown; forest.nearDetail = !!nearDetail;
      // On its tour a view with the tour layer draws the twins' detail
      // groups instead of the static mesh-ring batches.
      const tourOn = !!forest.tour?.active, groups = tourOn ? tourDetailGroups : detailGroups;
      for (const group of groups) setLiteAsset(group, forest.pixelatedDetail && forest.nearDetail);
      if (!forest.pixelatedDetail || !forest.nearDetail) for (const group of groups) {
        setWeight(group.detail, forest.nearDetail ? 1 : 0);
        setWeight(group.lite, forest.nearDetail ? 0 : -1);
      }
      const lod = m => !m.userData.nearLod || Math.abs(m.geometry.attributes.iLodWeight.getX(0)) > 0;
      for (const m of every) m.visible = forest.shown && !(tourOn && m.userData.tourStatic) && lod(m);
      for (const m of tourEvery) m.visible = tourOn && forest.shown && lod(m);
    },
    setNearDetail(detail) { forest.applyVisibility({ nearDetail: detail }); },
    /** Call before drawing each camera/target, including again after a
     * mirror. Stateless weights preserve seeking/export reconstruction. */
    updateDetailView({ camera, width, height, pixelated = false, nearDetail = forest.nearDetail } = {}) {
      // The footprints read instanceCount: none may be a culled render's 0.
      restoreForestCulling();
      forest.pixelatedDetail = !!pixelated && partitioned;
      const deformation = {
        heightMin: u.uHeightRange?.value.x ?? 0,
        heightSpan: (u.uHeightRange?.value.y ?? 1) - (u.uHeightRange?.value.x ?? 0),
        amplitudeM: ['uDeformAmp', 'uDeformKick', 'uDeformStructural', 'uDeformMelodic'].reduce((sum, key) => sum + Math.abs(u[key]?.value || 0), 0)
          + Math.abs(u.uLandDance?.value.x || 0) + 1.42 * Math.abs(u.uLandDance?.value.z || 0),
        gestureM: Math.abs(u.uDeformGesture?.value || 0),
        rise: riseFromUniforms(u),
      };
      const groups = forest.tour?.active ? tourDetailGroups : detailGroups;
      const state = { pixelated: forest.pixelatedDetail, width, height, batches: groups.length,
        detailBatches: 0, liteBatches: 0, blendedBatches: 0, maxFootprintPx: 0, detailWeightMin: 1, detailWeightMax: 0 };
      // Twins (same band, family and variant) share their largest drawn
      // footprint, as one batch of that mode's forest would. A disabled
      // detail rung always draws the lite asset, so it needs no tree scan.
      const byKey = new Map();
      if (forest.pixelatedDetail && nearDetail) for (const group of groups) {
        const own = forestBatchFootprintPx(group.detail, camera, width, height, deformation);
        byKey.set(group.key, Math.max(byKey.get(group.key) ?? 0, own));
      }
      for (const group of groups) {
        const footprint = byKey.get(group.key) ?? 0;
        const targetWeight = nearDetail ? (forest.pixelatedDetail ? forestDetailWeight(footprint) : 1) : 0;
        // Binary fractions decode to an identical full-weight threshold in
        // both float32 attributes, including close to the endpoints.
        const weight = Math.round(targetWeight * 65536) / 65536;
        setWeight(group.detail, weight); setWeight(group.lite, -(1 - weight));
        if (weight === 1) state.detailBatches++;
        else if (weight === 0) state.liteBatches++;
        else state.blendedBatches++;
        state.maxFootprintPx = Math.max(state.maxFootprintPx, footprint);
        state.detailWeightMin = Math.min(state.detailWeightMin, weight);
        state.detailWeightMax = Math.max(state.detailWeightMax, weight);
      }
      forest.applyVisibility({ nearDetail });
      forest.detailView = state;
      return state;
    },
    dispose: () => {
      restoreForestCulling();
      for (const g of geos) g.dispose(); for (const g of bases.values()) g.dispose(); baseBoard.dispose(); for (const m of Object.values(materials)) m.dispose();
      for (const g of tourGeos) g.dispose(); for (const m of Object.values(tourMaterials || {})) m.dispose();
    },
  };
  return forest;
}
