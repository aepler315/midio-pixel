import { cloudPuffs, MAX_CLOUD_PUFFS, CLOUD_SHADOW_MAX } from './CloudOcclusion.js';
import { cloudShadowCasters, CLOUD_CASTER_STRIDE, CLOUD_WIND_AXIS } from './RangeCloudField.js';
import { cinematicLightingProfile } from './CinematicLighting.js';
import { shaderFailureLog } from '../../render/GraphicsDiagnostics.js';
import { applyLensFov } from '../../render/CameraLens.js';
import { terrainShadingMode, terrainShadingForView } from './TerrainShadingExperiment.js';
import { materialFeatureMode, planMaterialFeatureCache, bakeMaterialFeatureCache } from './MaterialFeatureCache.js';
import { canopySummaryEnabled } from './ForestCanopySummary.js';
import { compiledTerrainRequest, compiledViewUnsupported, compiledCameraView } from './CompiledTerrain.js';
import { deformationGradientMode } from './DeformationGradient.js';
import { prepareCompiledView } from './CompiledTerrainScene.js';
import { resolveRangeComposition, compositionBars } from './RangeComposition.js';
import { rangeRenderPolicy, supportedSamples, msaaOverride, sceneTargetBytes, sideTargetBytes, nearerMask } from './RangeRenderPolicy.js';
// Range v2 GPU scene (plan §6, §7.2). One reusable WebGL2 context, owned
// here, renders transparent terrain partitions that RangePresentation copies
// synchronously into the main stage canvas at the existing pass boundaries.
//
// Occlusion is exact across partitions: each frame starts with one depth
// pass of every band into a reusable render target; each partition then
// draws only its own band with depth-test LEQUAL against that full-scene
// depth, so a partition shows only surfaces that are frontmost. Composited
// in pass order with other painters between them, every pixel has exactly
// one terrain owner and nothing is drawn twice.
//
// Ownership: CPU packages come from RangeAssets under the shared
// GraphicsResidency; GPU meshes, the surface texture and render targets are
// reserved here before creation and released through dispose().
import { prepareTerrainAssets, RangeAssetError } from './RangeAssets.js';
import { createSurfaceTextureAsync, terrainUniforms, createBandGeometries, createBandGeometriesAsync, riverBankTextureBytes } from './TerrainGL.js';
import { syncGustUniforms, syncWaterMusicUniforms, sceneUniforms, createSceneMaterial, createDepthMaterial, setLinearFromHex, createMaterialTextures, applyMaterial, SCENE_VERT, FEATURE_FRAG, useSlotRise } from './TerrainMaterial.js';
import { syncTerrainMusicLights } from './TerrainMusicLight.js';
import { terrainFeatureSegmentsAsync } from './TerrainFeatures.js';
import { CrestProbe, FINE_FRAG } from './CrestProbe.js';
import { inlandMaterialRules, loadMaterialPack, materialGpuBytes, RULE_DEFAULTS, validateWaterRules } from './MaterialPackage.js';
import { placeForestAsync, forestPlacementBound } from './ForestCover.js';
import { TourForestSchedule, tourForestBytes } from './TourForest.js';
import { SunShaftGL, SHAFT_KEY, shaftSize, shaftSource } from './SunShaftGL.js';
import { rangeQuality, easeRungAmount } from './RangeQuality.js';
import { clamp01, hashSeed } from '../../utils/math.js';
import { createForest, FOREST_ASSET_BUILD_BYTES, forestGroupingBytes, forestSpanBytes } from './ForestGL.js';
import { forestAssetBytes, FOREST_FAMILIES, FOREST_VARIANTS } from './ForestSpeciesAssets.js';
import { bakeHorizonAsync, createHorizonTexture, horizonBytes } from './TerrainOcclusion.js';
import { hierarchyLattice, buildTerrainHierarchyAsync, createHierarchyTexture, HIERARCHY_MAX_SAMPLES } from './TerrainHierarchy.js';
import { buildMistFlowAsync, createMistFlowTexture, MIST_FLOW_MAX_SAMPLES } from './MistFlow.js';
import { planTerrainWindow, terrainWindowCoverage, terrainWindowCovers, tourSummitTiles, terrainPixelProtection, TourWindowCache, terrainWindowStudio, terrainWindowTour } from './TerrainWindow.js';
import { TerrainWindowWorker, shareTerrainLanes, terrainLaneBytes } from './TerrainWindowWorkerClient.js';
import { buildTerrainGeometry, tileMeshShape } from './TerrainMesh.js';
import { buildRockStage } from './RockStage.js';
import { RockStageGL } from './RockStageGL.js';
import { scenePoseAt } from '../terrain/SceneTravel.js';
import { applyCameraMoves, rangeUserCamera } from './RangeCamera.js';
import { widenLens } from './CameraMotion.js';
import { applyCameraStudio, cameraStudioStatus } from './CameraStudio.js';
import { BANDS, terrainFringeBytes, terrainRailCopyBytes, terrainHeightAt, SURFACE_BUILD_BYTES_PER_PIXEL } from './TerrainMesh.js';
import { mistParams, mistDrift, easeMistSteps, atmosphereMusic } from './RangeAtmosphere.js';
import { mirrorSize, mirrorLevelFor, mirrorCameraFor, mirrorTextureMatrix, MIRROR_CLIP_M, MIRROR_LIFT } from './WaterMirror.js';
import { drawnTile, INLAND_RIVER_FLOW, terrainHeightRange } from './TerrainPackage.js';
import { tourGround, railGroundData, setTerrainDrawMode, drawnIndexCount } from './RailDraw.js';
import { scenicProjection, calibrateRangeMusic, rangeCameraCalibration, requestedLandDance, resetLandDanceRequest } from './RangeFrame.js';
import { applyGlacierUniforms, glacierErrors, glacierSample } from './GlacierField.js';
import { riverChannelErrors } from './RiverChannel.js';
import { frameSongprintLandmark } from './SongprintReveal.js';
import { songprintMistArea, weatherSummit } from './SongprintAtmosphere.js';
import { compileSongprintOrbit, songprintOrbitPose } from './SongprintOrbit.js';
import { compileInlandFlight, inlandFlightPose } from './InlandFlight.js';
import { buildRailFocus, songprintLandmarks } from './BuildFocus.js';
import { flashScreenPoint, rainSeed01, stormKindRow } from './RangeStorm.js';
import { forestWindAt } from './ForestWind.js';
import { createWetMask, fillWetRows, waterIndexSubsetPartsAsync } from './WaterSubset.js';
import { attachTerrainCulling, setChunks, setTerrainMaterial, subsetChunkTable } from './TerrainChunks.js';
import { attachForestCulling, restoreForestCulling } from './ForestCulling.js';
import { waterBoxes, vertexWaterBoxes, liftBounds, shiverBounds, mirrorScissor, waterScissor } from './MirrorScissor.js';
import { LAND_RISE_START, SLOT_RISE_SLOTS, riseFromUniforms, risenHeight, stageRisenHeight } from './LandRise.js';
import { INLAND_SURFACE_STRIDE, stageSlotOwners } from './StageAssembly.js';
import MASSIF_CATALOG from '../terrain/massifCatalogData.js';
import { landRiseBase, landRiseCamera, landRiseFov } from './LandRiseCamera.js';
import { terrainProjectionPhase, applyPartitionPixelOffset } from './TerrainProjectionPhase.js';
import { dualSummitsPose } from './DualSummitsPerformance.js';
import { RiseGround, riseGroundBytes } from './RiseGround.js';
import { buildOpeningCoverageAsync, createOpeningCoverage, openingCoverageBytes } from './OpeningCoverage.js';
import { openingOcean01 } from './BuildOcean.js';
import { settingValue } from '../../config/appSettings.js';
// Storm light, linear: the deck's underside, the rain-dimmed horizon, the
// rain air, per episode kind (RangeStorm STORM_KINDS zenith/horizon/air).
// The air meets the slate the sky paints at the horizon (drawStormSky).

// Fair-weather shadow casters (RangeCloudField), filled in place per frame.
const CLOUD_SHADOW_CASTERS = 16;
const CASTERS = new Float32Array(CLOUD_SHADOW_CASTERS * CLOUD_CASTER_STRIDE);
const CASTER_LIGHT = [0, 1, 0], CASTER_EYE = [0, 0, 0];
const BACKDROP_KEY = 'range:water-backdrop';
/** The shed-mirror backdrop's blur, scaled with the backdrop's width. */
export const backdropBlur = (width) => `blur(${Math.max(1, width / 240).toFixed(1)}px)`;
const CREST_FINE_KEY = 'range:crest-fine';
/** Physical display sampling, including the scenic target's camera margin.
 * Refuse an unsupported size rather than advertise a lower-resolution edge. */
export function crestFineSize(target, scale = 1, limit = 16384) {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const width = Math.ceil(target.width * s), height = Math.ceil(target.height * s);
  return width > 0 && height > 0 && width <= limit && height <= limit ? { width, height } : null;
}
/** Narrative ink below which the lake mirror leaves out its crown cut and
 *  ink renders: under FEATURE_FRAG's discard at .005 by far more than any
 *  float32 or literal rounding. */
export const MIRROR_INK_SKIP = .004;
/** Presented frames a drawing buffer may stay larger than every render
 *  needs before it shrinks (RangeScene._trimCanvas). */
export const CANVAS_TRIM_FRAMES = 90;
// Full/lite pairs share instances and retain two scalar attributes per batch.
const FOREST_DETAIL_BYTES = BANDS.length * FOREST_FAMILIES * FOREST_VARIANTS * 8;
const staticSurfaceStride = data => data.manifest?.source?.provenance?.composition?.inland ? INLAND_SURFACE_STRIDE : 1;
const surfacePixels = (grid, stride) => ((grid.width - 1) / stride + 1) * ((grid.height - 1) / stride + 1);

/** What a static view's GPU reservation charges for `trees` placed trees:
 *  mesh, seam fringes and the rail's border copies, and tree instances,
 *  each twice (the CPU arrays stay on their attributes); the surface texture
 *  and its receiver mask; contour ink; and a sun horizon and
 *  land hierarchy per camera mode. The bake's mesh estimate (`est`) does
 *  not know the seam-fill index buffers or, in a tour package, the rail's
 *  own copy of each rail tile that borders coarser tour ground (TerrainMesh
 *  planBands); both are counted exactly from the tile plan, no geometry
 *  built, so a view that cannot fit is denied before its mesh is built. */
export function staticViewBytes(data, est, trees, { budget = 'desktop', landDance = true } = {}) {
  const modes = tourGround(data) ? 2 : 1, grid = data.grid;
  const forestBytes = trees * 7 * 4 + forestAssetBytes() + FOREST_DETAIL_BYTES;
  const fringeBytes = terrainFringeBytes(data, { budget }) + terrainRailCopyBytes(data, { budget });
  const horizonCost = grid ? modes * horizonBytes(grid, { maxSize: budget === 'mobile' ? 192 : 256 }) : 0;
  const samples = HIERARCHY_MAX_SAMPLES[budget === 'mobile' ? 'mobile' : 'desktop'];
  const hierarchyCost = grid && landDance ? modes * samples * samples * 4 : 0;
  const mistFlowCost = grid ? modes * MIST_FLOW_MAX_SAMPLES ** 2 * 8 : 0;
  const gridPx = grid ? surfacePixels(grid, staticSurfaceStride(data)) : 0;
  return 2 * ((est?.meshBytes || 0) + fringeBytes + forestBytes) + (est?.surfaceTextureBytes || 0) + gridPx + riverBankTextureBytes(data.riverBankAtlas)
    + modes * 2 * 3 * 768 * 6 * 4 + horizonCost + hierarchyCost + mistFlowCost
    + (grid ? riseGroundBytes() + openingCoverageBytes(data) : 0) + forestSpanBytes(trees);
}

/** The grouping and asset-build allowance a static forest build keeps
 *  idle until createForest, for `count` trees. */
function forestIdleBytes(count) {
  return forestGroupingBytes(count) + FOREST_ASSET_BUILD_BYTES;
}

/** What a static forest build keeps once placement has returned its
 *  records (RangeScene._retireForestPlacement), for `count` trees. */
function forestRetainedBytes(count) {
  return count * 32 + forestIdleBytes(count);
}

/** A static forest build's admitted peak, from its placement bound. */
function forestBuildBytes(bound) {
  return Math.max(bound.placementBytes, forestRetainedBytes(bound.count));
}

/** The bake's mesh estimate (manifest estimatedBytes) for the tiles a
 *  decoded package keeps: a rail drawn alone counts its own tiles only. */
export function terrainMeshEstimate(data, budget) {
  let vertices = 0, triangles = 0;
  for (const t of data.tiles.values()) {
    if (!t.visible) continue;
    const { cols, rows } = tileMeshShape(t, data.cells, t.lod?.[budget] ?? t.stride);
    vertices += cols * rows;
    triangles += 2 * (cols - 1) * (rows - 1);
  }
  return { vertices, triangles, meshBytes: vertices * 12 + triangles * 3 * 4 };
}
/** ?rangeDebug=<mode> terrain diagnostics (uDebugMask in TerrainMaterial). */
export const TERRAIN_DEBUG_MODES = Object.freeze({ masks: 1, slope: 2, albedo: 3, fill: 4, key: 5, roughness: 6, specular: 7, sun: 8 });

const COPY_VERT = /* glsl */`
  out vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;
// With multisampling a silhouette pixel is shared between partitions. The
// pre-pass records which band owns each sample (uOwn: far, mid, near
// coverage); a partition is rescaled by the coverage nearer partitions will
// leave it, so disjoint coverage composites to its exact sum and no sky
// shows through a fully covered pixel (RangeRenderPolicy.correctCoverage).
const COPY_FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D uColor;
  uniform sampler2D uOwn;
  uniform sampler2D uDepth;
  uniform bool uResolvePixels;
  uniform vec3 uNearer;
  uniform float uUseOwn;
  in vec2 vUv;
  out vec4 outColor;
  // A transparent texel with scene depth belongs to another partition.
  // Filtering those alphas independently would reveal sky between two
  // opaque ridges. At that boundary every band uses the same nearest owner.
  bool occupiedElsewhere(ivec2 pos, vec4 color) {
    return color.a < 1. && texelFetch(uDepth, pos, 0).r < 1.;
  }
  vec4 resolveSurface(vec4 nearest) {
    ivec2 size = textureSize(uColor, 0);
    vec2 p = vUv * vec2(size) - .5;
    ivec2 lo = ivec2(floor(p)), hi = clamp(lo + ivec2(1), ivec2(0), size - 1);
    lo = clamp(lo, ivec2(0), size - 1);
    ivec2 lr = ivec2(hi.x, lo.y), ul = ivec2(lo.x, hi.y);
    vec4 a = texelFetch(uColor, lo, 0), b = texelFetch(uColor, lr, 0);
    vec4 c = texelFetch(uColor, ul, 0), d = texelFetch(uColor, hi, 0);
    if (max(max(a.a,b.a),max(c.a,d.a)) == 0.) return vec4(0.);
    if (occupiedElsewhere(lo, a) || occupiedElsewhere(lr, b) || occupiedElsewhere(ul, c) || occupiedElsewhere(hi, d)) return nearest;
    vec2 f = fract(p);
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  void main() {
    vec4 c = texture(uColor, vUv);
    if (uResolvePixels) c = resolveSurface(c);
    if (uUseOwn > 0.5 && c.a > 0.0) {
      float nearer = dot(texture(uOwn, vUv).rgb, uNearer);
      if (nearer > 0.0) c *= min(1.0 / max(1.0 - nearer, 1.0 / 255.0), 1.0 / c.a);
    }
    outColor = c;
  }
`;
// The depth pre-pass, also writing its band's one-hot ownership colour.
const OWNERSHIP_FRAG = /* glsl */`
  precision highp float;
  uniform float uClipBelow;
  in vec3 vRenderedWorld;
  out vec4 outColor;
  void main() { if (vRenderedWorld.y < uClipBelow) discard; outColor = OWNER_COLOUR; }
`;
const OWNER_COLOURS = { far: 'vec4(1.0, 0.0, 0.0, 1.0)', mid: 'vec4(0.0, 1.0, 0.0, 1.0)', near: 'vec4(0.0, 0.0, 1.0, 1.0)' };

const hexToLinear = (THREE, hex, target) => setLinearFromHex(target, hex);

function yieldToMain() {
  return new Promise((res) => setTimeout(res, 0));
}

/** Median height of the rail's hydro-flattened water samples (the valley
 *  floor the mist settles on); null when the rail sees no water. Ground only
 *  a shot tour sees never moves the rail's water (TerrainPackage railTile);
 *  a shot tour's own water (`{ tour: true }`) counts every shipped tile. */
export function waterLevel(data, { tour = false } = {}) {
  const hs = [];
  for (const t of data.tiles.values()) {
    if (!drawnTile(t, { tour }) || !t.flowBytes) continue;
    for (let i = 0; i < t.flowBytes.length; i += 7) if (t.flowBytes[i] === 255 && Number.isFinite(t.heightsM[i])) hs.push(t.heightsM[i]);
  }
  if (!hs.length) return null;
  hs.sort((a, b) => a - b);
  return hs[hs.length >> 1];
}

/** A composed stage's per-slot rise (LandRise.js, SLOT_RISE): the owner
 *  texture of its tiles, wired into the view's shared uniforms. Null for
 *  every other view, or when the stage's grid is not the plan's template. */
function createSlotRise(THREE, view, data, uniforms, catalog = MASSIF_CATALOG) {
  const plan = view.songRange?.plan;
  if (!plan) return null;
  const grid = stageSlotOwners(plan, catalog), g = data.manifest.grid;
  if (g.originM[0] !== grid.originM[0] || g.originM[1] !== grid.originM[1] || data.manifest.tileCells * g.cellSizeM !== grid.tileM
    || (g.width - 1) / data.manifest.tileCells !== grid.tilesX || (g.height - 1) / data.manifest.tileCells !== grid.tilesZ) {
    console.warn(`[range v2] ${view.id}: stage grid does not match its template; the stage rises as one`);
    return null;
  }
  const texture = new THREE.DataTexture(grid.owners, grid.tilesX, grid.tilesZ, THREE.RedFormat, THREE.UnsignedByteType);
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.flipY = false;
  texture.needsUpdate = true;
  uniforms.uSlotOwner.value = texture;
  uniforms.uSlotFrame.value.set(grid.originM[0], grid.originM[1], grid.tileM, 1);
  return { texture, grid, slotIds: grid.slotIds, bytes: grid.owners.byteLength };
}

/** Every program drawing a stage takes the slot path (useSlotRise). */
function withSlotRise(material, slotRise) {
  return slotRise ? useSlotRise(material) : material;
}
function allWithSlotRise(materials, slotRise) {
  if (slotRise && materials) for (const m of Object.values(materials)) useSlotRise(m);
  return materials;
}

/** The slots' sinks for this frame: index 0 the floor (the song-global
 *  sink), then each slot's 1 - rise01; unused entries repeat the floor. */
export function slotSinks(slotIds, frame, out = new Float32Array(SLOT_RISE_SLOTS)) {
  const unit = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1);
  const floor = 1 - unit(frame.rise01);
  out.fill(floor);
  for (let i = 1; i < slotIds.length && i < out.length; i++) out[i] = 1 - unit(frame.slotRise01?.[slotIds[i]] ?? frame.rise01);
  return out;
}

export class RangeScene {
  /** `THREE` is the local bundle; `residency` the shared ledger. */
  constructor({ THREE, residency, budget = 'desktop', canvas = null, contextAttributes = {}, diag = null }) {
    this.THREE = THREE;
    this.diag = diag;
    // Developer-only representation probe; normal shaders compile it out.
    // Settings with the renderer lifecycle are read once per scene; a
    // change applies by recreating the presentation (docs/settings.md).
    this.forestDebug = settingValue('forestDebug');
    this.terrainShading = terrainShadingMode();
    this.deformationGradient = deformationGradientMode();
    this.materialFeatures = materialFeatureMode();
    this.canopySummary = canopySummaryEnabled();
    resetLandDanceRequest();
    // Developer-only compiled terrain experiment (?compiledTerrain=, see
    // docs/compiled-terrain-experiment.md): what was asked, and per view
    // what was actually drawn and why.
    this.compiledTerrain = { request: compiledTerrainRequest(), views: {} };
    this._cameraViews = new WeakMap();
    // Developer-only terrain views (?rangeDebug=roughness etc.).
    this.debugMask = Object.hasOwn(TERRAIN_DEBUG_MODES, settingValue('rangeDebug')) ? TERRAIN_DEBUG_MODES[settingValue('rangeDebug')] : 0;
    this.residency = residency;
    this.budget = budget;
    this.canvas = canvas || document.createElement('canvas');
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas, alpha: true, premultipliedAlpha: true, antialias: false,
      preserveDrawingBuffer: false, powerPreference: 'high-performance', ...contextAttributes,
    });
    if (!this.renderer.capabilities.isWebGL2) throw new RangeAssetError('decode', 'WebGL2 unavailable');
    this.renderer.autoClear = false;
    // Edge policy inputs: what this context can multisample, and the
    // developer override. The presentation supplies quality and look.
    this.edge = { capability: supportedSamples(this.renderer.getContext()), override: msaaOverride(), samples: 0, reason: 'not-sized' };
    this.ownership = { A: null, B: null };
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // shaders encode sRGB themselves
    this.camera = new THREE.PerspectiveCamera(35, 16 / 9, 20, 150000);
    this.prepared = new Map(); // viewId -> PreparedView
    this.materials = new Map(); // manifest URL -> { pack, textures, key, users:Set }
    this.pending = new Map(); // viewId -> { generation, job }
    this.materialLoads = new Map(); // manifest URL -> in-flight acquisition
    this.target = null;
    this.sideTargets = { B: null };
    // Lake mirror image per side (optional, like the shafts), drawn once a frame.
    this.mirrors = { A: null, B: null };
    this.mirrorCamera = new THREE.PerspectiveCamera();
    // Moved camera poses per frame and view (see _setCamera).
    this._movedPoses = new WeakMap();
    // Two-camera views draw their shot tours' mesh trees by windows of the
    // timeline (TourForest.js) when there is room; false gives every view
    // the static tour forest. Read at prepare.
    this.tourForest = true;
    this.depthCache = { A: { frame: -1, view: null }, B: { frame: -1, view: null } };
    this.reuseOpaqueDepth = true;
    this.opaqueDepth = { A: null, B: null };
    this.size = { width: 0, height: 0 };
    this.contextLost = false;
    this.stats = { depthPasses: 0, partitions: 0, lastPartitionMs: 0 };
    // Terrain chunk culling (TerrainChunks.js), summed over every render
    // since construction: band indices drawn, indices the meshes hold, and
    // draw groups. snapshot() reports it; diff two snapshots for a frame.
    this.terrainCull = { kept: 0, total: 0, draws: 0 };
    // Mesh trees tested and kept, and batches skipped, since construction.
    this.forestCull = { kept: 0, total: 0, batches: 0 };
    // Crest line probe (CrestProbe.js): 'refined' | 'grid' | null, set by
    // the presentation each frame; the probe itself is made on first use.
    this.crestProbeMode = null;
    this.crestProbe = null;
    this.crestFineSuspended = false;
    this._copy = this._createCopy();
    // Each loss and each restore starts a new context epoch: a preparation
    // that straddles either built GPU objects (and dropped the surface
    // texture's CPU pixels) in a context that is gone, so it must not publish.
    this.contextEpoch = 0;
    this.canvas.addEventListener?.('webglcontextlost', (e) => { e.preventDefault(); this.contextLost = true; this.contextEpoch++; this._invalidateContext(); });
    this.canvas.addEventListener?.('webglcontextrestored', () => { this.contextLost = false; this.contextEpoch++; });
  }

  /** Optional feature caches use free room only. Planning performs no GPU
   * work, and protects every current owner while checking the build peak. */
  _admitMaterialFeatures(grid, baseBytes, scratchBytes) {
    const status = { selected: 'reference', reason: 'off', bytes: 0, width: 0, height: 0 };
    const admission = { plan: null, extraBytes: 0, status };
    if (this.materialFeatures !== 'warp') return admission;
    const plan = planMaterialFeatureCache(grid);
    status.width = plan.width; status.height = plan.height;
    if (!plan.eligible) { status.reason = plan.reason; return admission; }
    const extraBytes = plan.bytes + plan.buildBytes;
    if (this.residency && !this.residency.canFit(baseBytes + scratchBytes + extraBytes, [...this.residency.entries.keys()])) {
      status.reason = 'budget'; return admission;
    }
    status.reason = 'pending-bake';
    admission.plan = plan; admission.extraBytes = extraBytes;
    return admission;
  }

  /** The enclosing view reservation owns both the output and its tiny
   * build allowance before any target is created. Exact reservation
   * identity prevents a stale build from shrinking a replacement view. */
  _buildMaterialFeatures(admission, reservation, uniforms, checkCurrent) {
    if (!admission.plan) return null;
    const { plan, status } = admission;
    let cache = null;
    const retire = bytes => {
      const entry = reservation && this.residency?.entries.get(reservation.key);
      if (entry && entry.id === reservation.id) this.residency.shrinkReservation(reservation, entry.bytes - bytes);
      admission.extraBytes -= bytes;
    };
    const check = () => {
      checkCurrent();
      if (this.contextLost || this.renderer.getContext().isContextLost()) throw new RangeAssetError('context-lost', 'GPU context lost while baking material features');
      if (this.residency && !reservation) throw new RangeAssetError('budget', 'Material feature build was not admitted');
      if (reservation && this.residency?.entries.get(reservation.key)?.id !== reservation.id) throw new RangeAssetError('stale', 'Material feature reservation retired');
      if (reservation && this.residency.entries.get(reservation.key).bytes < admission.extraBytes) throw new RangeAssetError('budget', 'Material feature build exceeds its admission');
    };
    try {
      check();
      cache = bakeMaterialFeatureCache(this.THREE, this.renderer, plan);
      check();
      uniforms.tSoil.value = cache.texture;
      // These terrain scalars are unused on the reference path. Transfer
      // the planned cell directly: recomputing it from a float32 grid
      // origin can select the adjacent cell at a fractional boundary.
      uniforms.sSoil.value = plan.originCell[0];
      uniforms.sCanopy.value = plan.originCell[1];
      retire(plan.buildBytes);
      Object.assign(status, { selected: 'warp', reason: null, bytes: plan.bytes });
      return cache;
    } catch (err) {
      cache?.dispose();
      retire(admission.extraBytes);
      Object.assign(status, { selected: 'reference', reason: `bake: ${err.message || err}`, bytes: 0 });
      // A failed optional bake falls back; cancellation/context loss still
      // retires the entire unpublished preparation through its normal path.
      checkCurrent();
      if (this.contextLost || this.renderer.getContext().isContextLost()) throw new RangeAssetError('context-lost', 'GPU context lost while baking material features');
      if (['stale', 'aborted', 'context-lost'].includes(err.reason) || err.name === 'AbortError') throw err;
      return null;
    }
  }

  _createCopy() {
    const THREE = this.THREE;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: COPY_VERT, fragmentShader: COPY_FRAG,
      uniforms: { uColor: { value: null }, uOwn: { value: null }, uDepth: { value: null }, uResolvePixels: { value: false },
        uNearer: { value: new THREE.Vector3() }, uUseOwn: { value: 0 } },
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(mesh);
    return { scene, mesh, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  }

  /** Physical backing size of the partition images. `pixelRatio` is
   *  evidence/LOD context only; widthPx/heightPx are already physical. */
  resize({ widthPx, heightPx, pixelRatio = 1, quality = 0, pixelated = false, pixelHeightPx = null,
    cinematicPixel = false, freePixelMotion = false, pixelMotionScale = 1 }) {
    const w = Math.max(2, Math.round(widthPx)), h = Math.max(2, Math.round(heightPx));
    // Called once per presented frame: the drawing buffer's slack check.
    this._trimCanvas();
    this.pixelRatio = pixelRatio;
    this.pixelated = !!pixelated;
    this.cinematicPixel = !!cinematicPixel;
    this.freePixelMotion = this.pixelated && !!freePixelMotion;
    this.pixelMotionScale = Number.isFinite(pixelMotionScale) ? Math.max(1, pixelMotionScale) : 1;
    this.pixelHeightPx = pixelated && pixelHeightPx > 0 ? pixelHeightPx : null;
    this.pixelScale = 'original';
    for (const p of this.prepared?.values() || []) {
      if (p.material && !p.compiled && !!p.material.defines?.FREE_TERRAIN_PIXELS !== this.freePixelMotion) {
        if (this.freePixelMotion) p.material.defines.FREE_TERRAIN_PIXELS = 1;
        else delete p.material.defines.FREE_TERRAIN_PIXELS;
        p.material.needsUpdate = true;
      }
      for (const material of [p.material, p.riverMaterial]) {
        if (!material || !!material.defines?.PIXEL_MATERIAL_SKIP === this.pixelated) continue;
        if (this.pixelated) material.defines.PIXEL_MATERIAL_SKIP = 1;
        else delete material.defines.PIXEL_MATERIAL_SKIP;
        material.needsUpdate = true;
      }
    }
    const policy = rangeRenderPolicy({ widthPx: w, heightPx: h, quality, pixelated, budget: this.budget,
      capability: this.edge?.capability ?? 0, override: this.edge?.override ?? null });
    if (!this.singleStage || this.reuseOpaqueDepth === false || !pixelated || policy.samples > 0) this._releaseOpaqueDepth();
    // Everything a budget fallback depends on. The fallback is retried only
    // when one of these changes -- never per frame, and never on routine
    // ledger churn -- so a refused multisample target does not tear down
    // side B, the mirror and the shafts on every resize call.
    const request = [w, h, quality | 0, !!pixelated, this.freePixelMotion, this.pixelMotionScale,
      this.edge?.capability ?? 0, this.edge?.override ?? null,
      this.contextEpoch ?? 0, this.budget, this.residency?.budgetBytes ?? null].join('|');
    const live = this.target && (!this.residency || this.residency.has('range:render-target'));
    const sameSize = live && w === this.size.width && h === this.size.height;
    if (sameSize && this._edgeRequest?.key === request) return;
    this._edgeRequest = { key: request, args: { widthPx: w, heightPx: h, pixelRatio, quality, pixelated,
      pixelHeightPx, cinematicPixel, freePixelMotion, pixelMotionScale } };
    this.edge.requestedSamples = policy.samples;
    if (sameSize && policy.samples === this.edge.samples) {
      this.edge.reason = policy.reason;
      return;
    }
    // A same-size reallocation (a rung's MSAA change) keeps the shaft fade;
    // only a real size change ends it.
    this.releaseShafts({ keepPresence: sameSize });
    this._releaseOpaqueDepth();
    const key = 'range:render-target';
    if (this.residency) this.residency.release(key);
    else { this.target?.dispose(); this.ownership?.A?.dispose(); }
    this.target = null;
    if (this.ownership) this.ownership.A = null;
    // Colour RGBA8 + 24/8 depth-stencil ~ 8 bytes per pixel, plus the
    // drawing buffer (4), plus any multisample renderbuffers and the band
    // ownership image -- reserved before creation. A refused multisample
    // budget retries single-sampled before refusing the view.
    let samples = policy.samples, reason = policy.reason;
    let res = this.residency?.reserve({ key, bytes: sceneTargetBytes(w, h, samples), owner: 'range-targets' });
    if (this.residency && !res && samples > 0) {
      samples = 0; reason = 'budget';
      res = this.residency.reserve({ key, bytes: sceneTargetBytes(w, h, 0), owner: 'range-targets' });
    }
    if (this.residency && !res) throw new RangeAssetError('budget', `no room for a ${w}x${h} range target`);
    this.renderer.setPixelRatio(1);
    this._setCanvasSize(w, h);
    this.target = this._scenicTarget(w, h, samples);
    this.ownership ??= { A: null, B: null };
    this.ownership.A = samples > 0 ? this._ownershipTarget(w, h) : null;
    this.edge = { ...this.edge, samples, reason };
    this.size = { width: w, height: h };
    const target = this.target, own = this.ownership.A;
    const dispose = (t) => {
      t.dispose(); own?.dispose();
      if (this.ownership.A === own) this.ownership.A = null;
      if (this.target === t) { this.target = null; this._forgetDepth('A'); }
    };
    if (res) this.residency.commit(res, target, dispose);
    this._forgetDepth('A');
    this.releaseMirror('A');
    // The incoming side's target follows the new size on its next use.
    this.releaseSide('B');
  }

  /** A scenic colour+depth target, multisampled when `samples` > 0. Its
   *  resolved texture is read 1:1 by the copy, so it stays nearest-filtered. */
  _scenicTarget(w, h, samples = 0) {
    const THREE = this.THREE;
    const target = new THREE.WebGLRenderTarget(w, h, {
      depthBuffer: true, stencilBuffer: false, type: THREE.UnsignedByteType,
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, samples,
    });
    // Pixel targets are single-sampled. Replace their unsampleable depth
    // buffer at creation (same base charge); the scenic target owns its
    // depth texture independently of optional shaft allocation/lifetime.
    if (samples === 0 && THREE.DepthTexture) {
      try {
        target.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
        target.depthTexture.minFilter = target.depthTexture.magFilter = THREE.NearestFilter;
      } catch { /* Depth unavailable: the copy retains the original grid. */ }
    }
    return target;
  }

  /** Preserve opaque depth before the soft crowns' later hard cut changes it. */
  _opaqueDepthTarget(side, source) {
    const key = `range:opaque-depth-${side}`;
    const current = this.opaqueDepth?.[side];
    if (current && current.target.width === source.width && current.target.height === source.height
      && this.residency.get(key) === current.target) return current;
    this._releaseOpaqueDepth(side);
    const reservation = this.residency.reserve({ key, bytes: source.width * source.height * 8, owner: 'range-opaque-depth',
      protect: [...this.residency.entries.keys()] });
    if (!reservation) return null;
    let target;
    try {
      target = this._scenicTarget(source.width, source.height);
      if (!target.depthTexture) throw new Error('Opaque depth snapshot requires a depth texture');
      this.renderer.initRenderTarget(target);
      const state = { target };
      if (!this.residency.commit(reservation, target, t => {
        t.dispose();
        if (this.opaqueDepth?.[side] === state) this.opaqueDepth[side] = null;
      })) return null;
      this.opaqueDepth ??= { A: null, B: null };
      this.opaqueDepth[side] = state;
      return state;
    } catch {
      this.residency.releaseReservation(reservation);
      target?.dispose();
      return null;
    }
  }

  _releaseOpaqueDepth(side = null, prepared = null) {
    for (const id of side ? [side] : ['A', 'B']) {
      const state = this.opaqueDepth?.[id];
      if (!state || (prepared && state.prepared !== prepared)) continue;
      this.residency?.release(`range:opaque-depth-${id}`);
      this.opaqueDepth[id] = null;
    }
  }

  _copyOpaqueDepth(source, destination, renderTarget) {
    try {
      // Three's depth-texture copy is a nearest GPU depth blit, preserving bits.
      this.renderer.copyTextureToTexture(source.depthTexture, destination.depthTexture);
      return true;
    } catch {
      return false;
    } finally {
      // copyTextureToTexture unbinds both framebuffer bindings internally.
      this.renderer.setRenderTarget(renderTarget);
    }
  }

  /** Resolved band ownership of a multisampled side (see COPY_FRAG). */
  _ownershipTarget(w, h) {
    const THREE = this.THREE;
    return new THREE.WebGLRenderTarget(w, h, {
      depthBuffer: false, stencilBuffer: false, type: THREE.UnsignedByteType,
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    });
  }

  /** What the scene's edge policy is doing, for diagnostics and evidence. */
  renderDiagnostics() {
    return { size: { ...this.size }, samples: this.edge?.samples ?? 0, requestedSamples: this.edge?.requestedSamples ?? 0,
      edgeReason: this.edge?.reason ?? null,
      capability: this.edge?.capability ?? 0, override: this.edge?.override ?? null,
      ownership: { A: !!this.ownership?.A, B: !!this.ownership?.B }, sideB: !!this.sideTargets?.B,
      drawingBuffer: this.canvasSize ? { ...this.canvasSize } : null };
  }

  /** A second scenic target for the incoming side of a view-to-view
   *  travel, reserved before it exists. False when the budget refuses it
   *  (the outgoing view then keeps drawing alone). */
  ensureSide(side = 'B') {
    if (side !== 'B') return !!this.target;
    if (this.sideTargets.B) return true;
    if (!this.target) return false;
    // The bundle is rebuilt against both sides; the fade carries on.
    this.releaseShafts({ keepPresence: true });
    const { width: w, height: h } = this.size;
    const key = 'range:render-target-B';
    // The incoming side matches the main target's samples, so both sides
    // of a travel seam have the same edges.
    const samples = this.edge?.samples ?? 0;
    const res = this.residency?.reserve({ key, bytes: sideTargetBytes(w, h, samples), owner: 'range-targets' });
    if (this.residency && !res) return false;
    const t = this._scenicTarget(w, h, samples);
    const own = samples > 0 ? this._ownershipTarget(w, h) : null;
    this.sideTargets.B = t;
    this.ownership ??= { A: null, B: null };
    this.ownership.B = own;
    if (res) this.residency.commit(res, t, (x) => {
      x.dispose(); own?.dispose();
      if (this.sideTargets.B === x) { this.sideTargets.B = null; this._forgetDepth('B'); }
      if (this.ownership.B === own) this.ownership.B = null;
    });
    this._forgetDepth('B');
    return true;
  }

  /** Free the incoming side's target once no transition needs it. */
  releaseSide(side = 'B') {
    if (side !== 'B') return;
    this._releaseOpaqueDepth(side);
    this.releaseMirror('B');
    if (!this.sideTargets?.B) return;
    this.releaseShafts({ keepPresence: true });
    const t = this.sideTargets.B;
    if (this.residency) this.residency.release('range:render-target-B');
    else { t.dispose(); this.ownership?.B?.dispose(); }
    this.sideTargets.B = null;
    if (this.ownership) this.ownership.B = null;
    this._forgetDepth('B');
  }

  /** Optional attachments are admitted only after all active base targets,
   * views and travel scratch. No partial A/B bundle can be published. */
  prepareShafts(frame, viewIds) {
    // No sun, no context or no target: nothing to fade, release at once
    // (a returning sun then fades in from zero).
    if (this.contextLost || !shaftSource(frame) || !this.target) {
      this.releaseShafts(); this.shaftEaseAtMs = frame.timeMs; return false;
    }
    // A rung shed or recovery fades the shafts over heard time (A and B
    // views share one presence, advanced once per heard frame); the bundle
    // is released only once the fade reaches 0.
    const dtSec = (frame.timeMs - (this.shaftEaseAtMs ?? -Infinity)) / 1000;
    this.shaftPresence = easeRungAmount(this.shaftPresence, rangeQuality(frame.qualityLevel).sunShafts ? 1 : 0, dtSec);
    this.shaftEaseAtMs = frame.timeMs;
    if (!(this.shaftPresence > 0)) { this.releaseShafts(); return false; }
    const ids = [].concat(viewIds);
    const targets = ids.length > 1 && this.sideTargets.B ? { A: this.target, B: this.sideTargets.B } : { A: this.target };
    const identity = `${ids.join('|')}:${this.size.width}:${this.size.height}:${this.contextEpoch}`;
    if (this.shafts && this.shaftIdentity === identity) return true;
    this.releaseShafts({ keepPresence: true });
    const { width, height } = shaftSize(this.size.width, this.size.height);
    const bytes = width * height * 4 * Object.keys(targets).length + 36;
    // Protect every currently resident essential range entry, including an
    // upcoming view. Optional light cannot evict a view to make itself fit.
    const protect = [...(this.residency?.entries.keys() || [])];
    const res = this.residency?.reserve({ key: SHAFT_KEY, bytes, owner: 'range-shafts', protect });
    if (this.residency && !res) return false;
    const shafts = new SunShaftGL(this.THREE, targets);
    const dispose = (effect) => {
      effect.dispose();
      if (this.shafts === effect) { this.shafts = null; this.shaftIdentity = null; this.shaftPresence = 0; }
      this._forgetDepth();
    };
    if (res && !this.residency.commit(res, shafts, dispose)) return false;
    this.shafts = shafts; this.shaftIdentity = identity; this.shaftViews = ids;
    this._forgetDepth();
    return true;
  }

  /** The side's mirror image target, reserved as optional light: it may
   *  not evict anything resident to fit, and anything may evict it. */
  _ensureMirror(side) {
    const scale = Math.max(1, this.waterOutputScale || 1);
    const { width, height } = mirrorSize(this.size.width * scale, this.size.height * scale);
    const identity = `${width}x${height}:${this.contextEpoch}`;
    const have = this.mirrors[side];
    if (have && have.identity === identity) return have;
    this.releaseMirror(side);
    const key = `range:water-mirror-${side}`;
    const protect = [...(this.residency?.entries.keys() || [])];
    // RGBA8 colour + 24/8 depth.
    const res = this.residency?.reserve({ key, bytes: width * height * 8, owner: 'range-mirror', protect });
    if (this.residency && !res) return null;
    const THREE = this.THREE;
    const target = new THREE.WebGLRenderTarget(width, height, {
      depthBuffer: true, stencilBuffer: false, type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    });
    const entry = { key, identity, target, frame: -1, view: null, matrix: new THREE.Matrix4() };
    const dispose = (e) => { e.target.dispose(); if (this.mirrors[side] === e) this.mirrors[side] = null; };
    if (res && !this.residency.commit(res, entry, dispose)) return null;
    this.mirrors[side] = entry;
    return entry;
  }

  releaseMirror(side) {
    const m = this.mirrors?.[side];
    if (!m) return;
    if (this.residency) this.residency.release(m.key);
    else m.target.dispose();
    this.mirrors[side] = null;
  }

  /**
   * What the stage holds before the middle distance is drawn (the 2D sky,
   * aurora and distant ranges, and the far partition) is the backdrop the
   * lake reflects: copy the stage area of `ctx` into a small texture the
   * water in the middle and near partitions samples along its (lowered)
   * reflected ray. Only while a prepared view mirrors; otherwise the copy
   * is released.
   */
  captureBackdrop(ctx, stage, frame, drawSky = null, drawnViewIds = null) {
    // Any lake or river reflects the sky backdrop, mirror or not, until
    // the rung after the mirror's (waterBackdrop).
    const watery = (p) => Number.isFinite(p.mirrorLevelM) || (p.riverStats?.triangles || 0) > 0;
    const wanted = !this.contextLost && rangeQuality(frame?.qualityLevel).waterBackdrop
      && [...this.prepared.values()].some(watery);
    if (!wanted || !ctx?.canvas || !(stage?.width > 0)) { this.releaseBackdrop(); return false; }
    // Keep the allocation for a prefetched water view, but skip the per-frame
    // clear, canvas copy and texture upload while no drawn view has water: a
    // dry drawn view never samples it. "Has water" is the union of the mirror
    // or river test above and hasWater's painted water level, so painted
    // water without a single mirror level (tarns, a descending river with no
    // mapped geometry) still reflects the copied sky.
    if (Array.isArray(drawnViewIds) && !drawnViewIds.some((id) => { const p = this.prepared.get(id); return p && (watery(p) || this.hasWater(id)); })) return false;
    const scale = Math.max(1, this.waterOutputScale || 1);
    const { width, height } = mirrorSize(this.size.width * scale, this.size.height * scale);
    let b = this.backdrop;
    if (!b || b.width !== width || b.height !== height || b.epoch !== this.contextEpoch) {
      this.releaseBackdrop();
      // The copy canvas and its texture.
      const res = this.residency?.reserve({ key: BACKDROP_KEY, bytes: width * height * 8, owner: 'range-mirror',
        protect: [...(this.residency?.entries.keys() || [])] });
      if (this.residency && !res) return false;
      const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height)
        : Object.assign(document.createElement('canvas'), { width, height });
      const THREE = this.THREE;
      const texture = new THREE.CanvasTexture(canvas);
      texture.minFilter = THREE.LinearFilter; texture.magFilter = THREE.LinearFilter; texture.generateMipmaps = false;
      b = { width, height, epoch: this.contextEpoch, canvas, ctx: canvas.getContext('2d'), texture, frame: -1 };
      const dispose = (x) => { this._unbindBackdrop(x.texture); x.texture.dispose(); x.canvas.width = x.canvas.height = 0; if (this.backdrop === x) this.backdrop = null; };
      if (res && !this.residency.commit(res, b, dispose)) return false;
      this.backdrop = b;
    }
    // The stage's rectangle in the canvas: the painter's scale/translate.
    const T = ctx.getTransform?.() || { a: 1, d: 1, e: 0, f: 0 };
    b.ctx.clearRect(0, 0, width, height);
    b.ctx.filter = 'none';
    if (drawSky) {
      b.ctx.save();
      try { drawSky(b.ctx, width, height); }
      finally { b.ctx.restore(); }
    }
    b.ctx.drawImage(ctx.canvas, T.e, T.f, T.a * stage.width, T.d * stage.height, 0, 0, width, height);
    // Once the ladder sheds the mirror, the backdrop is the whole
    // reflection: a soft image reads as water where pixel steps do not.
    // One filtered copy of the finished backdrop onto itself ('copy'
    // replaces it), where a filter set before the sky blurred every sky
    // operation separately: a thousand filtered operations a frame.
    if (!rangeQuality(frame?.qualityLevel).waterMirror) {
      b.ctx.save();
      b.ctx.globalCompositeOperation = 'copy';
      b.ctx.filter = backdropBlur(width);
      b.ctx.drawImage(b.canvas, 0, 0);
      b.ctx.restore();
    }
    b.texture.needsUpdate = true;
    b.frame = frame?.frameId ?? -1;
    return true;
  }

  /** Water samples this frame's captured sky backdrop whenever one exists,
   *  independent of the water level and of the mirror (every release path
   *  still unbinds it through _unbindBackdrop). */
  _bindBackdrop(u, frame) {
    const b = this.backdrop?.frame === frame.frameId ? this.backdrop : null;
    u.uBackdrop.value = b?.texture || null;
    u.uBackdropAmount.value = b ? 1 : 0;
  }

  releaseBackdrop() {
    if (!this.backdrop) return;
    if (this.residency) this.residency.release(BACKDROP_KEY);
    else { this._unbindBackdrop(this.backdrop.texture); this.backdrop.texture.dispose(); this.backdrop = null; }
    this.backdrop = null;
  }

  /** Every release path (unwanted, resized, evicted, lost context) reaches
   *  here. A view whose mirror is skipped keeps its sampler; three would
   *  reallocate the disposed CanvasTexture from the emptied canvas (0x0,
   *  INVALID_VALUE). Unbind exactly this texture from every view. */
  _unbindBackdrop(texture) {
    for (const p of this.prepared?.values() || []) {
      const u = p.uniforms;
      if (u?.uBackdrop?.value !== texture) continue;
      u.uBackdrop.value = null;
      if (u.uBackdropAmount) u.uBackdropAmount.value = 0;
    }
  }

  /**
   * Draw this side's lake mirror for `frame` (once per frame and view) and
   * point the water at it; without water near the view's level, at a
   * quality that sheds it, or without room, the water keeps its sky
   * reflection.
   */
  _updateForestDetail(p, frame, camera, width, height, kind) {
    if (!p.forest?.updateDetailView) return;
    // The tour layer's serial: its twins' trees and counts change on refills.
    const key = `${frame.frameId}:${frame.occurrenceId ?? p.view.id}:${kind}:${width}:${height}:${p.forest.tour?.serial ?? 0}`;
    if (p.forestDetailState?.forest === p.forest && p.forestDetailState.key === key) return;
    const state = p.forest.updateDetailView({ camera, width, height, pixelated: !!this.pixelated,
      nearDetail: rangeQuality(frame.qualityLevel).nearDetail });
    p.forestDetailState = { forest: p.forest, key };
    p.forestDetailViews ||= {};
    p.forestDetailViews[kind] = state;
  }

  _prepareMirror(p, frame, side, viewId) {
    const u = p.uniforms;
    u.uViewportPx.value.set(this.size.width, this.size.height);
    const ripple = (m) => 0.0012 + 0.0025 * (m?.groove ?? 0) + 0.004 * (m?.kick01 ?? 0);
    const sourceLevel = p.mirrorLevelM;
    const level = Number.isFinite(sourceLevel) ? risenHeight(sourceLevel, 0, riseFromUniforms(u)) : sourceLevel;
    const wanted = Number.isFinite(level) && rangeQuality(frame.qualityLevel).waterMirror
      && (frame.narrative?.materials ?? 1) * (1 - openingOcean01(frame.rise01)) > .01;
    const m = wanted ? this._ensureMirror(side) : null;
    // A recovered mirror fades in over heard time; a shed drops it at once
    // (keeping it would prolong the overload). Once per heard frame.
    const dtSec = (frame.timeMs - (p.mirrorEaseAtMs ?? -Infinity)) / 1000;
    p.mirrorFade = easeRungAmount(p.mirrorFade, m ? 1 : 0, dtSec, { down: 'snap' });
    p.mirrorEaseAtMs = frame.timeMs;
    // The water's surface shiver reads this with or without a planar mirror
    // (rivers, q4 and denied mirrors still reflect the sky backdrop).
    u.uMirrorRipple.value = ripple(frame.music);
    if (!m) {
      u.uMirrorAmount.value = 0; u.uMirror.value = null;
      this._bindBackdrop(u, frame);
      if (!wanted) this.releaseMirror(side);
      return;
    }
    if (m.frame !== frame.frameId || m.view !== viewId || m.occurrenceId !== frame.occurrenceId) {
      const r = this.renderer;
      const THREE = this.THREE;
      mirrorCameraFor(THREE, this.camera, level, this.mirrorCamera, MIRROR_LIFT);
      mirrorTextureMatrix(THREE, this.mirrorCamera, m.matrix);
      for (const fm of p.fringeMeshes || []) fm.visible = false;
      u.uMirrorAmount.value = 0;
      // The mirror pass's own water does not read the main view's backdrop.
      u.uBackdropAmount.value = 0;
      // A disabled reflection still has an active sampler. Unbind the
      // previous image before drawing into it to avoid framebuffer feedback.
      u.uMirror.value = null;
      u.uClipBelow.value = level + MIRROR_CLIP_M;
      // Rain over the reflected land stands where the mirror camera sees it;
      // the main camera's matrix is restored below, before the partitions.
      this.mirrorCamera.updateMatrixWorld();
      u.uViewProj.value.multiplyMatrices(this.mirrorCamera.projectionMatrix, this.mirrorCamera.matrixWorldInverse);
      u.uViewportPx.value.set(m.target.width, m.target.height);
      this._updateForestDetail(p, frame, this.mirrorCamera, m.target.width, m.target.height, 'mirror');
      r.setRenderTarget(m.target);
      r.setClearColor(0x000000, 0);
      r.clear(true, true, false);
      if (this._drawRiseGround?.(p, this.mirrorCamera)) r.clear(false, true, false);
      // Draw only the texels lake fragments can read (MirrorScissor.js).
      const scissor = this._mirrorScissor(p, m);
      this.stats.mirrorScissor = scissor ? scissor.width * scissor.height / (m.target.width * m.target.height) : 1;
      if (scissor) {
        m.target.scissor.set(scissor.x, scissor.y, scissor.width, scissor.height);
        m.target.scissorTest = true;
        r.setRenderTarget(m.target);
      }
      // The main Direct view may defer its water to an admitted output
      // overlay. A mirror has no such overlay: every reflected lake,
      // including a higher one above the clip plane, shades in this pass.
      const separateWater = u.uSeparateWater?.value;
      if (u.uSeparateWater) u.uSeparateWater.value = 0;
      try {
      const softForest = Object.values(p.forest?.counts || {}).some(n => n > 0);
      this.mirrorCamera.layers.set(0);
      if (!softForest) this.mirrorCamera.layers.enable(3);
      r.render(p.depthScene, this.mirrorCamera);
      for (const band of BANDS) r.render(p.scenes[band], this.mirrorCamera);
      if (softForest) {
        this.mirrorCamera.layers.set(1);
        for (const band of BANDS) r.render(p.scenes[band], this.mirrorCamera);
        // The crown cut writes only depth, which only the ink tests: the
        // mirror target has no depth texture and is cleared before every
        // redraw. With the ink discarded, neither draws a pixel, so both are
        // left out. Nor does leaving them out move three's lazily cached
        // geometry.boundingSphere (the z three sorts every listed mesh by,
        // transparent or opaque, and its frustum bound): each layer-2 tree
        // depth mesh shares its geometry and visibility with a tree drawn on
        // layer 0 or 1 above, and the ink's geometries hold the same
        // positions whenever they are next listed (fixed lines and quads).
        if (!(u.uNarrativeInk.value < MIRROR_INK_SKIP)) {
          this.mirrorCamera.layers.set(2);
          r.render(p.depthScene, this.mirrorCamera);
          this.mirrorCamera.layers.set(3);
          for (const band of BANDS) r.render(p.scenes[band], this.mirrorCamera);
        }
      }
      } finally {
        if (u.uSeparateWater) u.uSeparateWater.value = separateWater;
        if (m.target.scissorTest) { m.target.scissorTest = false; r.setRenderTarget(m.target); }
      }
      this.mirrorCamera.layers.set(0); this.mirrorCamera.layers.enable(3);
      u.uClipBelow.value = -1e9;
      m.frame = frame.frameId;
      m.view = viewId;
      m.occurrenceId = frame.occurrenceId;
      this.stats.mirrorPasses = (this.stats.mirrorPasses || 0) + 1;
    }
    u.uViewportPx.value.set(this.size.width, this.size.height);
    u.uMirror.value = m.target.texture;
    u.uMirrorMatrix.value.copy(m.matrix);
    this._bindBackdrop(u, frame);
    u.uViewProj.value.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    u.uMirrorLevel.value = sourceLevel;
    u.uMirrorAmount.value = p.mirrorFade;
  }

  /** The frame's sun-shaft source scaled by the rung fade (null at 0).
   *  The far pass and renderDirectShaft both read it, so display and
   *  capture scatter the same light. */
  _shaftSource(frame) {
    // Before any prepareShafts the rung alone decides, as it always did.
    const presence = this.shaftPresence ?? (rangeQuality(frame.qualityLevel).sunShafts ? 1 : 0);
    if (!(presence > 0)) return null;
    const src = shaftSource(frame);
    return src && { ...src, stormGain: src.stormGain * presence };
  }

  /** Free the shaft bundle. Eviction, context loss, view retirement and
   *  a size change also end the fade (presence 0); a same-size target
   *  reallocation, a travel side change and a re-allocation inside
   *  prepareShafts keep it. */
  releaseShafts({ keepPresence = false } = {}) {
    if (!keepPresence) this.shaftPresence = 0;
    const shafts = this.shafts;
    if (!shafts) return;
    // Detach first: the ledger's dispose callback treats a still attached
    // bundle as an eviction (which ends the fade).
    this.shafts = null;
    if (this.residency) this.residency.release(SHAFT_KEY);
    else shafts.dispose();
    this._forgetDepth();
    this.shaftIdentity = null;
  }

  /** Point the one drawing buffer, shared by scenic and ground images of
   *  different sizes, at a w x h render: the render lands in its top-left
   *  `canvasRegion` (imageRect).
   *
   *  The buffer only grows. It used to be resized to each render's exact
   *  size, and a frame with water renders at two sizes (the scene grid for
   *  the partitions, the output size for the water), so the
   *  WebGL drawing buffer was reallocated -- with the GPU synchronisation
   *  that implies -- twice every frame. A buffer left larger than the frames
   *  need for CANVAS_TRIM_FRAMES presented frames shrinks once (_trimCanvas). */
  _setCanvasSize(w, h) {
    const need = this._canvasNeed;
    this._canvasNeed = need ? { width: Math.max(need.width, w), height: Math.max(need.height, h) } : { width: w, height: h };
    const cw = Math.max(w, this.canvasSize?.width || 0), ch = Math.max(h, this.canvasSize?.height || 0);
    if (this.canvasSize?.width !== cw || this.canvasSize?.height !== ch) {
      this.renderer.setSize(cw, ch, false);
      this.canvasSize = { width: cw, height: ch };
    }
    // GL's origin is bottom-left: the image's top-left w x h is the
    // buffer's top rows.
    this.renderer.setViewport?.(0, ch - h, w, h);
    this.renderer.setScissor?.(0, ch - h, w, h);
    this.canvasRegion = { x: 0, y: 0, width: w, height: h };
  }

  /** Clear the region the next default-framebuffer render fills (not the
   *  whole, possibly larger, drawing buffer). */
  _clearCanvas() {
    const r = this.renderer;
    r.setScissorTest?.(true);
    try { r.clear(true, true, false); } finally { r.setScissorTest?.(false); }
  }

  /** Shrink a drawing buffer that has been larger than every render needed
   *  for CANVAS_TRIM_FRAMES frames in a row (the output got smaller). */
  _trimCanvas() {
    const need = this._canvasNeed, size = this.canvasSize;
    this._canvasNeed = null;
    if (!need || !size || (need.width >= size.width && need.height >= size.height)) { this._canvasSlack = 0; return; }
    this._canvasSlackNeed = this._canvasSlack ? {
      width: Math.max(this._canvasSlackNeed.width, need.width), height: Math.max(this._canvasSlackNeed.height, need.height) } : need;
    if (++this._canvasSlack < CANVAS_TRIM_FRAMES) return;
    const { width, height } = this._canvasSlackNeed;
    this._canvasSlack = 0;
    this.renderer.setSize(width, height, false);
    this.canvasSize = { width, height };
  }

  /** The rectangle of `image` (drawImage source coordinates) holding the
   *  last render into it: this scene's canvasRegion, else the whole image. */
  imageRect(image) {
    return image && image === this.canvas && this.canvasRegion ? this.canvasRegion
      : { x: 0, y: 0, width: image?.width || 0, height: image?.height || 0 };
  }

  isReady(viewId) { return this.prepared.has(viewId) && !this.contextLost; }

  /** Conservative capability check: sampled lake water or mapped river
   * geometry. A dry view must not pay for the optional water passes. */
  hasWater(viewId) {
    const p = this.prepared.get(viewId);
    return !!p && (Number.isFinite(p.waterLevelM) || (p.riverStats?.triangles || 0) > 0);
  }

  replaceTour(view) {
    const p=this.prepared.get(view.id);if(!p?.windowCache)return;
    p.view=view;p.windowWorker.setTour(view.tour);
    this._invalidateTourWindows(p);
  }

  /** A shot tour's camera timeline for a prepared static view (null: its
   *  authored rail). Prepared resources were built for the library's
   *  footprint, so swapping a song's plan touches no GPU state. */
  setCameraTour(viewId, tour) {
    const p = this.prepared.get(viewId);
    // A view prepared for its rail alone has no tour ground to draw.
    if (p?.railOnly) tour = null;
    if (!p || p.windowCache || p.cameraTour === tour) return;
    p.cameraTour = tour || null;
    // New window sets for the keys that changed: their new identities make
    // the layer refill (TourForestSchedule.setTimeline).
    p.tourSchedule?.setTimeline(p.cameraTour);
    this._movedPoses = new WeakMap();
    this._setTerrainMode(p);
  }

  /** On its rail a view draws only the rail's own ground, trees, water and
   *  contour ink; on a shot tour, its tour's whole footprint (RailDraw.js).
   *  Draw ranges only: compares modes, so refining a tour is a no-op. */
  _setTerrainMode(p) {
    if (!p || p.windowCache || p.view?.tour) return;
    const mode = p.cameraTour ? 'tour' : 'rail';
    if (p.terrainMode === mode) return;
    p.terrainMode = mode;
    // A culled render's 0 must not outlive the switch (ForestCulling.js).
    restoreForestCulling();
    for (const g of p.modeGeometries || []) setTerrainDrawMode(g, mode);
    p.forest?.tour?.setMode(mode);
    if (p.tourForestStats) p.tourForestStats.active = !!p.forest.tour.active;
    // Its water, mirror plane and height range follow what it draws.
    const water = p.modeWater?.[mode];
    if (water) {
      p.waterLevelM = water.waterLevelM; p.mirrorLevelM = water.mirrorLevelM;
      if (water.heightRange && p.uniforms?.uHeightRange) p.uniforms.uHeightRange.value.set(...water.heightRange);
    }
    // Sun horizon and land hierarchy, each baked from the ground it draws.
    const u = p.uniforms, horizon = mode === 'tour' ? p.tourHorizon : p.horizon;
    if (p.tourHorizon && horizon && u?.uHorizon) { u.uHorizon.value = horizon.texture; u.uHorizonSize.value.set(...horizon.size); }
    const hierarchy = mode === 'tour' ? p.tourHierarchy : p.hierarchy;
    if (p.tourHierarchy && hierarchy && u?.uLandHierarchy) u.uLandHierarchy.value = hierarchy.texture;
    if (p.stats) p.stats = { ...p.stats, terrainMode: mode, drawnTriangles: mode === 'tour' ? p.stats.triangles : (p.stats.railTriangles ?? p.stats.triangles) };
    // Cached depth and mirror passes were drawn in the other mode.
    if (this.depthCache) this.depthCache.A.frame = this.depthCache.B.frame = -1;
    for (const m of Object.values(this.mirrors || {})) if (m) m.frame = -1;
  }

  /** On its shot tour a view with the tour forest layer draws the window
   *  sets of this frame's heard time (TourForest.js): the eye the passes
   *  draw from must lie within both windows' guard of their paths, else
   *  every tree of the layer draws as a mesh. Runs before each pass that
   *  draws the forest; a refill drops depth and mirror images drawn with
   *  the previous sets. */
  _updateTourForest(p, frame) {
    const layer = p.forest?.tour, s = p.tourSchedule, tl = p.cameraTour;
    if (!layer || !s || p.terrainMode !== 'tour' || !tl) return;
    // The heard time scenePoseAt draws in movedPose.
    const progress01 = (p.view.glacier ? (frame.glacier?.journey01 ?? frame.progress01) : frame.progress01) ?? .5;
    const t = frame.timeMs ?? progress01 * tl.durationMs;
    const stats = p.tourForestStats;
    let state = s.stateAt(t);
    // Passes draw from the moved camera; a nominal frame, from the rail.
    const vp = frame.scenicViewport;
    const eye = vp?.logicalWidth > 0 && vp?.logicalHeight > 0 ? this.movedPose(p.view, frame, p).pose.eyeM : tl.poseAt(t).eyeM;
    if (!s.covers(state, eye)) { state = s.all; stats.guardFails++; }
    if (layer.apply(state)) {
      if (this.depthCache) this.depthCache.A.frame = this.depthCache.B.frame = -1;
      for (const m of Object.values(this.mirrors || {})) if (m) m.frame = -1;
    }
    if (p.tourPrefetchFrame !== frame.frameId) { p.tourPrefetchFrame = frame.frameId; s.prefetch(t); }
    stats.window = state.b.w;
    stats.refills = layer.refills;
    stats.syncComputes = s.syncComputes;
    stats.maxComputeMs = s.maxComputeMs;
  }

  _invalidateTourWindows(p, { keepDetail = false } = {}) {
    const active = p.activeWindow;
    p.detailHeldWindow = keepDetail && active && !active.coarse
      && (active.detail?.coverageRevision === (p.coverageRevision || 0) || active === p.detailHeldWindow) ? active : null;
    p.coverageRevision = (p.coverageRevision || 0) + 1;
    p.windowOptions = { ...p.windowOptions, coverageRevision: p.coverageRevision };
    p.windowCache.invalidate(p.activeWindow);
    for(const entry of p.rawAhead?.values()||[])this._dropTourRaw(entry);
    p.rawAhead?.clear();p.prefetchAttempted=null;
    p.coverageRetryAt = 0;
    p.windowPlans = null;
  }

  _updateTourCoverage(p, frame) {
    if (!p?.windowCache || !frame?.scenicViewport) return;
    const coverage = terrainWindowCoverage(frame.scenicViewport);
    const pixelHeightPx = this.pixelated && !p.view?.glacier ? this.pixelHeightPx : null;
    const cameraStudio = terrainWindowStudio(p.data, p.view?.tour, frame.cameraStudio, p.waterLevelM);
    const studioKey = cameraStudio ? JSON.stringify(cameraStudio) : null;
    if (p.windowOptions.coverage?.key === coverage.key && (p.windowOptions.pixelHeightPx ?? null) === (pixelHeightPx ?? null)
      && (p.windowOptions.studioKey ?? null) === studioKey) return;
    const keepDetail = p.windowOptions.coverage?.key === coverage.key && (p.windowOptions.studioKey ?? null) === studioKey;
    p.windowOptions = { ...p.windowOptions, coverage, pixelHeightPx, cameraStudio, studioKey };
    this._invalidateTourWindows(p, { keepDetail });
  }

  _tourWindowResource(p, index, geos, forest, key, coarse = false, reservation = null) {
    let disposed = false;
    const resource = { index, geos, forest, key, coarse,
      destroy: () => {
        if (disposed) return; disposed = true;
        if (p.windowCache?.resident.get(index) === resource) p.windowCache.resident.delete(index);
        for (const g of Object.values(geos.geometries)) g.dispose();
        for (const g of Object.values(geos.fringes)) g.dispose();
        forest.dispose();
      },
      dispose: () => { if (this.residency && key) this.residency.releaseReservation(reservation || { key }); else resource.destroy(); },
    };
    return resource;
  }

  /** Bounded deterministic plans survive retries, but never new coverage,
   * route, source terrain or material rules. */
  _terrainWindowSpec(p, index) {
    let cache = p.windowPlans;
    if (!cache || cache.options !== p.windowOptions || cache.tour !== p.view.tour || cache.data !== p.data || cache.rules !== p.rules) {
      cache = p.windowPlans = { options: p.windowOptions, tour: p.view.tour, data: p.data, rules: p.rules, entries: new Map() };
    }
    if (!cache.entries.has(index)) {
      if (cache.entries.size >= 4) cache.entries.delete(cache.entries.keys().next().value);
      cache.entries.set(index, {});
    }
    return cache.entries.get(index);
  }

  _terrainBuildSpec(p, index) {
    const spec = this._terrainWindowSpec(p, index);
    if (spec.bytes != null) return spec;
    const plan = index == null ? null : spec.plan ||= planTerrainWindow(p.data, p.view.tour, index, p.windowOptions);
    const view = index == null ? p.view : { ...p.view,
      tour: terrainWindowTour(p.data, p.view.tour, plan.studioFallback ? { ...p.windowOptions, studioFallback: true } : p.windowOptions), tourWindowStartMs: index * 8000 };
    const forest = forestPlacementBound(p.data, view, p.rules, undefined, { budget: this.budget });
    const scratch = forestBuildBytes(forest);
    let terrain = 0;
    if (index != null) {
      for (const tile of p.data.tiles.values()) {
        if (!tile.visible) continue;
        const { cols, rows } = tileMeshShape(tile, p.data.cells, plan.strides.get(tile.id));
        terrain += 12 * cols * rows + 48 * (cols - 1) * (rows - 1);
      }
    }
    const bytes = scratch + (index == null ? 0 : 2 * terrain + forest.count * 56 + forestSpanBytes(forest.count) + 2 * 1024 ** 2);
    Object.assign(spec, { plan, bytes });
    return spec;
  }

  _terrainBuildProtect(p, index) {
    const current = p.windowCache?.current ?? p.windowIndex ?? 0;
    // Speculation cannot displace either current or next. A current upgrade
    // may reclaim an unused future window instead of remaining coarse.
    return [p.gpuKey, p.cpuKey, p.materialKey, p.workerKey, p.activeWindow?.key,
      index > current ? p.windowCache?.resident.get(current + 1)?.key : null].filter(Boolean);
  }

  _retireTourSpeculation(p, index) {
    const current = p.windowCache?.current ?? p.windowIndex ?? 0;
    if (index != null && index <= current) for (const [ahead, entry] of p.rawAhead || []) {
      if (ahead > current) { this._dropTourRaw(entry); p.rawAhead.delete(ahead); }
    }
  }

  _canRetryTerrainBuild(p, index) {
    this._retireTourSpeculation(p, index);
    return !this.residency || this.residency.canFit(this._terrainBuildSpec(p, index).bytes, this._terrainBuildProtect(p, index));
  }

  /** Whether both camera modes of a tour package fit beside what is
   *  resident now (evicting what may be evicted): 'fits' at the larger of
   *  the build's two peaks, placement under its admitted bound, then the
   *  kept records with the GPU reservation and the surface build, both at
   *  the bound's tree count (never fewer than will be placed). The bound
   *  can hold twice the trees placement keeps, so a desktop whose placement
   *  fits places the tour's forest and checks the rest at the trees placed
   *  ('placed'); a phone never places a forest it may not draw. A tour
   *  refused room in an earlier song needs, at the trees it placed, what
   *  it was refused (`placedNeed`): it fits or not without placing again.
   *  null: the view is prepared for its rail alone. */
  _tourRoom(view, cpu, rules, est, protect, placedNeed = null) {
    if (!this.residency) return 'fits';
    const bound = forestPlacementBound(cpu.data, view, rules, undefined, { budget: this.budget });
    const placement = forestBuildBytes(bound);
    if (placedNeed != null) return this.residency.canFit(Math.max(placement, placedNeed), protect) ? 'fits' : null;
    const gpu = staticViewBytes(cpu.data, est, bound.count, { budget: this.budget, landDance: requestedLandDance() });
    // The surface borrows the kept records' idle construction allowance
    // (prepare): only its scratch beyond that is charged beside them.
    const scratch = Math.max(0, surfacePixels(cpu.data.grid, staticSurfaceStride(cpu.data)) * SURFACE_BUILD_BYTES_PER_PIXEL - forestIdleBytes(bound.count));
    if (this.residency.canFit(Math.max(placement, forestRetainedBytes(bound.count) + gpu + scratch), protect)) return 'fits';
    return this.budget !== 'mobile' && this.residency.canFit(placement, protect) ? 'placed' : null;
  }

  /** A two-mode preparation refused room is retried for its rail alone in
   *  the same song. The next song tries both cameras again, at what they
   *  were refused once the forest was placed (`needBytes`, when known). */
  _refuseTour(viewId, generation, needBytes = null) {
    (this._railOnlyViews ||= new Map()).set(viewId, { generation, needBytes });
  }

  /** A view prepared for its rail alone keeps only the rail's tiles of its
   *  decoded package, charged at the bytes they hold (as a shot tour's
   *  package is, RangeAssets.js): no tour-only ground stays decoded.
   *  A composition variant shares the package; while another preparation
   *  holds it, every tile stays. A later preparation of a package kept for
   *  its rail is prepared for its rail too (`cpu.railOnly`). */
  _keepRailGround(cpu) {
    if (cpu.railOnly || (cpu.owners?.size ?? 1) > 1) return;
    cpu.data = railGroundData(cpu.data);
    cpu.railOnly = true;
    let bytes = riverBankTextureBytes(cpu.data.riverBankAtlas);
    for (const t of cpu.data.tiles.values()) bytes += t.heightsM.byteLength + t.flowBytes.byteLength + (t.validMask?.byteLength || 0);
    this.residency?.shrink(cpu.key, bytes);
  }

  /** Admit the complete build peak before dispatch; executing work retains
   * its charge through cancellation and staged graphics finalization. */
  _admitTerrainBuild(p, index = null) {
    this._retireTourSpeculation(p, index);
    const { plan, bytes } = this._terrainBuildSpec(p, index);
    const key = `range:build:${p.view.id}:${index ?? 'forest'}:${this._buildSerial = (this._buildSerial || 0) + 1}`;
    const protect = this._terrainBuildProtect(p, index);
    this.buildAdmission ||= { requestedBytes: 0, admittedBytes: 0, denials: 0, peakBytes: 0 };
    this.buildAdmission.requestedBytes += bytes;
    const reservation = this.residency?.reserve({ key, bytes,
      owner: index == null ? 'range-forest-build' : 'range-tour-window', generation: 0, evictable: false, protect });
    if (this.residency && !reservation) {
      this.buildAdmission.denials++;
      throw new RangeAssetError('budget', `No room to build terrain window ${index ?? p.view.id}`);
    }
    this.buildAdmission.admittedBytes += bytes;
    this.buildAdmission.peakBytes = Math.max(this.buildAdmission.peakBytes, bytes);
    return { key, reservation, bytes, plan };
  }

  /** Static placement has returned compact records; its temporary chunks
   * no longer belong to this phase. Keep records and the full existing
   * grouping/asset allowances until forest construction completes. */
  _retireForestPlacement(p, entry, placed) {
    if (p.view.tour) return;
    const rings = (t) => [t?.meshDetail, t?.mesh, t?.billboard];
    const records = [...rings(placed), ...rings(placed.railOnly)].reduce((sum, a) => sum + (a?.byteLength || 0), 0);
    const construction = forestIdleBytes(placed.count);
    const bytes = records + construction;
    if (bytes > entry.bytes) throw new RangeAssetError('budget', 'Forest records exceed admitted build bound');
    if (this.residency && !this.residency.shrinkReservation(entry.reservation, bytes)) {
      throw new RangeAssetError('stale', 'Forest placement reservation retired');
    }
    entry.bytes = bytes;
    // Grouping and asset building happen in createForest, after the surface
    // build has freed its scratch: until then the surface may use them.
    entry.idleBytes = construction;
  }

  _requestTourRaw(p, index) {
    const entry = this._admitTerrainBuild(p, index);
    entry.coverageRevision = p.coverageRevision || 0;
    entry.done = false;
    try {
      entry.job = p.windowWorker.build(index, p.windowOptions, entry.plan).then(raw => {
        entry.done = true;
        if (entry.cancelled || entry.coverageRevision !== (p.coverageRevision || 0)) throw new RangeAssetError('stale', 'Tour window generation ended');
        return raw;
      }).catch(error => {
        entry.done = true;
        this.residency?.releaseReservation(entry.reservation);
        throw error;
      });
    } catch (error) {
      this.residency?.releaseReservation(entry.reservation);
      throw error;
    }
    return entry;
  }

  _dropTourRaw(entry) {
    entry.cancelled = true;
    // postMessage cancellation is not termination. Pending output still
    // owns its reservation until the worker settles (or is terminated).
    if (entry.done) { entry.job = null; this.residency?.releaseReservation(entry.reservation); }
  }

  async _buildTourWindow(p, index) {
    const generation = p.windowCache.generation;
    const ahead = p.rawAhead?.get(index);
    const entry = ahead || this._requestTourRaw(p, index);
    // The finalizer now owns these bytes through its yields. Speculative
    // cleanup must not release them merely because the worker has finished.
    if (ahead) p.rawAhead.delete(index);
    let geos, forest, transferred = false;
    try {
      const raw = await entry.job;
      if (entry.cancelled || p.windowCache.closed || generation !== p.windowCache.generation || entry.coverageRevision !== (p.coverageRevision || 0) || !this.prepared.has(p.view.id)) {
        throw new RangeAssetError('stale', 'Tour window generation ended');
      }
      const bytes = 2 * (Object.values(raw.built.bands).reduce((n, b) => n + b.positions.byteLength + b.indices.byteLength + b.fringe.byteLength, 0) + raw.placed.count * 7 * 4 + forestAssetBytes() + FOREST_DETAIL_BYTES) + forestSpanBytes(raw.placed.count);
      if (bytes > entry.bytes) throw new RangeAssetError('budget', 'Window exceeded admitted build bound');
      const checkCurrent = () => {
        if (entry.cancelled || p.windowCache.closed || generation !== p.windowCache.generation || entry.coverageRevision !== (p.coverageRevision || 0)
          || this.prepared.get(p.view.id) !== p || this.residency?.cancelled.has(p.generation)) {
          throw new RangeAssetError('stale', 'Tour window generation ended');
        }
      };
      geos = await createBandGeometriesAsync(this.THREE, p.data, { built: raw.built, checkCurrent });
      forest = createForest(this.THREE, raw.placed, p.uniforms, { forestDebug: this.forestDebug, slotRise: !!p.slotRise });
      const window = this._tourWindowResource(p, index, geos, forest, entry.key, false, entry.reservation);
      window.detail = raw.plan;
      // Promise fulfillment is not cache adoption. Keep this exact resource
      // protected until the cache accepts it or disposes the rejected result.
      window.adopt = () => {
        if (!entry.reservation) return true;
        const owned = this.residency.entries.get(entry.key);
        if (owned?.id !== entry.reservation.id || this.residency.cancelled.has(p.generation)) return false;
        this.residency.retag(entry.key, p.generation);
        owned.evictable = true;
        return true;
      };
      // Raw placement/group arrays leave scope after construction. CPU
      // BufferAttributes and uploads are the retained two-copy charge.
      raw.placed = null;
      this.residency?.shrink(entry.key, bytes);
      if (entry.reservation && !this.residency.commit(entry.reservation, window, w => w.destroy())) throw new RangeAssetError('stale', 'Tour window cancelled');
      transferred = true;
      p.lastWindowBytes = bytes;
      return window;
    } finally {
      entry.job = null;
      if (ahead && p.rawAhead.get(index) === ahead) p.rawAhead.delete(index);
      if (!transferred) {
        forest?.dispose();
        for (const g of Object.values(geos?.geometries || {})) g.dispose();
        for (const g of Object.values(geos?.fringes || {})) g.dispose();
        this.residency?.releaseReservation(entry.reservation);
      }
    }
  }

  _swapTourWindow(p, window) {
    if (p.activeWindow === window) return;
    const previous = p.activeWindow;
    const replacements = new Map();
    for (const band of BANDS) {
      replacements.set(p.geometries[band], window.geos.geometries[band]);
      if (p.fringes[band]) replacements.set(p.fringes[band], window.geos.fringes[band]);
      for (const m of p.forest.byBand[band]) p.scenes[band].remove(m);
      for (const m of window.forest.byBand[band]) p.scenes[band].add(m);
      for (const m of p.forest.depthByBand[band]) p.depthScenes[band].remove(m);
      for (const m of window.forest.depthByBand[band]) p.depthScenes[band].add(m);
    }
    for (const m of p.forest.depth) p.depthScene.remove(m);
    for (const m of window.forest.depth) p.depthScene.add(m);
    // The travel seam scenes too: their fills are this window's fringes.
    for (const scene of [...Object.values(p.scenes), p.depthScene, ...Object.values(p.depthScenes), ...(p.fringeTravel || []).map(f => f.scene)]) {
      for (const object of scene.children) if (replacements.has(object.geometry)) object.geometry = replacements.get(object.geometry);
    }
    p.geometries = window.geos.geometries; p.fringes = window.geos.fringes; p.forest = window.forest;
    p.activeWindow = window; p.windowIndex = window.index;
    if (p.detailHeldWindow === previous) p.detailHeldWindow = null;
    // pinView ran before this frame resolved its window. Transfer its hold
    // before any later target/material reservation can evict the new mesh.
    if (this.residency) {
      const pinned = [...this.residency.pinned].filter(key => key !== previous?.key);
      this.residency.pin([...pinned, window.key]);
    }
    p.stats = { ...p.stats, ...window.geos.stats, trees: window.forest.counts, windowIndex: window.index, coarse: window.coarse, pixelLimit: window.detail?.pixelLimit, detailNote: window.detail?.detailNote };
    if (previous && (p.windowCache.resident.get(previous.index) !== previous || previous.detail?.coverageRevision !== (p.coverageRevision || 0))) {
      if (p.windowCache.resident.get(previous.index) === previous) p.windowCache.resident.delete(previous.index);
      previous.dispose();
    }
  }

  _ensureTourWindow(p, timeMs, camera = null) {
    if (!p?.windowCache) return;
    const index = Math.max(0, Math.floor(Math.min(timeMs, Math.max(0, p.view.tour.durationMs - 1)) / 8000));
    p.windowCache.current = index;
    const fail = error => { if (error?.reason !== 'stale' && error?.name !== 'AbortError') p.windowNote = error.message; };
    const report = (w, covered, reason = null) => {
      p.windowCoverage = { revision: p.coverageRevision || 0, key: p.windowOptions.coverage?.key,
        covered, reason, activeRevision: w?.detail?.coverageRevision, framing: w?.detail?.coverage,
        pixelLimit: w?.detail?.pixelLimit, maxErrorPx: w?.detail?.maxErrorPx,
        summitPixelLimit: w?.detail?.summitPixelLimit, summitMaxErrorPx: w?.detail?.summitMaxErrorPx,
        protectedTiles: w?.detail?.protectedTiles };
      Object.assign(p.windowCoverage, { detailHeightPx: w?.detail?.detailHeightPx,
        pixelErrorPx: w?.detail?.pixelErrorPx, pixelTrianglesSaved: w?.detail?.pixelTrianglesSaved,
        pixelCoarsenedTiles: w?.detail?.pixelCoarsenedTiles, pixelProtectedTiles: w?.detail?.pixelProtectedTiles,
        pixelCoarsenedMaxErrorPx: w?.detail?.pixelCoarsenedMaxErrorPx,
        studioDetailAdjusted: w?.detail?.studioDetailAdjusted, detailNote: w?.detail?.detailNote });
    };
    let window = p.windowCache.resident.get(index);
    const covers = w => !camera || (w?.detail?.coverageRevision === (p.coverageRevision || 0)
      && terrainWindowCovers(w.detail, camera.pose, camera.proj));
    const rejected = window && !covers(window) ? window : null;
    if (rejected) window = null;
    // A neighbouring full mesh may be held only while it covers the actual
    // view. A turn or a wider viewport needs a new covering reconstruction.
    const detailPending = p.activeWindow && p.activeWindow === p.detailHeldWindow && camera
      && terrainWindowCovers(p.activeWindow.detail, camera.pose, camera.proj);
    const held = !window && p.activeWindow && !p.activeWindow.coarse && Math.abs(p.activeWindow.index - index) <= 1
      && (covers(p.activeWindow) || detailPending) ? p.activeWindow : null;
    if (held) window = held;
    if (!window) {
      if (p.coverageRetryAt > Date.now()) { report(p.activeWindow, false, 'budget'); return false; }
      const spec = this._terrainWindowSpec(p, index);
      const plan = spec.coarse ||= p.windowOptions.cameraStudio
        ? { ...(spec.plan ||= planTerrainWindow(p.data, p.view.tour, index, p.windowOptions)), coarse: true }
        : planTerrainWindow(p.data, p.view.tour, index, { ...p.windowOptions, bias: 2 });
      const key = `range:tour-window:${p.view.id}:${p.coverageRevision || 0}:${index}:coarse:${this._buildSerial = (this._buildSerial || 0) + 1}`;
      const bytes = 2 * (plan.triangles * 36 + 256 * 1024);
      const reserve = () => this.residency?.reserve({ key, bytes, owner: 'range-tour-window', generation: p.generation,
        protect: [p.gpuKey, p.cpuKey, p.workerKey, p.activeWindow?.key].filter(Boolean) });
      let reservation = reserve(), retired = null;
      if (this.residency && !reservation && p.activeWindow && !covers(p.activeWindow)) {
        // This mesh cannot be displayed. Retaining it must not force a
        // legacy fallback when its room can admit the covering reconstruction.
        retired = p.activeWindow;
        if (p.windowCache.resident.get(retired.index) === retired) p.windowCache.resident.delete(retired.index);
        p.activeWindow = null;
        retired.dispose();
        reservation = reserve();
      }
      if (this.residency && !reservation) {
        report(p.activeWindow, false, 'budget');
        p.coverageRetryAt = Date.now() + 250;
        p.windowCache.request(index, { replace: true }).catch(fail);
        return false;
      }
      // Tour windows never draw a rail: every tile once (TerrainMesh).
      const built = buildTerrainGeometry(p.data, { strides: plan.strides, railSplit: false });
      const geos = createBandGeometries(this.THREE, p.data, { built });
      const forest = createForest(this.THREE, { mesh: new Float32Array(), billboard: new Float32Array(), stride: 8, count: 0 }, p.uniforms, { forestDebug: this.forestDebug, slotRise: !!p.slotRise });
      window = this._tourWindowResource(p, index, geos, forest, key, true, reservation);
      window.detail = plan;
      if (reservation && !this.residency.commit(reservation, window, w => w.destroy())) return;
      if (rejected && rejected !== retired && rejected !== p.activeWindow) rejected.dispose();
      p.windowCache.resident.set(index, window);
    }
    this._swapTourWindow(p, window);
    report(window, covers(window) || !!(held && detailPending), held && detailPending ? 'detail-pending' : null);
    p.windowCoverage.targetDetailHeightPx = p.windowOptions.pixelHeightPx;
    p.windowCache.prune();
    if (window.coarse) p.windowCache.request(index, { replace: true }).catch(fail);
    else if (held) p.windowCache.request(index, { replace: !!detailPending }).catch(fail);
    const currentReady = !window.coarse && p.windowCache.resident.get(index) === window
      && (window.detail?.coverageRevision ?? 0) === (p.coverageRevision || 0);
    if (currentReady && (index + 1) * 8000 < p.view.tour.durationMs) p.windowCache.request(index + 1).catch(fail);
    // Admit against this window's own plan, not the preceding window's
    // size. Keep the admitted result until handoff, disposal or termination.
    p.rawAhead ||= new Map();
    for (const [old, entry] of p.rawAhead) if (old < index || old > index + 2) { this._dropTourRaw(entry); p.rawAhead.delete(old); }
    const aheadIndex = index + 2, next = p.windowCache.resident.get(index + 1);
    if (currentReady && next && !next.coarse && aheadIndex * 8000 < p.view.tour.durationMs && !p.rawAhead.has(aheadIndex) && p.prefetchAttempted !== aheadIndex) {
      p.prefetchAttempted = aheadIndex;
      try {
        const entry = this._requestTourRaw(p, aheadIndex);
        p.rawAhead.set(aheadIndex, entry);
        entry.job.catch(error => {
          if (p.rawAhead.get(aheadIndex) === entry) p.rawAhead.delete(aheadIndex);
          fail(error);
        });
      } catch (error) { fail(error); }
    }
    return p.windowCoverage.covered;
  }

  /**
   * Prepare one view (CPU package + GPU objects). Resolves PreparedView or
   * rejects with RangeAssetError; a stale generation never publishes.
   */
  prepare(view, opts = {}) {
    const iceErrors = glacierErrors(view.glacier);
    if (iceErrors.length) return Promise.reject(new RangeAssetError('decode', iceErrors.join('; ')));
    const { signal = null, generation = 0, baseUrl, isCurrent = () => true } = opts;
    if (this.prepared.has(view.id)) return Promise.resolve(this.prepared.get(view.id));
    const pend = this.pending.get(view.id);
    if (pend) {
      if (pend.generation === generation) return pend.job;
      // An earlier song's load of the same view: once it settles (it
      // publishes, or rejects as stale when its generation is cancelled),
      // prepare for this generation -- never inherit its stale rejection.
      return pend.job.catch(() => {}).then(() => this.prepare(view, opts));
    }
    if (this.contextLost) return Promise.reject(new RangeAssetError('context-lost', `GPU context lost; ${view.id} waits for restore`));
    const epoch = this.contextEpoch;
    const job = (async () => {
      // Off by default: the production path is untouched (not even a tick).
      const compiledRequest = this.compiledTerrain?.request;
      if (compiledRequest && (compiledRequest.mode !== 'original' || compiledRequest.invalid)) {
        const compiled = await this._prepareCompiled(view, opts, epoch);
        if (compiled) return compiled;
      }
      let windowWorker = null;
      const cpuOwner = { holderKey: `range:terrain-gpu:${view.id}:${this.budget}`,
        onRetire: () => {
          windowWorker?.dispose();
          if (res) this.residency?.releaseReservation(res);
        } };
      let mat = null, res = null, published = false;
      const cpu = await prepareTerrainAssets(view, { baseUrl, residency: this.residency, generation, signal, isCurrent, owner: cpuOwner });
      let waterSubsets = null;
      let slotRise = null, surface, geos, material, riverMaterial, riverDepthMaterial, riverOwnershipMaterials = null, depthMaterial, ownershipMaterials = null, horizon = null, hierarchy = null, tourHorizon = null, tourHierarchy = null, mistFlow = null, tourMistFlow = null, forest, stageGL, featureMaterial, riseGround, openingCoverage, materialFeatureCache = null;
      const riverGeometries = {}, riverFringeGeometries = {}, riverDepthMeshes = {};
      let initialWindow = null, workerKey = null, windowReservation = null, buildEntry = null, workerReservation = null;
      const featureGeometries = {};
      // Geometries with a rail and a tour draw mode (RailDraw.js).
      const modeGeometries = [];
      // This preparation's hold on its material pack (see _acquireMaterial).
      const materialOwner = { viewId: view.id, holderKey: `range:terrain-gpu:${view.id}:${this.budget}` };
      const stale = () => {
        if (this.contextEpoch !== epoch) throw new RangeAssetError('context-lost', `GPU context changed while preparing ${view.id}`);
        return signal?.aborted || cpuOwner.retired || this.residency?.cancelled.has(generation) || !isCurrent(generation);
      };
      const abortPreparation = () => windowWorker?.dispose();
      signal?.addEventListener('abort', abortPreparation, { once: true });
      try {
        if (stale()) throw new RangeAssetError('stale', `stale ${view.id}`);
        const THREE = this.THREE;
        let est = cpu.manifest.estimatedBytes?.[this.budget];
        const gpuKey = `range:terrain-gpu:${view.id}:${this.budget}`;
        // The verified material pack comes first: its rules place the trees,
        // which are placed on the CPU (a stable lattice) so their instance
        // buffers are counted in the same GPU reservation.
        mat = await this._acquireMaterial(view, { baseUrl, signal, owner: materialOwner });
        if (stale()) throw new RangeAssetError('stale', `stale ${view.id}`);
        const rules = inlandMaterialRules(view, { ...mat.pack.manifest.rules, ...(view.materialRules || {}) });
        const riverErrors = (view.rivers || []).flatMap(r => riverChannelErrors(r));
        if (riverErrors.length) throw new RangeAssetError('manifest', `${view.id}: ${riverErrors.join('; ')}`);
        const waterCheck = validateWaterRules(rules);
        if (!waterCheck.ok) throw new RangeAssetError('manifest', `material rules rejected for ${view.id}: ${waterCheck.errors.join('; ')}`);
        // A package that also ships ground only its shot tour sees
        // (RailDraw.js) draws both cameras only for a view given its tour's
        // footprint, on a device that can hold both. Otherwise the view is
        // prepared for its rail alone: the rail's own tiles, trees and water,
        // at what the rail's package without a tour costs.
        let data = cpu.data, railOnly = null;
        if (!view.tour && (cpu.railOnly || tourGround(cpu.data))) {
          const refused = this._railOnlyViews?.get(view.id);
          railOnly = !view.cameraPaths?.some((line) => line?.length) ? 'no shot tour'
            : cpu.railOnly ? 'its terrain is loaded for its rail'
              : refused?.generation === generation ? 'its tour did not fit this device'
                : !this._tourRoom(view, cpu, rules, est, [cpu.key, mat.key], refused?.needBytes) ? 'its tour does not fit this device' : null;
          if (railOnly) {
            this._keepRailGround(cpu);
            data = cpu.railOnly ? cpu.data : railGroundData(cpu.data);
            est = { ...est, ...terrainMeshEstimate(data, this.budget) };
            view = { ...view };
            delete view.cameraPaths;
          }
        }
        // Placement yields to the event loop as it goes: a view prepared
        // during playback must not freeze frames while its forest is laid.
        let rawWindow = null;
        // Each camera mode's water (RailDraw.js): the rail's from its own
        // ground, a shot tour's from every tile it draws. The opening's
        // summit focus keeps the rail's, whichever camera plays.
        const waterFor = (tour) => {
          const waterLevelM = view.riverPolicy?.terrainWater === 'mapped-only' ? null : waterLevel(data, { tour });
          return { waterLevelM, mirrorLevelM: mirrorLevelFor(data, waterLevelM, { tour }), heightRange: terrainHeightRange(cpu.manifest, { tour }) };
        };
        const modeWater = { rail: waterFor(false) };
        modeWater.tour = !view.tour && tourGround(data) ? waterFor(true) : modeWater.rail;
        const { waterLevelM, mirrorLevelM } = modeWater.rail;
        const windowOptions = { budget: this.budget, heightPx: this.budget === 'mobile' ? 720 : 1080,
          coverage: terrainWindowCoverage(opts.scenicViewport), coverageRevision: 0,
          pixelHeightPx: (this.pixelated ?? opts.pixelated) && !view.glacier ? (this.pixelHeightPx ?? opts.pixelHeightPx ?? null) : null,
          mirrorLevelM,
          // A mapped tour's windows are planned ahead and cached, and a
          // re-analysis can move the song's rise: plan every window for the
          // lowest the land is ever drawn (LandRise.js), so no plan depends
          // on which score was current when it was made.
          riseSink: 1 - LAND_RISE_START,
          riseBaseM: landRiseBase({ data, modeWater }),
          protectedTileIds: view.tour ? tourSummitTiles(cpu.data, opts.tourData?.points) : [] };
        windowOptions.pixelProtectedTileIds = terrainPixelProtection(data, windowOptions.protectedTileIds);
        const buildOwner = { view, data, rules, windowOptions, cpuKey: cpu.key, gpuKey, materialKey: mat.key };
        if (view.tour) {
          workerKey = `range:tour-worker:${view.id}`;
          const tourBackings = new Set(['eye', 'target', 'fov', 'meta'].map(k => view.tour[k]?.buffer).filter(Boolean));
          const workerControlBytes = 1024 ** 2 + [...tourBackings].reduce((n, b) => n + b.byteLength, 0);
          const workerBytes = (typeof SharedArrayBuffer === 'undefined' ? terrainLaneBytes(cpu.data) : 0) + workerControlBytes;
          workerReservation = this.residency?.reserve({ key: workerKey, bytes: workerBytes,
            owner: 'range-tour-worker', generation: 0, evictable: false, protect: [cpu.key, mat.key] });
          if (this.residency && !workerReservation) throw new RangeAssetError('budget', 'No room for tour window worker');
          const shared = await shareTerrainLanes(cpu.data, { residency: this.residency, protect: [cpu.key, mat.key], signal, isCurrent: () => !stale() });
          if (stale()) throw new RangeAssetError('stale', `stale ${view.id}`);
          if (shared) this.residency?.shrink(workerKey, workerControlBytes);
          buildOwner.workerKey = workerKey;
          buildEntry = this._admitTerrainBuild(buildOwner, 0);
          windowReservation = buildEntry.reservation;
          windowWorker = new TerrainWindowWorker({ data: cpu.data, tour: view.tour, view, rules, seed: hashSeed(view.terrainSourceId || view.id) });
          if (workerReservation && !this.residency.commit(workerReservation, windowWorker, w => w.dispose())) throw new RangeAssetError('stale', 'Tour worker cancelled');
          rawWindow = await windowWorker.build(0, windowOptions, buildEntry.plan);
        } else {
          try { buildEntry = this._admitTerrainBuild(buildOwner); } catch (err) {
            // Its retry this song is prepared for its rail alone.
            if (err?.reason === 'budget' && tourGround(data)) this._refuseTour(view.id, generation);
            throw err;
          }
        }
        const placed = rawWindow?.placed || await placeForestAsync(data, view, rules, {
          seed: hashSeed(view.terrainSourceId || view.id), signal, budget: this.budget });
        if (stale()) throw new RangeAssetError('stale', `stale ${view.id}`);
        if (!rawWindow) this._retireForestPlacement(buildOwner, buildEntry, placed);
        // CPU arrays stay on BufferAttributes after upload; charge both copies.
        // Instances plus the near conifer assets their batches build.
        const forestBytes = placed.count * 7 * 4 + forestAssetBytes() + FOREST_DETAIL_BYTES;
        // The surface build holds heights, spacing and RGBA (9 B/px).
        // Its temporary lanes retire before receiver construction (RGBA +
        // mask, 5 B/px). Upload drops both CPU texture copies; the view owns
        // the GPU textures, while this build peak is charged as scratch.
        const textureStride = view.tour ? (this.budget === 'mobile' ? 4 : 2) : staticSurfaceStride(data);
        const gridPx = surfacePixels(data.grid, textureStride);
        // A package with tour ground keeps a second set of hints, sun
        // horizon and land hierarchy: the rail's, baked without that ground.
        const twoModes = !view.tour && tourGround(data), modes = twoModes ? 2 : 1;
        const railData = twoModes ? railGroundData(data) : data;
        const featureBudgetBytes = modes * 2 * 3 * 768 * 6 * 4;
        // Baked horizon for terrain sun visibility (not for tour windows,
        // whose terrain streams; they keep the unshadowed key).
        const horizonOptions = { maxSize: this.budget === 'mobile' ? 192 : 256 };
        const horizonCost = view.tour || !cpu.data?.grid ? 0 : modes * horizonBytes(cpu.data.grid, horizonOptions);
        // Land dance (docs/landscape-dance.md, on by default): the ridge/
        // drainage hierarchy texture, static views only for now.
        const hierarchySamples = HIERARCHY_MAX_SAMPLES[this.budget === 'mobile' ? 'mobile' : 'desktop'];
        const hierarchyCost = view.tour || !cpu.data?.grid || !requestedLandDance() ? 0 : modes * hierarchySamples * hierarchySamples * 4;
        const baseBytes = view.tour ? Math.ceil(gridPx * (4 * 4 / 3 + 1)) + riverBankTextureBytes(data.riverBankAtlas) + featureBudgetBytes + riseGroundBytes() + MIST_FLOW_MAX_SAMPLES ** 2 * 8
          : staticViewBytes(data, est, placed.count, { budget: this.budget, landDance: requestedLandDance() });
        // A static view's build entry still holds its forest construction
        // allowance, which createForest uses only after the surface scratch
        // is freed. The surface borrows it and is charged only beyond it, so
        // two working peaks that never coexist are not counted together.
        const scratchBytes = Math.max(0, gridPx * SURFACE_BUILD_BYTES_PER_PIXEL - (buildEntry?.idleBytes || 0));
        const materialFeatureAdmission = this._admitMaterialFeatures(data.grid, baseBytes, scratchBytes);
        let bytes = baseBytes + materialFeatureAdmission.extraBytes;
        // Both cameras, at the trees placed: the GPU reservation and the
        // surface build beside the kept records, or the rail alone this song.
        let placedNeed = (buildEntry?.bytes || 0) + bytes + scratchBytes;
        if (twoModes && this.residency && !this.residency.canFit(bytes + scratchBytes, [cpu.key, mat.key])) {
          this._refuseTour(view.id, generation, placedNeed);
          throw new RangeAssetError('budget', `no room for both cameras of ${view.id}`);
        }
        // The tour forest windows' layer (TourForest.js) rides in the same
        // entry when it fits beside both cameras, with mobile's headroom;
        // without room the view keeps the static tour forest. It is
        // optional, as a mirror is: it fits in free room or is not built,
        // never evicting what another view's rail holds (a mirror, the
        // water canvases), so the room it is refused is today's reservation.
        const tourBytes = twoModes && this.tourForest && placed.railCount ? tourForestBytes(placed) : 0;
        const resident = [...(this.residency?.entries.keys() || [])];
        let tourLayer = tourBytes > 0 && (!this.residency
          || this.residency.canFit(bytes + scratchBytes + (this.budget === 'mobile' ? 2 : 1) * tourBytes, resident));
        res = null;
        if (this.residency && tourLayer) res = this.residency.reserve({ key: gpuKey, bytes: bytes + tourBytes, owner: 'range-terrain-gpu', generation, protect: resident }) || null;
        if (this.residency && !res) {
          tourLayer = false;
          res = this.residency.reserve({ key: gpuKey, bytes, owner: 'range-terrain-gpu', generation }) || null;
        }
        if (this.residency && !res) {
          // Its retry this song is prepared for its rail alone.
          if (twoModes) this._refuseTour(view.id, generation, placedNeed);
          throw new RangeAssetError('budget', `no GPU room for ${view.id}`);
        }
        if (rawWindow) {
          const windowBytes = 2 * (Object.values(rawWindow.built.bands).reduce((n, b) => n + b.positions.byteLength + b.indices.byteLength + b.fringe.byteLength, 0) + forestBytes) + forestSpanBytes(placed.count);
          if (windowBytes > buildEntry.bytes) throw new RangeAssetError('budget', 'Initial window exceeded admitted build bound');
          buildEntry.retainedBytes = windowBytes;
        }
        geos = createBandGeometries(THREE, data, { budget: this.budget, railSplit: !view.tour, ...(rawWindow ? { built: rawWindow.built } : {}) });
        // Keep lakes and their reflections, but do not add flowing river
        // surfaces to the landscape.
        const riverStats = { triangles: 0, fringeTriangles: 0, bytes: 0 };
        await yieldToMain();
        if (stale()) throw new RangeAssetError('stale', `stale ${view.id}`);
        const mappedWaterOnly = view.riverPolicy?.terrainWater === 'mapped-only';
        const scratchKey = `range:surface-scratch:${view.id}`;
        const reserveScratch = () => this.residency?.reserve({ key: scratchKey, bytes: scratchBytes, owner: 'range-scratch', generation }) || null;
        let scratch = reserveScratch();
        if (this.residency && !scratch && materialFeatureAdmission.extraBytes > 0) {
          // Room may have gone during the yield. Retire the unbuilt cache
          // before any other optional layer or the terrain loses its room.
          const extra = materialFeatureAdmission.extraBytes, entry = this.residency.entries.get(res.key);
          if (entry?.id !== res.id || !this.residency.shrinkReservation(res, entry.bytes - extra)) {
            throw new RangeAssetError('stale', `material feature reservation retired for ${view.id}`);
          }
          bytes -= extra;
          placedNeed -= extra;
          materialFeatureAdmission.plan = null;
          materialFeatureAdmission.extraBytes = 0;
          Object.assign(materialFeatureAdmission.status, { selected: 'reference', reason: 'budget-after-yield', bytes: 0 });
          scratch = reserveScratch();
        }
        if (this.residency && !scratch && tourLayer && this.residency.shrinkReservation(res, bytes)) {
          // The unbuilt tour layer goes next, then today's tour, then the
          // rail alone.
          tourLayer = false;
          scratch = reserveScratch();
        }
        if (this.residency && !scratch) {
          if (twoModes) this._refuseTour(view.id, generation, placedNeed);
          throw new RangeAssetError('budget', `no room to build ${view.id} surface`);
        }
        try {
          const checkCurrent = () => { if (stale()) throw new RangeAssetError('stale', `stale ${view.id}`); };
          surface = await createSurfaceTextureAsync(THREE, data, { stride: textureStride, signal, checkCurrent });
          // Read the wet texels before the upload drops the CPU copy. Tour
          // windows stream geometry after this surface has left the CPU:
          // they keep the whole water draw.
          if (!view.tour) waterSubsets = await this._buildWaterSubsets(THREE, data, surface, geos, {
            mappedOnly: mappedWaterOnly, stale: () => stale() || signal?.aborted });
          this.renderer?.initTexture?.(surface.texture);
          this.renderer?.initTexture?.(surface.receiverTexture);
          if (surface.bankDistance) this.renderer?.initTexture?.(surface.bankDistance);
          if (surface.bankPages) this.renderer?.initTexture?.(surface.bankPages);
          // Reuse the surface build allowance; extra hydrology scratch is
          // optional and cannot evict an active view to make fog fit.
          const flowScratchKey = `range:mist-scratch:${view.id}`;
          const extraFlowBytes = Math.max(0, 2 * 1024 * 1024 - scratchBytes);
          const flowScratch = extraFlowBytes && this.residency ? this.residency.reserve({ key: flowScratchKey,
            bytes: extraFlowBytes, owner: 'range-scratch', generation,
            protect: [...this.residency.entries.keys()] }) : null;
          try {
            if (!this.residency || !extraFlowBytes || flowScratch) {
              const flowOf = async source => {
                const field = await buildMistFlowAsync(source, { signal });
                if (stale()) throw new RangeAssetError('stale', `stale ${view.id}`);
                const flow = createMistFlowTexture(THREE, field);
                this.renderer?.initTexture?.(flow.texture);
                return flow;
              };
              mistFlow = await flowOf(railData);
              if (twoModes) tourMistFlow = await flowOf(data);
            }
          } catch (err) {
            mistFlow?.texture?.dispose(); tourMistFlow?.texture?.dispose();
            mistFlow = tourMistFlow = null;
            if (err instanceof RangeAssetError || signal?.aborted) throw err;
            console.warn(`[range v2] ${view.id}: mist drainage unavailable; using drifting low banks`, err);
          } finally { if (flowScratch) this.residency.release(flowScratchKey); }
        } finally { if (scratch) this.residency.release(scratchKey); }
        await yieldToMain();
        const base = terrainUniforms(THREE, data, surface);
        const uniforms = sceneUniforms(THREE, base);
        applyMaterial(uniforms, mat.pack, mat.textures, rules);
        slotRise = createSlotRise(THREE, view, data, uniforms);
        if (slotRise) this.renderer?.initTexture?.(slotRise.texture);
        const featureBuildBytes = materialFeatureAdmission.extraBytes;
        materialFeatureCache = this._buildMaterialFeatures(materialFeatureAdmission, res, uniforms,
          () => { if (stale()) throw new RangeAssetError('stale', `stale ${view.id}`); });
        bytes -= featureBuildBytes - materialFeatureAdmission.extraBytes;
        if (!view.tour) {
          // A fixed small field covers both admitted static camera modes.
          // Streaming tours retain their window-owned forest/ground coverage.
          const field = await buildOpeningCoverageAsync(data, view, { signal,
            checkCurrent: () => { if (stale()) throw new RangeAssetError('stale', `stale ${view.id}`); } });
          if (stale()) throw new RangeAssetError('stale', `stale ${view.id}`);
          openingCoverage = createOpeningCoverage(THREE, field);
          uniforms.uOpeningCoverage.value = openingCoverage.texture;
          this.renderer?.initTexture?.(openingCoverage.texture);
        }
        // This bounded inferred backdrop and its build scratch were admitted
        // above with the view. It never participates in source terrain depth.
        // A composed stage ships every tile and has no ground below its lake:
        // the backdrop would only draw a construction-sea plain past the
        // stage's far edge, a tan band on the horizon until the rise ends.
        riseGround = view.songRange ? null : new RiseGround(THREE, data, uniforms);
        uniforms.uDebugMask.value = this.debugMask || 0;
        // The rail's own bakes read its ground alone: tour-only ridges never
        // shade it or steer its land (RailDraw.js). The tour reads it all.
        if (horizonCost) {
          // Optional light: a failed bake leaves the key unshadowed, never
          // the view on legacy scenery.
          try {
            const bakeOf = async (data) => {
              const bake = await bakeHorizonAsync(data, { ...horizonOptions, signal });
              if (stale()) throw new RangeAssetError('stale', `stale ${view.id}`);
              return Object.assign(createHorizonTexture(THREE, bake), { size: [bake.width, bake.height] });
            };
            horizon = await bakeOf(railData);
            if (twoModes) tourHorizon = await bakeOf(data);
            uniforms.uHorizon.value = horizon.texture;
            uniforms.uHorizonSize.value.set(...horizon.size);
          } catch (err) {
            if (err instanceof RangeAssetError || signal?.aborted) throw err;
            horizon?.texture?.dispose(); tourHorizon?.texture?.dispose();
            horizon = tourHorizon = null;
            uniforms.uHorizon.value = null; uniforms.uHorizonSize.value.set(0, 0);
            console.warn(`[range v2] ${view.id}: horizon bake failed; direct light unshadowed`, err);
          }
        }
        if (hierarchyCost) {
          // Optional motion: a failed build leaves the land on its swell.
          try {
            const buildOf = async (data) => {
              const built = await buildTerrainHierarchyAsync(hierarchyLattice(data, { maxSamples: hierarchySamples }), { signal });
              if (stale()) throw new RangeAssetError('stale', `stale ${view.id}`);
              const out = createHierarchyTexture(THREE, built);
              out.stats = built.stats;
              this.renderer?.initTexture?.(out.texture);
              return out;
            };
            hierarchy = await buildOf(railData);
            if (twoModes) tourHierarchy = await buildOf(data);
            uniforms.uLandHierarchy.value = hierarchy.texture;
          } catch (err) {
            if (err instanceof RangeAssetError || signal?.aborted) throw err;
            hierarchy?.texture?.dispose(); tourHierarchy?.texture?.dispose();
            hierarchy = tourHierarchy = null;
            uniforms.uLandHierarchy.value = null;
            console.warn(`[range v2] ${view.id}: land hierarchy failed; land keeps its swell`, err);
          }
        }
        material = createSceneMaterial(THREE, uniforms, { forestDebug: this.forestDebug, budget: this.budget,
          deformationGradient: this.deformationGradient,
          materialFeatures: materialFeatureCache ? 'warp' : 'reference',
          canopySummary: this.canopySummary,
          pixelated: this.pixelated ?? opts.pixelated ?? false,
          freePixelMotion: this.freePixelMotion,
          mappedWaterOnly, inlandRiver: data.manifest.hydrology?.riverFlow === INLAND_RIVER_FLOW,
          inlandBankCells: data.riverBankAtlas?.coreSize,
          terrainShading: terrainShadingForView(this.terrainShading, view.id) });
        withSlotRise(material, slotRise);
        if (Object.keys(riverGeometries).length) {
          riverMaterial = createSceneMaterial(THREE, uniforms, { budget: this.budget, riverSurface: true,
            deformationGradient: this.deformationGradient,
            materialFeatures: materialFeatureCache ? 'warp' : 'reference',
            canopySummary: this.canopySummary,
            pixelated: this.pixelated ?? opts.pixelated ?? false });
          riverMaterial.depthFunc = THREE.LessEqualDepth;
          riverMaterial.depthWrite = false;
          withSlotRise(riverMaterial, slotRise);
        }
        featureMaterial = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms,
          vertexShader: SCENE_VERT, fragmentShader: FEATURE_FRAG, transparent: true,
          depthTest: true, depthWrite: false, depthFunc: THREE.LessEqualDepth });
        withSlotRise(featureMaterial, slotRise);
        depthMaterial = withSlotRise(createDepthMaterial(THREE, uniforms), slotRise);
        if (riverMaterial) riverDepthMaterial = withSlotRise(createDepthMaterial(THREE, uniforms, { riverSurface: true }), slotRise);
        // The same pre-pass with each band's ownership colour (edge policy).
        ownershipMaterials = this._createOwnershipMaterials(uniforms, this.pixelated ?? opts.pixelated ?? false, false, SCENE_VERT, slotRise);
        if (riverMaterial) riverOwnershipMaterials = this._createOwnershipMaterials(uniforms, this.pixelated ?? opts.pixelated ?? false, true, SCENE_VERT, slotRise);
        await yieldToMain();
        if (stale()) throw new RangeAssetError('stale', `stale ${view.id}`);
        const meshes = {}, depthMeshes = {}, scenes = {};
        const depthScene = new THREE.Scene();
        // Band meshes hold [material]: the chunk culling draws their
        // geometry's groups (TerrainChunks.js); three.js culls nothing.
        for (const band of BANDS) {
          meshes[band] = new THREE.Mesh(geos.geometries[band], [material]);
          meshes[band].frustumCulled = false;
          scenes[band] = new THREE.Scene();
          scenes[band].add(meshes[band]);
          const featureOptions = { signal, checkCurrent: () => { if (stale()) throw new RangeAssetError('stale', `stale ${view.id}`); } };
          const bandIndex = geos.geometries[band].index.array, bandPositions = geos.geometries[band].attributes.position.array;
          const { terrainRanges: ranges, terrainOrder: order } = geos.geometries[band].userData;
          const fg = new THREE.BufferGeometry();
          let hints;
          if (!ranges) hints = await terrainFeatureSegmentsAsync(bandPositions, bandIndex, featureOptions);
          else {
            // Each mode's hints are sampled from what that mode draws, tile
            // by tile in package order as a build of that mode alone would
            // (the sampler keeps an order-dependent reservoir): the rail's
            // first, then the tour's (vertex ranges, unindexed).
            const rail = await terrainFeatureSegmentsAsync(bandPositions, bandIndex, { ...featureOptions, pieces: order.rail });
            const tour = await terrainFeatureSegmentsAsync(bandPositions, bandIndex, { ...featureOptions, pieces: order.tour });
            hints = new Float32Array(rail.length + tour.length);
            hints.set(rail); hints.set(tour, rail.length);
            fg.userData.terrainRanges = { rail: [0, rail.length / 3], tour: [rail.length / 3, tour.length / 3] };
          }
          fg.setAttribute('position', new THREE.BufferAttribute(hints, 3));
          if (ranges) { setTerrainDrawMode(fg, 'rail'); modeGeometries.push(fg); }
          featureGeometries[band] = fg;
          const ink = new THREE.LineSegments(fg, featureMaterial);
          ink.frustumCulled = false; ink.renderOrder = 2; ink.layers.set(3);
          scenes[band].add(ink);
          depthMeshes[band] = new THREE.Mesh(geos.geometries[band], [depthMaterial]);
          depthMeshes[band].frustumCulled = false;
          depthScene.add(depthMeshes[band]);
          if (riverGeometries[band]) {
            const river = new THREE.Mesh(riverGeometries[band], riverMaterial);
            river.frustumCulled = false;
            scenes[band].add(river);
            const depth = new THREE.Mesh(riverGeometries[band], riverDepthMaterial);
            depth.frustumCulled = false;
            riverDepthMeshes[band] = depth;
            depthScene.add(depth);
          }
        }
        // Seam fill: a nearer band's tiles that border a farther band also
        // draw in that farther pass (against the same depth pre-pass, so
        // only where they are the visible surface). The nearer pass covers
        // them; along the seam, where neither pass owned a pixel outright,
        // the farther partition is already the same ground instead of sky.
        // During travel a side draws its nearer bands only in some columns,
        // so there the fill draws from its own scene under the same scissor.
        const fringeMeshes = [], fringeTravel = [];
        for (let b = 1; b < BANDS.length; b++) {
          const g = geos.fringes?.[BANDS[b]];
          if (!g) continue;
          const fm = new THREE.Mesh(g, [material]);
          fm.frustumCulled = false;
          scenes[BANDS[b - 1]].add(fm);
          fringeMeshes.push(fm);
          const travel = new THREE.Mesh(g, [material]);
          travel.frustumCulled = false;
          const scene = new THREE.Scene();
          scene.add(travel);
          fringeTravel.push({ band: BANDS[b], pass: BANDS[b - 1], scene });
        }
        this._attachRiverFringes(riverFringeGeometries, riverMaterial, scenes, fringeMeshes, fringeTravel);
        material.depthFunc = THREE.LessEqualDepth;
        material.depthWrite = false;
        forest = createForest(THREE, placed, uniforms, { forestDebug: this.forestDebug, slotRise: !!slotRise,
          tour: tourLayer ? { seed: hashSeed(view.terrainSourceId || view.id) } : null });
        if (!view.tour) {
          // Every geometry already draws the rail (createBandGeometries,
          // _buildWaterSubsets, createForest); setCameraTour switches them.
          for (const g of [...Object.values(geos.geometries), ...Object.values(geos.fringes), ...(waterSubsets?.values() || [])]) {
            if (g.userData.terrainRanges) modeGeometries.push(g);
          }
          modeGeometries.push(...forest.modeGeometries);
        }
        if (resolveRangeComposition(view)?.foreground === 'ledge') stageGL = new RockStageGL(THREE, { textures: mat.textures, palette: mat.pack.manifest.palette, rules });
        for (const band of BANDS) for (const m of forest.byBand[band]) scenes[band].add(m);
        for (const d of forest.depth) depthScene.add(d);
        // The tour layer's objects, hidden until the view draws its tour.
        if (forest.tour) {
          for (const band of BANDS) for (const m of forest.tour.byBand[band]) scenes[band].add(m);
          for (const d of forest.tour.depth) depthScene.add(d);
        }
        // The summit the opening camera keeps framed while the range rises
        // (BuildFocus.js), read from what the rail sees.
        const focus = view.songRange?.plan?.inland
          ? { focusM: view.songprintComposition?.principal?.pointM ?? null, landmarks: view.songprintLandmarks ?? [] }
          : buildRailFocus(data, view, { waterLevelM, withSongprint: opts.withSongprint });
        // Per-band depth scenes for travel frames, where a side's nearer
        // bands are drawn only in some columns (same geometry and material;
        // a mesh has one parent, so these are separate mesh objects).
        const depthScenes = {};
        for (const band of BANDS) {
          depthScenes[band] = new THREE.Scene();
          const dm = new THREE.Mesh(geos.geometries[band], [depthMaterial]);
          dm.frustumCulled = false;
          depthScenes[band].add(dm);
          if (riverGeometries[band]) {
            const riverDepth = new THREE.Mesh(riverGeometries[band], riverDepthMaterial);
            riverDepth.frustumCulled = false;
            depthScenes[band].add(riverDepth);
          }
          for (const d of forest.depthByBand?.[band] || []) depthScenes[band].add(d);
          for (const d of forest.tour?.depthByBand[band] || []) depthScenes[band].add(d);
        }
        // Every scene that draws the bands culls their off-screen tiles for
        // each render's own camera and scissor, lifted by this frame's
        // largest vertical displacement (TerrainChunks.js), and skips the
        // mesh-tree batches none of whose trees it can see (ForestCulling.js).
        const lift = () => liftBounds(uniforms);
        for (const scene of [...Object.values(scenes), depthScene, ...Object.values(depthScenes), ...fringeTravel.map(f => f.scene)]) {
          attachTerrainCulling(scene, lift, this.terrainCull);
          attachForestCulling(scene, this.forestCull);
        }
        // Three's compile() creates programs but does not reject a failed
        // link. Check before publishing: otherwise trees draw over empty
        // terrain, while presentation incorrectly suppresses its fallback.
        // Every band (a band's trees may be absent from the far scene) and
        // the rock stage.
        const gl = this.renderer.getContext();
        const targets = [...BANDS.map(band => [scenes[band]]), [depthScene],
          ...(riseGround ? [[riseGround.scene]] : [])];
        if (stageGL) targets.push([stageGL.scene, stageGL.camera]);
        const programs = new Set();
        // The ownership twins of the depth pre-pass link too (swapped in only
        // for multisampled pre-passes; a failed link must not appear later).
        if (ownershipMaterials) {
          const ownershipScene = new THREE.Scene();
          for (const band of BANDS) {
            const om = new THREE.Mesh(geos.geometries[band], [ownershipMaterials[band]]);
            om.frustumCulled = false; ownershipScene.add(om);
            if (riverGeometries[band]) {
              const riverOwner = new THREE.Mesh(riverGeometries[band], riverOwnershipMaterials[band]);
              riverOwner.frustumCulled = false; ownershipScene.add(riverOwner);
            }
          }
          targets.push([ownershipScene]);
        }
        // The tour layer is hidden on the rail: compile() skips hidden
        // objects, so it is shown for the check.
        forest.tour?.setCompileVisible(true);
        try {
          for (const [scene, camera = this.camera, target = null] of targets) {
            for (const m of this.renderer.compile(scene, camera, target)) {
              // Link all variants before polling, so driver work can overlap.
              for (const linked of this.renderer.properties.get(m).programs.values()) programs.add(linked.program);
            }
          }
        } finally {
          forest.tour?.setCompileVisible(false);
        }
        // LINK_STATUS forces a synchronous wait on drivers which are still
        // translating GLSL. KHR lets playback continue until linking ends.
        const parallel = gl.getExtension?.('KHR_parallel_shader_compile');
        for (const program of programs) {
          if (parallel) {
            while (!gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) {
              if (gl.isContextLost()) throw new RangeAssetError('context-lost', 'GPU context lost during shader preparation');
              if (stale()) throw new RangeAssetError('stale', 'Scene superseded during shader preparation');
              await yieldToMain();
            }
          }
          if (gl.getProgramParameter(program, gl.LINK_STATUS)) continue;
          if (gl.isContextLost()) throw new RangeAssetError('context-lost', 'GPU context lost during shader preparation');
          throw new RangeAssetError('shader', view.id + ': ' + shaderFailureLog(gl, program));
        }
        if (stale()) throw new RangeAssetError('stale', 'Scene superseded during shader preparation');
        const prepared = {
          view, generation, manifest: cpu.manifest, data, railOnly, identity: cpu.identity, tourCpuKey: opts.tourCpuKey,
          slotRise, surface, uniforms, material, materialFeatureCache, materialFeatureStatus: materialFeatureAdmission.status, depthMaterial, ownershipMaterials, horizon, hierarchy, tourHorizon, tourHierarchy, mistFlow, tourMistFlow, riseGround, openingCoverage, depthBandMeshes: depthMeshes, geometries: geos.geometries, fringes: geos.fringes, fringeMeshes, fringeTravel, scenes, depthScene, depthScenes,
          riverMaterial, riverDepthMaterial, riverOwnershipMaterials, riverGeometries, riverFringeGeometries, riverDepthMeshes, riverStats,
          forest, stageGL, featureGeometries, featureMaterial, modeGeometries, terrainMode: view.tour ? null : 'rail', modeWater,
          stats: { ...geos.stats, trees: forest.counts, featureBytes: featureBudgetBytes }, gpuKey, cpuKey: cpu.key, cpuOwner,
          waterSubsets, rules, waterLevelM, mirrorLevelM, materialKey: mat.key, materialOwner, buildFocusM: focus.focusM, songprintLandmarks: focus.landmarks,
          tourSchedule: forest.tour ? new TourForestSchedule(forest.tour.index, { horizontal: true }) : null,
        };
        if (forest.tour) {
          // Mutated in place by _updateTourForest and _setTerrainMode.
          prepared.tourForestStats = { bytes: forest.tour.bytes, trees: forest.tour.index.count, window: null, active: false,
            refills: 0, guardFails: 0, syncComputes: 0, maxComputeMs: 0 };
          prepared.stats.tourForest = prepared.tourForestStats;
        } else if (twoModes) prepared.stats.tourForest = 'static: no room or off';
        if (windowWorker) {
          prepared.windowWorker = windowWorker;
          this.residency?.retag(workerKey, generation);
          prepared.workerKey = workerKey;
          prepared.workerReservation = workerReservation;
          prepared.windowOptions = windowOptions;
          prepared.windowPlans = buildOwner.windowPlans;
          initialWindow = this._tourWindowResource(prepared, 0, geos, forest, windowReservation?.key, false, windowReservation);
          initialWindow.detail = rawWindow.plan;
          rawWindow.placed = null;
          this.residency?.shrink(buildEntry.key, buildEntry.retainedBytes);
          if (windowReservation && !this.residency.commit(windowReservation, initialWindow, w => w.destroy())) throw new RangeAssetError('stale', 'Initial window cancelled');
          if (windowReservation) {
            this.residency.retag(buildEntry.key, generation);
            this.residency.entries.get(buildEntry.key).evictable = true;
          }
          prepared.windowCache = new TourWindowCache({ build: index => this._buildTourWindow(prepared, index),
            canRetry: index => this._canRetryTerrainBuild(prepared, index), isDisplayed: window => window === prepared.activeWindow });
          prepared.windowCache.resident.set(0, initialWindow);
          prepared.windowIndex = 0;
          prepared.activeWindow = initialWindow;
        }
        if (stale()) throw new RangeAssetError('stale', `stale ${view.id}`);
        // Eviction (or any release) of the GPU entry also retires the view
        // from the cache, so no frame can draw disposed resources.
        if (res && !this.residency.commit(res, prepared, (p) => this._retire(view.id, p))) {
          throw new RangeAssetError('stale', `generation ${generation} cancelled during ${view.id}`);
        }
        this.prepared.set(view.id, prepared);
        published = true;
        if (!view.tour) this.residency?.releaseReservation(buildEntry?.reservation);
        return prepared;
      } catch (err) {
        if (!published) {
          if (workerReservation) this.residency?.releaseReservation(workerReservation);
          if (!this.residency) windowWorker?.dispose();
          if (res) this.residency.releaseReservation(res);
          if (mat) this._releaseMaterial(view.id, materialOwner);
          // The decoded terrain is only worth its ledger charge to a view
          // that publishes.
          cpuOwner.release?.();
          if (!initialWindow) forest?.dispose();
          riseGround?.dispose();
          slotRise?.texture.dispose();
          openingCoverage?.dispose();
          stageGL?.dispose();
          material?.dispose();
          materialFeatureCache?.dispose();
          riverMaterial?.dispose();
          riverDepthMaterial?.dispose();
          for (const m of Object.values(riverOwnershipMaterials || {})) m.dispose();
          for (const g of Object.values(riverGeometries)) g.dispose();
          for (const g of Object.values(riverFringeGeometries)) g.dispose();
          depthMaterial?.dispose();
          for (const m of Object.values(ownershipMaterials || {})) m.dispose();
          for (const t of [horizon, hierarchy, tourHorizon, tourHierarchy, mistFlow, tourMistFlow]) t?.texture?.dispose();
          featureMaterial?.dispose();
          for (const g of Object.values(featureGeometries)) g.dispose();
          for (const g of waterSubsets?.values() || []) g.dispose();
          surface?.texture?.dispose();
          surface?.receiverTexture?.dispose();
          surface?.bankDistance?.dispose();
          surface?.bankPages?.dispose();
          if (!initialWindow) for (const g of Object.values(geos?.geometries || {})) g.dispose();
          if (!initialWindow) for (const g of Object.values(geos?.fringes || {})) g.dispose();
          this.residency?.releaseReservation(buildEntry?.reservation);
        }
        throw err;
      } finally {
        signal?.removeEventListener('abort', abortPreparation);
      }
    })();
    this.pending.set(view.id, { generation, job });
    // Wall time from request to settlement, per view (cold-load evidence).
    const startedMs = performance.now();
    job.then(p => { (this.prepareLog ||= {})[view.id] = { ms: performance.now() - startedMs, compiled: p?.compiled?.representation ?? null }; }, () => {});
    job.finally(() => { if (this.pending.get(view.id)?.job === job) this.pending.delete(view.id); }).catch(() => {});
    return job;
  }

  /** The compiled-terrain experiment's preparation of `view`, or null when
   *  the production renderer must draw it: not requested, unsupported, or a
   *  missing/invalid/incompatible pack or budget denial (each recorded in
   *  compiledTerrain.views, so a fallback never passes for the prototype). */
  async _prepareCompiled(view, opts, epoch) {
    const { mode, invalid } = this.compiledTerrain.request;
    if (mode === 'original') {
      if (invalid) this.compiledTerrain.views[view.id] = { requested: invalid, selected: 'original', reason: `unknown compiledTerrain value ${invalid}` };
      return null;
    }
    const note = (record) => { this.compiledTerrain.views[view.id] = { requested: mode, ...record }; };
    const unsupported = compiledViewUnsupported(view);
    if (unsupported) { note({ selected: 'original', reason: unsupported }); return null; }
    const { signal = null, generation = 0, isCurrent = () => true } = opts;
    const stale = () => {
      if (this.contextEpoch !== epoch) throw new RangeAssetError('context-lost', `GPU context changed while preparing ${view.id}`);
      return signal?.aborted || this.residency?.cancelled.has(generation) || !isCurrent(generation);
    };
    try {
      const prepared = await prepareCompiledView(this, view, mode, opts, { epoch, stale });
      this.prepared.set(view.id, prepared);
      note({ selected: mode, reason: null, manifestSha256: prepared.compiled.manifestSha256, payloadSha256: prepared.compiled.payloadSha256,
        compilerVersion: prepared.compiled.compilerVersion, chunks: prepared.compiled.stats.chunks, triangles: prepared.compiled.stats.triangles,
        vertices: prepared.compiled.stats.vertices, gpuBytes: prepared.compiled.gpuBytes, bytes: prepared.compiled.bytes, timings: prepared.compiled.timings });
      return prepared;
    } catch (err) {
      if (!(err instanceof RangeAssetError) || ['stale', 'aborted', 'context-lost'].includes(err.reason)) throw err;
      note({ selected: 'original', reason: `${err.reason}: ${err.message}` });
      console.warn(`[range v2] ${view.id}: compiled ${mode} unavailable, drawing the existing renderer (${err.reason}: ${err.message})`);
      return null;
    }
  }

  /** The view whose rail the camera follows: the pilot's declared test rail
   *  when ?compiledTerrainCamera= asks for it (in every renderer mode). */
  _cameraView(view) {
    const camera = this.compiledTerrain?.request.camera;
    if (!camera) return view;
    let v = this._cameraViews.get(view);
    if (!v) this._cameraViews.set(view, v = compiledCameraView(view, camera));
    return v;
  }

  /** A prepared view's GPU entry was released (evicted, cancelled or
   *  explicitly): drop it from the cache and free what it holds. */
  _retire(viewId, p) {
    if (this.shaftViews?.includes(viewId)) this.releaseShafts();
    if (this.prepared.get(viewId) === p) {
      this.prepared.delete(viewId);
      if (!p.cpuOwner && !this._cpuKeyInUse(p.cpuKey)) this.residency?.release(p.cpuKey);
      if (!p.materialOwner) this._releaseMaterial(viewId);
    }
    // Only this preparation's own hold: a replacement under the same view
    // id keeps its material.
    if (p.materialOwner) this._releaseMaterial(viewId, p.materialOwner);
    p.cpuOwner?.release?.();
    this._disposePrepared(p);
  }

  /** Depth pre-pass for one pass of a travel side: the pass's band and the
   *  farther ones across the whole width, each nearer band only inside its
   *  [x0, x1] columns (fractions of the width), or not at all. */
  _travelDepth(p, target, pass, bandColumns, { clear = true } = {}) {
    const r = this.renderer;
    const at = BANDS.indexOf(pass);
    const { width: W, height: H } = target;
    r.setRenderTarget(target);
    r.setClearColor(0x000000, 0);
    if (clear) r.clear(true, true, false);
    BANDS.forEach((band, i) => {
      if (i <= at) { r.render(p.depthScenes[band], this.camera); return; }
      const cols = bandColumns[band];
      if (!cols) return;
      const x0 = Math.max(0, Math.floor(cols[0] * W)), x1 = Math.min(W, Math.ceil(cols[1] * W));
      if (!(x1 > x0)) return;
      target.scissor.set(x0, 0, x1 - x0, H);
      target.scissorTest = true;
      r.setRenderTarget(target);
      r.render(p.depthScenes[band], this.camera);
      target.scissorTest = false;
      r.setRenderTarget(target);
    });
    this.stats.depthPasses++;
  }

  /** Channels need the same seam fill and scoped travel as the ground
   * below them: their depth pre-pass must not punch a hole in the fill. */
  _attachRiverFringes(geometries, material, scenes, meshes, travel) {
    for (let b = 1; b < BANDS.length; b++) {
      const band = BANDS[b], geometry = geometries[band];
      if (!geometry) continue;
      const mesh = new this.THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      scenes[BANDS[b - 1]].add(mesh);
      meshes.push(mesh);
      const scoped = travel.find(f => f.band === band && f.pass === BANDS[b - 1]);
      if (scoped) {
        const copy = new this.THREE.Mesh(geometry, material);
        copy.frustumCulled = false;
        scoped.scene.add(copy);
      }
    }
  }

  /** A travel side's seam fill for one pass: each nearer band's border
   *  tiles, inside that band's own columns only. */
  _travelFringe(p, target, pass, bandColumns) {
    const r = this.renderer;
    const { width: W, height: H } = target;
    for (const f of p.fringeTravel || []) {
      const cols = f.pass === pass && bandColumns[f.band];
      if (!cols) continue;
      const x0 = Math.max(0, Math.floor(cols[0] * W)), x1 = Math.min(W, Math.ceil(cols[1] * W));
      if (!(x1 > x0)) continue;
      target.scissor.set(x0, 0, x1 - x0, H);
      target.scissorTest = true;
      r.setRenderTarget(target);
      r.render(f.scene, this.camera);
      target.scissorTest = false;
      r.setRenderTarget(target);
    }
  }

  /** Keep what the current frame draws resident: its view's GPU, CPU and
   *  material entries and the two render targets. */
  pinView(viewIds, extraKeys = []) {
    if (!this.residency) return;
    const keys = ['range:render-target', 'range:ground-target', 'range:render-target-B', ...extraKeys];
    for (const id of [].concat(viewIds)) {
      const p = this.prepared.get(id);
      if (p) keys.push(p.gpuKey, p.cpuKey, p.materialKey, p.workerKey, p.tourCpuKey, p.activeWindow?.key);
    }
    this.residency.pin(keys);
  }

  /** One GPU copy per material pack, shared by the views that use it. Its
   *  declared footprint is reserved before any image is decoded, and views
   *  that ask for the same pack concurrently share one load.
   *
   *  Ownership: each consumer passes an `owner` token (a preparation). The
   *  token is recorded as a user and holds a ledger retention lease, so a
   *  pack a cached view still draws is never evicted under pressure. A
   *  cache hit must be the ledger's live resource; an entry the ledger
   *  released is gone from the cache, and its remaining users are retired
   *  rather than left drawing disposed textures. Cancelling one consumer
   *  never cancels the shared fetch for the others; the fetch aborts when
   *  no consumer is left, and a late completion of an abandoned load never
   *  replaces a newer one. */
  async _acquireMaterial(view, { baseUrl, signal, owner = null } = {}) {
    const url = new URL(view.materialManifestUrl, baseUrl).href;
    const token = owner || { viewId: view.id };
    // A finished load can be released by ledger pressure before this
    // continuation runs; look again, a bounded number of times.
    for (let attempt = 0; attempt < 3; attempt++) {
      if (signal?.aborted) throw new RangeAssetError('aborted', `material for ${view.id} aborted`);
      const hit = this._liveMaterial(url);
      if (hit) return this._adoptMaterial(hit, view.id, token);
      const load = this.materialLoads.get(url) || this._startMaterialLoad(url, view);
      const entry = await this._awaitMaterialLoad(load, signal, view.id);
      if (this._liveMaterial(url) === entry) return this._adoptMaterial(entry, view.id, token);
    }
    throw new RangeAssetError('budget', `material for ${view.id} was released while loading`);
  }

  /** The cached pack at `url`, only while the ledger still owns it. */
  _liveMaterial(url) {
    const entry = this.materials.get(url);
    if (!entry) return null;
    if (entry.dead || (this.residency && this.residency.get(entry.key) !== entry)) {
      this.materials.delete(url);
      return null;
    }
    return entry;
  }

  _adoptMaterial(entry, viewId, token) {
    if (!entry.users.has(token)) {
      entry.users.set(token, viewId);
      token.lease = this.residency?.retain(entry.key, token.holderKey) || null;
    }
    return entry;
  }

  _startMaterialLoad(url, view) {
    const controller = new AbortController();
    const load = { url, controller, consumers: 0, settled: false, closed: false, res: null };
    load.promise = (async () => {
      const pack = await loadMaterialPack(url, {
        signal: controller.signal, expectSha256: view.materialManifestSha256 || null,
        onManifest: (manifest) => {
          if (load.closed) throw new RangeAssetError('aborted', `material ${manifest.id} abandoned`);
          load.res = this.residency?.reserve({ key: `range:material:${manifest.id}`, bytes: materialGpuBytes(manifest), owner: 'range-material', generation: 0 }) || null;
          if (this.residency && !load.res) throw new RangeAssetError('budget', `no room for material ${manifest.id}`);
        },
      }).catch((err) => { if (load.res) this.residency.releaseReservation(load.res); throw err; });
      const textures = createMaterialTextures(this.THREE, pack);
      const entry = { url, pack, textures, key: `range:material:${pack.manifest.id}`, users: new Map(), reservation: load.res, dead: false };
      entry.dispose = () => {
        if (entry.dead) return;
        entry.dead = true;
        textures.dispose();
        for (const img of pack.images.values()) img.close?.();
        if (this.materials.get(url) === entry) this.materials.delete(url);
        // Released by the ledger (explicitly or by a cancellation) while
        // views still use it: those views go too, never drawing dead
        // textures. Each retirement is matched to its own preparation.
        for (const token of [...entry.users.keys()]) this._retireMaterialUser(entry, token);
      };
      if (load.closed) {
        if (load.res) this.residency.releaseReservation(load.res);
        entry.dispose();
        throw new RangeAssetError('aborted', `material ${pack.manifest.id} abandoned while loading`);
      }
      if (load.res && !this.residency.commit(load.res, entry, entry.dispose)) {
        throw new RangeAssetError('stale', `material ${pack.manifest.id} released while loading`);
      }
      this.materials.set(url, entry);
      return entry;
    })();
    load.promise.then(() => { load.settled = true; }, () => { load.settled = true; });
    this.materialLoads.set(url, load);
    load.promise.finally(() => { if (this.materialLoads.get(url) === load) this.materialLoads.delete(url); }).catch(() => {});
    return load;
  }

  /** One consumer's wait on a shared load. Its own abort rejects only this
   *  wait; the last consumer to leave an unfinished load abandons it. */
  _awaitMaterialLoad(load, signal, viewId) {
    if (signal?.aborted) return Promise.reject(new RangeAssetError('aborted', `material for ${viewId} aborted`));
    load.consumers++;
    let left = false;
    const leave = () => {
      if (left) return;
      left = true;
      load.consumers--;
      if (load.consumers === 0 && !load.settled) this._abandonMaterialLoad(load);
    };
    return new Promise((resolve, reject) => {
      const onAbort = () => { leave(); reject(new RangeAssetError('aborted', `material for ${viewId} aborted`)); };
      signal?.addEventListener?.('abort', onAbort, { once: true });
      load.promise.then(
        (entry) => { signal?.removeEventListener?.('abort', onAbort); leave(); resolve(entry); },
        (err) => { signal?.removeEventListener?.('abort', onAbort); leave(); reject(err); });
    });
  }

  _abandonMaterialLoad(load) {
    load.closed = true;
    if (this.materialLoads.get(load.url) === load) this.materialLoads.delete(load.url);
    // Frees the key now, so a new load can reserve it; this load's late
    // commit then finds a different reservation and disposes its own work.
    if (load.res) this.residency?.releaseReservation(load.res);
    try { load.controller.abort(); } catch { /* best effort */ }
  }

  /** The ledger released `entry` while `token` still used it. */
  _retireMaterialUser(entry, token) {
    const viewId = entry.users.get(token);
    entry.users.delete(token);
    token.lease?.();
    token.lease = null;
    const p = this.prepared?.get(viewId);
    if (p && p.materialOwner === token) this.release(viewId);
  }

  /** Return one preparation's hold (`owner`), or with no owner every hold
   *  under `viewId`. A pack nobody holds is released. */
  _releaseMaterial(viewId, owner = null) {
    for (const [url, m] of [...this.materials]) {
      for (const [token, id] of [...m.users]) {
        if (owner ? token !== owner : id !== viewId) continue;
        m.users.delete(token);
        token.lease?.();
        token.lease = null;
      }
      if (!m.users.size) {
        if (this.materials.get(url) === m) this.materials.delete(url);
        if (this.residency) {
          if (!this.residency.releaseReservation(m.reservation ?? { key: m.key })) m.dispose?.();
        } else m.dispose ? m.dispose() : m.textures.dispose();
      }
    }
  }

  prepareFrameCoverage(view, frame) {
    const p = this.prepared.get(view.id);
    if (!p?.windowCache) return true;
    this.movedPose(view, frame, p);
    return p.windowCoverage?.covered === true;
  }

  _disposePrepared(p) {
    this._releaseOpaqueDepth(null, p);
    p.materialFeatureCache?.dispose();
    p.riseGround?.dispose();
    p.slotRise?.texture.dispose();
    p.openingCoverage?.dispose();
    p.featureMaterial?.dispose();
    for (const g of Object.values(p.featureGeometries || {})) g.dispose();
    p.windowCache?.dispose();
    // An accepted replacement can be resident before the next render has
    // detached the displayed mesh. Its ownership still belongs to this view.
    if (p.windowCache) p.activeWindow?.dispose();
    for (const entry of p.rawAhead?.values() || []) this._dropTourRaw(entry);
    p.rawAhead?.clear();
    if (p.workerKey && this.residency) this.residency.releaseReservation(p.workerReservation || { key: p.workerKey }); else p.windowWorker?.dispose();
    if (!p.windowCache) p.forest?.dispose();
    p.stageGL?.dispose();
    if (!p.windowCache) for (const g of Object.values(p.geometries || {})) g.dispose();
    if (!p.windowCache) for (const g of Object.values(p.fringes || {})) g.dispose();
    for (const g of p.waterSubsets?.values() || []) g.dispose();
    p.surface?.texture?.dispose();
    p.surface?.receiverTexture?.dispose();
    p.surface?.bankDistance?.dispose();
    p.surface?.bankPages?.dispose();
    p.material?.dispose();
    p.riverMaterial?.dispose();
    p.riverDepthMaterial?.dispose();
    for (const m of Object.values(p.riverOwnershipMaterials || {})) m.dispose();
    for (const g of Object.values(p.riverGeometries || {})) g.dispose();
    for (const g of Object.values(p.riverFringeGeometries || {})) g.dispose();
    p.depthMaterial?.dispose();
    for (const m of Object.values(p.ownershipMaterials || {})) m.dispose();
    for (const m of Object.values(p.fineMaterials || {})) m.dispose();
    for (const t of [p.horizon, p.hierarchy, p.tourHorizon, p.tourHierarchy, p.mistFlow, p.tourMistFlow]) t?.texture?.dispose();
    p.compiledDispose?.();
  }

  /** Release one view's GPU and CPU ownership. */
  release(viewId) {
    if (this.shaftViews?.includes(viewId)) this.releaseShafts();
    const p = this.prepared.get(viewId);
    if (!p) return;
    this._releaseOpaqueDepth(null, p);
    this.prepared.delete(viewId);
    this.residency?.release(p.gpuKey); // disposes via the committed dispose
    if (p.cpuOwner) p.cpuOwner.release();
    else if (!this._cpuKeyInUse(p.cpuKey)) this.residency?.release(p.cpuKey);
    if (!this.residency) this._disposePrepared(p);
    this._releaseMaterial(viewId, p.materialOwner || null);
  }

  /** A source view and its composition variants share one CPU terrain
   *  entry (RangeAssets.prepareTerrainAssets). Owned holds release their own
   *  lease; an unowned release must not retire terrain another prepared view
   *  still draws. */
  _cpuKeyInUse(cpuKey) {
    for (const q of this.prepared.values()) if (q.cpuKey === cpuKey) return true;
    return false;
  }

  /** Camera for this frame: the view's rail pose, projected onto the whole
   *  padded scenic stage so the Canvas transform (zoom, shake, roll) applies
   *  once when the partition is composited. */
  /** Ground height the camera must clear: the DEM plus a glacier view's
   *  ice at this frame's retreat, as TerrainMaterial raises it. */
  _renderedGround(view, frame, data, p = null) {
    const ice = view.glacier, retreat01 = frame.glacier?.retreat01 ?? 0;
    // On its rail a view draws none of the ground only its shot tour sees.
    const railOnly = p?.terrainMode === 'rail' && p.modeWater && p.modeWater.tour !== p.modeWater.rail;
    return (x, z) => {
      if (railOnly && this._tileAt(data, x, z)?.rail === false) return NaN;
      const bed = terrainHeightAt(data, x, z);
      return ice ? glacierSample(ice, x, z, bed, retreat01).surfaceM : bed;
    };
  }

  /** This frame's camera for a view: the rail pose, the lens, and the pose
   *  after the section move and the listener's zoom, lifted clear of the
   *  rendered ground. Computed once per frame and view and shared by the
   *  partition passes and the sky (RangePresentation._skyPan). */
  movedPose(view, frame, p = this.prepared.get(view.id) || null) {
    if (p?.windowCache) this._updateTourCoverage(p, frame);
    const key = frame.cameraFrameKey ?? frame;
    let poses = this._movedPoses.get(key);
    if (!poses) this._movedPoses.set(key, poses = new Map());
    const occurrenceId = frame.occurrenceId ?? view.id;
    if (poses.has(occurrenceId)) return poses.get(occurrenceId);
    const railView = this.compiledTerrain?.request.camera ? this._cameraView(view) : view;
    const studioEnabled = frame.cameraStudio?.enabled === true;
    let studioOptions = p?.windowOptions?.cameraStudio ? p.windowOptions
      : studioEnabled && view.tour ? { cameraStudio: terrainWindowStudio(p?.data, view.tour, frame.cameraStudio, p?.waterLevelM) } : null;
    let studioPlan = null;
    if (studioEnabled && p?.windowCache) {
      const index = Math.max(0, Math.floor(Math.min(frame.timeMs, Math.max(0, view.tour.durationMs - 1)) / 8000));
      const spec = this._terrainWindowSpec(p, index);
      studioPlan = spec.plan ||= planTerrainWindow(p.data, view.tour, index, p.windowOptions);
      if (studioPlan.studioFallback) studioOptions = { ...studioOptions, studioFallback: true };
    }
    if (p) p.cameraStudioPlan = studioPlan;
    const poseTour = studioEnabled && view.tour ? terrainWindowTour(p?.data, view.tour, studioOptions) : p?.cameraTour || view.tour;
    const sourceRail = scenePoseAt(railView, { progress01: view.glacier ? (frame.glacier?.journey01 ?? frame.progress01) : frame.progress01, timeMs: frame.timeMs,
      tour: poseTour });
    if (p) p.cameraStudioSourcePose = sourceRail;
    // Authored rails and the Songprint orbit stand on a wider lens than their
    // authoring (CameraMotion CAMERA_FRAME), inside the baked core coverage.
    // Tours, Camera Studio and the glacier keep the framing they own.
    const baseRail = studioEnabled || sourceRail.tour || poseTour || view.glacier ? sourceRail
      : { ...sourceRail, fovYDeg: widenLens(sourceRail.fovYDeg) };
    const studioState = cameraStudioStatus(frame.cameraStudio, { fullCoverage: !!view.tour, pose: sourceRail,
      detailLimited: !!studioPlan?.studioDetailAdjusted, budgetFallback: !!studioPlan?.studioFallback,
      maxErrorPx: studioPlan?.maxErrorPx, summitMaxErrorPx: studioPlan?.summitMaxErrorPx });
    const signature = !studioEnabled && dualSummitsPose(view, frame.performance?.signature, { baseM: landRiseBase(p) });
    if (signature) {
      const proj = scenicProjection(signature.fovYDeg, frame.scenicViewport);
      const vp = frame.scenicViewport, m = vp.overscanPx || 0;
      const tanY = Math.tan(proj.fovYDeg * Math.PI / 360) * Math.max(1, vp.logicalHeight - 2 * m) / vp.logicalHeight;
      const tanX = tanY * Math.max(1, vp.logicalWidth - 2 * m) / Math.max(1, vp.logicalHeight - 2 * m);
      const pose = applyCameraMoves(signature, null, frame.userCamera, { zoomMode: 'projection', cone: { tanX, tanY } });
      const resolved = { rail: sourceRail, proj, pose, tanX, tanY, cameraStudio: studioState };
      poses.set(occurrenceId, resolved);
      return resolved;
    }
    const groundAt = p?.data ? this._renderedGround(view, frame, p.data, p) : null;
    const movement = frame.performance?.songprintOrbit;
    let orbit = null;
    if (movement && groundAt && frame.songprintOrbitEnabled !== false
      && !studioEnabled && !baseRail.tour && !poseTour && !view.glacier && !frame.forcedCandidate && railView === view) {
      if (railView.songRange?.plan?.inland) {
        const { guides, travelMs } = movement;
        const cached = p.inlandFlight;
        // Terrain can survive a seek, new playback, or export. A route
        // also belongs to the available song time and its transition guides.
        if (!cached || cached.guides !== guides || cached.travelMs !== travelMs) {
          const key = JSON.stringify([travelMs, (guides ?? []).map(guide => guide.progress01)]);
          const route = cached?.key === key ? cached.route : compileInlandFlight(p.data, railView, movement);
          p.inlandFlight = { guides, travelMs, key, route };
        }
        orbit = p.inlandFlight.route;
      }
      if (!orbit) {
        if (p.songprintOrbit === undefined) p.songprintOrbit = compileSongprintOrbit(p.data, railView, p.waterLevelM);
        orbit = p.songprintOrbit;
      }
    }
    const orbitGain = orbit ? movement.gain : 0;
    const lensFov = orbitGain === 1 ? baseRail.fovYDeg : applyLensFov(baseRail.fovYDeg, frame.cameraEffects);
    const orbitLens = fov => {
      if (!orbitGain) return fov;
      if (orbitGain === 1) return baseRail.fovYDeg;
      const before = Math.tan(fov * Math.PI / 360), after = Math.tan(baseRail.fovYDeg * Math.PI / 360);
      return Math.atan(before + (after - before) * orbitGain) * 360 / Math.PI;
    };
    const rail = { ...baseRail, fovYDeg: orbitLens(lensFov) };
    const openingRail = { ...rail,
      fovYDeg: orbitGain === 1 ? rail.fovYDeg : orbitLens(landRiseFov(lensFov, frame.rise01, frame.timeMs)) };
    const cropLens = studioEnabled && !view.tour ? applyCameraStudio(openingRail, frame.cameraStudio).pose.fovYDeg : openingRail.fovYDeg;
    const proj = scenicProjection(cropLens, frame.scenicViewport);
    // This view's VISIBLE frustum (the overscan margin excluded): the
    // pointer is normalised against the visible stage, and the zoom must
    // stay inside this view's own cone from its very first frame.
    const vp = frame.scenicViewport, m = vp.overscanPx || 0;
    const visW = Math.max(1, vp.logicalWidth - 2 * m), visH = Math.max(1, vp.logicalHeight - 2 * m);
    const tanY = Math.tan((proj.fovYDeg * Math.PI) / 360) * (visH / vp.logicalHeight), tanX = tanY * (visW / visH);
    // Cinematic section moves and the listener's zoom (RangeCamera.js),
    // computed once per frame and view: the partition passes reuse it.
    const authoredPose = applyCameraMoves(openingRail, studioEnabled || orbitGain === 1 ? null : frame.cameraMove, frame.userCamera, {
        heightAt: groundAt, waterLevelM: p?.waterLevelM,
        sampleStepM: p?.data?.grid?.cellSizeM, cone: { tanX, tanY },
        heightRangeM: p?.uniforms ? [p.uniforms.uHeightRange.value.x, p.uniforms.uHeightRange.value.y] : null,
        zoomMode: 'projection' });
    const ground = groundAt ? groundAt(authoredPose.eyeM[0], authoredPose.eyeM[2]) : NaN;
    const grownPose = landRiseCamera(authoredPose, { rise01: frame.rise01, baseM: landRiseBase(p), groundM: ground,
      focusM: baseRail.tour || p?.cameraTour || view.tour ? null : p?.buildFocusM,
      aspect: proj.aspect, overview: orbitGain < 1 && !p?.windowCache, timeMs: frame.timeMs });
    // Resolve the authored opening aim before applying a projection-only
    // Studio crop. Feeding the cropped lens into keepFocusFramed would turn
    // the eye toward a different point when a listener edits the lens.
    let pose = cropLens === grownPose.fovYDeg ? grownPose : { ...grownPose, fovYDeg: cropLens };
    const cue = frame.performance?.songprintCue, establish01 = frame.performance?.songprintEstablish01 ?? 0;
    if (orbitGain < 1 && (cue || establish01) && p?.data && !studioEnabled && !view.tour && !view.glacier && !frame.forcedCandidate) {
      p.songprintLandmarks ??= songprintLandmarks(p.data, railView, { waterLevelM: p.waterLevelM });
      const fadingCue = orbitGain && cue?.targets ? { ...cue,
        targets: cue.targets.map(target => ({ ...target, weight: target.weight * (1 - orbitGain) })) } : cue;
      pose = frameSongprintLandmark(pose, p.songprintLandmarks, fadingCue, {
        tanX, tanY, rise01: frame.rise01, baseM: landRiseBase(p), slotRise01: p.slotRise ? frame.slotRise01 : null,
        composition: railView.songprintComposition, establish01: establish01 * (1 - orbitGain) });
    }
    if (orbitGain > 0) {
      const sample = orbit.kind === 'inland' ? inlandFlightPose : songprintOrbitPose;
      const baseM = landRiseBase(p);
      // The flight is surveyed at full relief. During a climb the camera and
      // its subject must use the same local tile weights as the drawn rock.
      const sinks = orbit.spine && p.slotRise?.grid && frame.rise01 < 1
        ? slotSinks(p.slotRise.slotIds, frame, p.uniforms.uSlotSink.value) : null;
      pose = sample(pose, orbit, movement, {
        drawnHeight: sinks ? (x, y, z) => stageRisenHeight(p.slotRise.grid, sinks, baseM, x, y, z) : null,
        heightAt: groundAt, waterLevelM: p.waterLevelM, baseM, rise01: frame.rise01,
        slotRise01: p.slotRise ? frame.slotRise01 : null, landmarks: p.songprintLandmarks ?? [], cue });
    }
    const resolved = { rail, proj, pose, tanX, tanY, cameraStudio: studioState };
    poses.set(occurrenceId, resolved);
    this._ensureTourWindow(p, frame.timeMs, { pose, proj });
    return resolved;
  }

  cameraStudioStatus(viewId, settings) {
    const p = this.prepared.get(viewId);
    return cameraStudioStatus(settings, { fullCoverage: !!p?.view?.tour,
      pose: p?.cameraStudioSourcePose || (p?.view?.camera ? { fovYDeg: p.view.camera.fovYDeg } : null),
      detailLimited: !!p?.cameraStudioPlan?.studioDetailAdjusted, budgetFallback: !!p?.cameraStudioPlan?.studioFallback,
      maxErrorPx: p?.cameraStudioPlan?.maxErrorPx, summitMaxErrorPx: p?.cameraStudioPlan?.summitMaxErrorPx });
  }

  _setCamera(view, frame, p = null) {
    const { proj, pose, tanX, tanY } = this.movedPose(view, frame, p);
    const cam = this.camera;
    cam.userData ||= {};
    cam.userData.rangeCameraPose = pose;
    cam.userData.rangeOccurrenceId = frame.occurrenceId ?? null;
    if (frame.userCamera) rangeUserCamera.noteFrame({ tanX, tanY, userScale: pose.userScale, frameId: frame.frameId });
    cam.fov = proj.fovYDeg;
    cam.aspect = proj.aspect;
    cam.position.set(pose.eyeM[0], pose.eyeM[1], pose.eyeM[2]);
    cam.up.set(0, 1, 0);
    cam.lookAt(pose.targetM[0], pose.targetM[1], pose.targetM[2]);
    cam.clearViewOffset();
    if (pose.viewOffset) {
      const { fx, rx, uy } = pose.viewOffset;
      const fullY = Math.tan(cam.fov * Math.PI / 360), fullX = fullY * cam.aspect;
      const { logicalWidth: width, logicalHeight: height } = frame.scenicViewport;
      cam.setViewOffset(width, height, (fx + rx / fullX) * width / 2,
        (fx - uy / fullY) * height / 2, (1 - fx) * width, (1 - fx) * height);
    }
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    return pose;
  }

  /** The active camera reads only its own source-ground drainage field. */
  _setMistFlow(p) {
    const flow = p.terrainMode === 'tour' ? (p.tourMistFlow || p.mistFlow) : p.mistFlow;
    const u = p.uniforms;
    if (!u?.uMistFlow) return flow?.field ?? null;
    u.uMistFlow.value = flow?.texture ?? null;
    u.uMistFlowOn.value = flow?.field ? 1 : 0;
    const heights = flow?.field?.heightRange || [0, 1];
    u.uMistFlowHeight.value.set(heights[0], Math.max(1, heights[1] - heights[0]));
    u.uMistFlowDistanceM.value = flow?.field?.distanceM || 1;
    return flow?.field ?? null;
  }

  /** Per-frame uniforms: light from where the celestial is drawn, sky and
   *  air colours from the frame, the shared deformation. */
  _setFarForest(p, frame) {
    const drawn = !p.activeWindow?.coarse && (frame.narrative?.materials ?? 1) * (1 - openingOcean01(frame.rise01)) > .01
      && Object.values(p.forest?.counts || {}).some(count => count > 0);
    p.uniforms.uFarForest.value.set(drawn ? 6500 : 0, drawn ? 7800 : 0,
      p.rules?.treeScale ?? RULE_DEFAULTS.treeScale, rangeQuality(frame.qualityLevel).level + (p.view.tour ? 8 : 0));
    p.uniforms.uForestSeed.value = hashSeed(p.view.terrainSourceId || p.view.id) >>> 0;
  }

  /** Per-scene scratch: uniform code allocates nothing per frame. */
  _scratch() {
    const THREE = this.THREE;
    return this._scratchState ||= { v3: new THREE.Vector3(), color: new THREE.Color(), color2: new THREE.Color(),
      wind: [1, 0] };
  }

  _setUniforms(p, frame) {
    const THREE = this.THREE;
    const u = p.uniforms;
    if (u.uPixelMotionScale) u.uPixelMotionScale.value = this.pixelMotionScale || 1;
    if (u.uSeparateWater) u.uSeparateWater.value = this.directTerrainMode && this.separateWater ? 1 : 0;
    const n = frame.narrative;
    // Scoped receiver calibration for the retained Black static scenic scene.
    // Receiver irradiance changes before albedo/AO; sky, key and water do not.
    // Its rail draws as the view without a footprint does (RailDraw.js).
    u.uReceiverFillMin.value = p.view.id === 'black-mountains-catawba' && p.terrainMode !== 'rail'
      && !p.view.tour && p.view.cameraPaths?.some(line => line?.length) ? .32 : 0;
    this._setFarForest(p, frame);
    const landMaterials = (n?.materials ?? 1) * (1 - openingOcean01(frame.rise01));
    u.uNarrative.value.set(n?.relief ?? 1, n?.atmosphere ?? 1, landMaterials, n?.features ?? 1);
    u.uNarrativeInk.value = n ? (1 - n.materials) * (1 - n.skyDark) * (1 - openingOcean01(frame.rise01)) : 0;
    applyGlacierUniforms(u, p.view.glacier, frame.glacier);
    // Standalone uniform consumers may supply only nominal dimensions. Every
    // rendered side has a full viewport and uses the cached, moved camera.
    const calibration = frame.scenicViewport?.logicalWidth > 0 && frame.scenicViewport?.logicalHeight > 0
      ? rangeCameraCalibration(this.movedPose(p.view, frame, p).pose) : { view: p.view, progress01: frame.progress01 };
    const m = calibrateRangeMusic(frame.music, { ...calibration,
      heightRange: [u.uHeightRange.value.x, u.uHeightRange.value.y], nominalHeight: frame.scenicViewport?.nominalHeight || 720 });
    u.uDeformAmp.value = m.amplitudeM;
    u.uDeformKick.value = m.kickM;
    u.uDeformGesture.value = m.gestureM;
    u.uDeformMelodic.value = m.melodicM;
    u.uDeformStructural.value = m.structuralM;
    u.uMelodyK.value = m.melodyK;
    u.uMelodyDir.value.set(...m.melodyDir);
    u.uMelodyPhase.value = m.melodyPhaseRad;
    u.uDeformK.value = m.waveK;
    u.uDeformDir.value.set(m.waveDir[0], m.waveDir[1]);
    u.uDeformPhase.value = m.phaseRad;
    if (u.uLandDance) {
      const on = !!u.uLandHierarchy?.value;
      u.uLandDance.value.set(on ? m.spineM || 0 : 0, m.spineGate01 ?? 1, on ? m.drainM || 0 : 0, m.drainPhaseRad || 0);
    }
    u.uTime.value = frame.timeMs / 1000;
    m.gusts.forEach((g, i) => { u.uGustAge.value[i] = g.ageSec; u.uGustAmp.value[i] = g.amp01 * (1 + (frame.storm?.amount || 0) * .8); u.uGustDir.value[i] = g.dir; });
    syncGustUniforms(u);
    if (u.uWind) {
      const wind = forestWindAt(frame.effects, frame.storm, this._scratch().wind, frame.performance?.songprintWeather?.windGust01);
      u.uWind.value.set(wind[0], wind[1]);
    }
    syncWaterMusicUniforms(u, frame.effects);
    syncTerrainMusicLights(p, frame);
    const rung = rangeQuality(frame.qualityLevel);
    u.uForestKeep.value = rung.forestKeep;
    // Trees show with the narrative's materials; the detail ring shows one
    // of its two representations (RangeQuality nearDetail).
    const treesShown = landMaterials > .01;
    this._updateTourForest(p, frame);
    if (p.forest?.applyVisibility) p.forest.applyVisibility({ shown: treesShown, nearDetail: rung.nearDetail });
    else {
      for (const objects of Object.values(p.forest?.byBand || {})) for (const tree of objects) tree.visible = treesShown;
      for (const tree of p.forest?.depth || []) tree.visible = treesShown;
      for (const objects of Object.values(p.forest?.depthByBand || {})) for (const tree of objects) tree.visible = treesShown;
    }
    const c = frame.light.celestial;
    // Unproject the celestial's stage position into a world direction.
    const ndcX = c.xFrac * 2 - 1, ndcY = 1 - c.yFrac * 2;
    const scratch = this._scratch();
    const dir = c.worldDirection ? scratch.v3.set(c.worldDirection[0], c.worldDirection[1], c.worldDirection[2])
      : scratch.v3.set(ndcX, ndcY, 0.5).unproject(this.camera).sub(this.camera.position).normalize();
    u.uLightDir.value.copy(dir.normalize());
    const night = frame.light.night01;
    const storm = frame.storm || { amount: 0, flash: 0, wet01: 0, break01: 0 };
    const cinematic = cinematicLightingProfile({ enabled: this.cinematicPixel, night01: night, storm01: storm.amount });
    u.uCinematic.value.set(...cinematic.light);
    u.uCinematicAir.value.set(...cinematic.air);
    const strength = c.body ? c.intensity : 0;
    hexToLinear(THREE, c.colorHex, u.uLightColor.value).multiplyScalar(strength * atmosphereMusic(frame.effects).keyLightGain);
    // Receiver fill fades once; sky radiance also feeds air and water's
    // reflection, so it keeps the frame's authored environment colors.
    const ambient = frame.light.ambientMultiplier ?? 1;
    const visibility = v => Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
    const bodies = frame.light.state;
    // Keep moonlit receivers readable with the existing sheltered fill.
    // Existing horizon visibility blends the handoff while daylight and true gaps keep their fill.
    // An authored Landscape moon is lit only as far as its disc shows (discAlpha).
    const moon = bodies?.moon;
    const moonShare = visibility(night) * visibility(moon?.discAlpha ?? moon?.visibility) * (1 - visibility(bodies?.sun?.visibility));
    u.uMoonAmbientScale.value = 2.5 * .65 * (1 - ambient) * moonShare;
    u.uAmbientScale.value = 2.5 * ambient + u.uMoonAmbientScale.value;
    u.uStorm.value.set(storm.amount, storm.flash, storm.break01, storm.wet01);
    // Under the squall the sun is gone behind the deck; the sky's own
    // (darkened, below) radiance is most of what lights the land.
    u.uLightColor.value.multiplyScalar(1 - storm.amount * .92);
    u.uLightColor.value.add(scratch.color.setRGB(.65, .77, 1).multiplyScalar(storm.flash * 1.6));
    u.uAmbientScale.value *= 1 - storm.amount * .15;
    u.uMoonAmbientScale.value *= 1 - storm.amount * .15;
    // Lightning lights the land from inside the deck, where the sky draws it.
    // The rain veil projects through the main camera on every view, mirror or not.
    u.uViewProj.value.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    const skyPan = this.skyPan || { x: 0, y: 0 };
    // Rain curtains are world-anchored (STORM_GLSL rainVeil); the seed is
    // the sky's (drawStormSky's song seed), so land and sky hang the same.
    if (u.uRainSeed) u.uRainSeed.value = rainSeed01(frame.seed ?? 0);
    if (storm.flash > 0) {
      const at = flashScreenPoint(storm, skyPan, 1, 1);
      const flashDir = this._scratch().v3.set(at.x * 2 - 1, 1 - at.y * 2, 0.5).unproject(this.camera).sub(this.camera.position).normalize();
      u.uLightDir.value.lerp(flashDir, Math.min(1, storm.flash * 3)).normalize();
    }
    u.uSolarTransmission.value = c.body === 'sun' && strength > 0 ? .18 : 0;
    if (frame.light.sky) {
      hexToLinear(THREE, frame.light.sky.top, u.uSkyZenith.value).multiplyScalar(0.9);
      hexToLinear(THREE, frame.light.sky.horizon, u.uSkyHorizon.value).multiplyScalar(0.9);
      hexToLinear(THREE, frame.light.sky.air || frame.light.sky.horizon, u.uAirColor.value);
    }
    if (frame.motif) {
      // A restrained, steady colour recipe marks repeated verses/choruses.
      // Environment tint stays separate from the resolved physical body
      // color. Air, mist and reflected sky share the same recipe.
      const tone = scratch.color.setHSL(frame.motif.hueDeg / 360, .65, .65);
      const tint = scratch.color2.setRGB(1, 1, 1).lerp(tone, frame.motif.intensity01);
      u.uSkyZenith.value.multiply(tint);
      u.uSkyHorizon.value.multiply(tint);
      u.uAirColor.value.multiply(tint);
    }
    u.uAirDensity.value = (1 / 55000) * (1 + 0.6 * night) * (p.rules?.airScale ?? RULE_DEFAULTS.airScale);
    if (storm.amount > 0 || storm.break01 > 0) {
      // Slate storm light in the sky, the air and the water's reflection;
      // thick rain air under the squall, then rain-washed clarity after it.
      const k = storm.amount * .95, row = stormKindRow(storm);
      u.uSkyZenith.value.lerp(row.zenith, k);
      u.uSkyHorizon.value.lerp(row.horizon, k);
      u.uAirColor.value.lerp(row.air, k).add(this._scratch().color.setRGB(.65, .77, 1).multiplyScalar(storm.flash * .35));
      u.uAirDensity.value *= 1 + storm.amount * .6 - storm.break01 * .35;
      // The deck's lightning reaches the sky the water reflects (and the
      // fill). Scaled by the land actually shown, so a narrative frame that
      // is all uSkyHorizon does not flash as a whole.
      const skyFlash = storm.flash * .12 * (n ? Math.min(visibility(n.relief ?? 1), visibility(n.materials ?? 1)) : 1);
      if (skyFlash > 0) {
        u.uSkyZenith.value.addScalar(skyFlash);
        u.uSkyHorizon.value.addScalar(skyFlash);
      }
    }
    // Low banks follow source valleys; camera altitude cannot raise a fog plane.
    const rise01 = Number.isFinite(frame.rise01) ? clamp01(frame.rise01) : 1, baseM = landRiseBase(p);
    // Shared with the shader and the light sampled at a summit on a slot seam.
    const slotSink = p.slotRise ? slotSinks(p.slotRise.slotIds, frame, u.uSlotSink.value) : null;
    const flow = this._setMistFlow(p);
    const mp = mistParams({ rules: p.rules, waterLevelM: p.waterLevelM, heightRange: [u.uHeightRange.value.x, u.uHeightRange.value.y],
      tSec: frame.timeMs / 1000, calm01: 1 - (frame.music?.groove ?? 0),
      seed: frame.seed, storm, windGust01: frame.performance?.songprintWeather?.windGust01,
      sea01: frame.cloudSea01 ?? 0, flow, riseSink: 1 - rise01, riseBaseM: baseM });
    const quality = rangeQuality(frame.qualityLevel);
    // The score thins and lights the mist (atmosphereMusic; neutral when silent).
    const am = atmosphereMusic(frame.effects);
    const weather = frame.performance?.songprintWeather;
    let area = null;
    u.uSummitLight.value.w = 0;
    if (weather) {
      p.songprintLandmarks ??= songprintLandmarks(p.data, p.view, { waterLevelM: p.waterLevelM });
      // Resolve once per encounter. Its point is also the stable cache key
      // for the valley pocket. Backward seeks can resolve any cue directly.
      let anchor = p.weatherAnchor;
      if (!anchor || anchor.timeMs !== weather.timeMs || anchor.familyIndex !== weather.familyIndex || anchor.landmark01 !== weather.landmark01) {
        anchor = p.weatherAnchor = { timeMs: weather.timeMs, familyIndex: weather.familyIndex, landmark01: weather.landmark01,
          summit: weatherSummit(p, weather) };
      }
      if (anchor.summit) {
        const { pointM } = anchor.summit;
        area = songprintMistArea(flow, pointM);
        const [x, y, z] = pointM, relief = y - baseM;
        const drawnY = slotSink && p.slotRise.grid
          ? stageRisenHeight(p.slotRise.grid, slotSink, baseM, x, y, z) : baseM + relief * rise01;
        const light = (weather.summitLight01 || 0) * (1 - .78 * visibility(night)) * (1 - visibility(storm.amount)) * (1 - visibility(storm.flash));
        u.uSummitLight.value.set(x, drawnY, z, 1.35 * light);
        u.uSummitFalloff.value.set(1 / Math.max(100, 1.35 * (drawnY - baseM)),
          1 / Math.max(1700, Math.min(6500, 3.4 * relief)), weather.summitReach01 || 0);
      }
    }
    if (area) u.uMistSongprint.value.set(...area, 1 - weather.mistDensityMul);
    else u.uMistSongprint.value.set(0, 0, 0, 0);
    u.uMistDensity.value = mp.density * (n?.atmosphere ?? 1) * am.mistDensityMul * (area ? 1 : weather?.mistDensityMul ?? 1);
    // Integer sampling endpoints avoid temporary dual-bank overload; pause holds.
    const dtSec = (frame.timeMs - (p.mistEaseAtMs ?? -Infinity)) / 1000;
    p.mistSteps = easeMistSteps(p.mistSteps, quality.mistSteps, dtSec);
    p.mistEaseAtMs = frame.timeMs;
    u.uMistSteps.value = p.mistSteps;
    u.uMistBase.value = mp.baseM;
    u.uMistHeight.value = mp.heightM;
    u.uMistTime.value = mp.tSec;
    const drift = mistDrift(mp.tSec, mp, this._scratch().mistDrift ??= [[0, 0], [0, 0], [0, 0]]);
    for (let i = 0; i < drift.length; i++) u.uMistDrift.value[i].set(drift[i][0], drift[i][1]);
    u.uMistFill.value = mp.fill;
    u.uMistLayer.value.set(mp.baseM, mp.heightM, mp.tSec, mp.fill);
    // Lit mist: the air's colour lifted toward the key light (display domain).
    u.uMistColor.value.copy(u.uAirColor.value).multiplyScalar(1.2)
      .add(this._scratch().color2.copy(u.uLightColor.value).multiplyScalar(0.06 + am.mistGlow));
    u.uMistColor.value.r = Math.min(0.9, u.uMistColor.value.r);
    u.uMistColor.value.g = Math.min(0.9, u.uMistColor.value.g);
    u.uMistColor.value.b = Math.min(0.9, u.uMistColor.value.b);
    u.uCameraPos.value.copy(this.camera.position);
    // The eye the tour fade and the rise measure from (w: the fade is on).
    // The lake mirror draws with these, so it shows the same lowered land.
    const eye = this.camera.position;
    u.uTourEye.value.set(eye.x, eye.y, eye.z, p.view.tour || p.cameraTour ? 1 : 0);
    // All terrain grows from one world-space floor, including below-eye land.
    const sink = 1 - clamp01(Number.isFinite(frame.rise01) ? frame.rise01 : 1);
    u.uLandRise.value.set(sink, sink > 0 ? baseM : 0);
    p.riseGround?.setFrame({ rise01, baseM });
    this._setCloudUniforms(p, frame);
  }

  /** The key light through the sky's clouds (CloudOcclusion). A painted
   *  legacy sky (skyClouds) keeps its moon-only puffs in mode 0; otherwise
   *  the fair-weather banks the high-resolution sky draws cast world-plane
   *  shadows (mode 1) where the rung allows and the light is up. Pure in
   *  heard time and the song seed, so seeks match continuous play. */
  _setCloudUniforms(p, frame) {
    const u = p.uniforms;
    if (!u.uCloudCount) return;
    const c = frame.light?.celestial;
    u.uMoonClouds.value = c?.body === 'moon' ? 1 : 0;
    u.uCloudCount.value = 0;
    if (u.uCloudMode) u.uCloudMode.value = 0;
    if (u.uCloudStrength) u.uCloudStrength.value = 0;
    if (this.skyClouds) {
      if (!u.uMoonClouds.value) return;
      const e = this.camera.matrixWorld.elements;
      const eyeM = this.camera.position.toArray();
      const pose = { eyeM, targetM: [eyeM[0] - e[8], eyeM[1] - e[9], eyeM[2] - e[10]], fovYDeg: this.camera.fov, view: this.camera.view };
      const puffs = cloudPuffs(this.skyClouds.banks, { ...this.skyClouds.options, pose });
      u.uCloudRight.value.set(e[0], e[1], e[2]); u.uCloudUp.value.set(e[4], e[5], e[6]); u.uCloudForward.value.set(-e[8], -e[9], -e[10]);
      u.uCloudCount.value = puffs.length;
      for (let i = 0; i < puffs.length; i++) {
        const puff = puffs[i];
        u.uCloudCenterRadius.value[i].set(puff.centerM[0], puff.centerM[1], puff.centerM[2], puff.radiusXM);
        const shape = u.uCloudShape.value[i >> 1], component = (i % 2) * 2;
        shape.setComponent(component, puff.radiusYM).setComponent(component + 1, puff.opacity);
      }
      return;
    }
    const light = u.uLightDir?.value;
    if (!u.uCloudMode) return;
    // A rung shed or recovery fades the shadows over heard time instead of
    // popping them across the land (held on pause, snapped on a seek).
    const dtSec = (frame.timeMs - (p.cloudFadeAtMs ?? -Infinity)) / 1000;
    p.cloudFade = easeRungAmount(p.cloudFade, rangeQuality(frame.qualityLevel).cloudShadows ? 1 : 0, dtSec);
    p.cloudFadeAtMs = frame.timeMs;
    if (!light || !c?.body || !(p.cloudFade > 0) || !(light.y > .05)) return;
    const unit = v => Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
    const visible = unit(c.body === 'moon' ? (frame.light.state?.moon?.discAlpha ?? c.visibility ?? 1) : (c.visibility ?? 1));
    const strength = CLOUD_SHADOW_MAX * (1 - unit(frame.storm?.amount)) * visible * (c.intensity > 0 ? 1 : 0) * p.cloudFade;
    if (!(strength > 0)) return;
    const eye = this.camera.position;
    CASTER_EYE[0] = eye.x; CASTER_EYE[1] = eye.y; CASTER_EYE[2] = eye.z;
    CASTER_LIGHT[0] = light.x; CASTER_LIGHT[1] = light.y; CASTER_LIGHT[2] = light.z;
    const timeSec = frame.timeMs / 1000;
    const count = cloudShadowCasters({ eyeM: CASTER_EYE, timeSec, seed: frame.seed ?? 0, lightDir: CASTER_LIGHT,
      max: Math.min(CLOUD_SHADOW_CASTERS, MAX_CLOUD_PUFFS), out: CASTERS });
    for (let i = 0; i < count; i++) {
      const o = i * CLOUD_CASTER_STRIDE;
      u.uCloudCenterRadius.value[i].set(CASTERS[o], CASTERS[o + 1], CASTERS[o + 2], CASTERS[o + 3]);
      const shape = u.uCloudShape.value[i >> 1], component = (i % 2) * 2;
      shape.setComponent(component, CASTERS[o + 4]).setComponent(component + 1, CASTERS[o + 5]);
    }
    u.uCloudRight.value.set(CLOUD_WIND_AXIS[0], 0, CLOUD_WIND_AXIS[1]);
    u.uCloudUp.value.set(-CLOUD_WIND_AXIS[1], 0, CLOUD_WIND_AXIS[0]);
    // The clouds' own wind drift (RangeCloudField) carries the breakup.
    u.uCloudForward.value.set(Number.isFinite(timeSec) ? timeSec * 10 : 0, 0, Number.isFinite(timeSec) ? timeSec * 3 : 0);
    u.uCloudCount.value = count;
    u.uCloudMode.value = count ? 1 : 0;
    u.uCloudStrength.value = count ? strength : 0;
  }

  _tileAt(data, x, z) {
    const { grid, cells } = data;
    const ix = Math.floor((x - grid.originM[0]) / grid.cellSizeM / cells);
    const iz = Math.floor((z - grid.originM[1]) / grid.cellSizeM / cells);
    return data.byIndex.get(`${ix},${iz}`) || null;
  }

  // Atmosphere has its own copy boundary. It must never enter the terrain
  // alpha mask consumed by crest light and the sampled mountain skyline.
  renderSkyGiants() { return null; }

  /** Draw `texture` 1:1 into the current target. With `coverage`
   *  ({ own, pass }) the partition is rescaled by the ownership of the
   *  bands nearer than `pass` (see COPY_FRAG). */
  _copyTexture(texture, coverage = null, resolveDepth = null) {
    const u = this._copy.mesh.material.uniforms;
    u.uColor.value = texture;
    if (u.uResolvePixels) { u.uResolvePixels.value = !!resolveDepth; u.uDepth.value = resolveDepth; }
    if (u.uUseOwn) {
      u.uUseOwn.value = coverage ? 1 : 0;
      u.uOwn.value = coverage ? coverage.own : null;
      if (coverage) u.uNearer.value.fromArray(nearerMask(coverage.pass));
    }
    this.renderer.render(this._copy.scene, this._copy.camera);
  }

  /** The full-scene depth pre-pass, also recording which band owns each
   *  sample, then resolving that into `own` (cleared by the caller). */
  _createOwnershipMaterials(uniforms, pixelated, riverSurface = false, vertexShader = SCENE_VERT, slotRise = null) {
    if (pixelated) return null;
    const THREE = this.THREE;
    return allWithSlotRise(Object.fromEntries(BANDS.map(band => [band, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader,
      fragmentShader: OWNERSHIP_FRAG.replace('OWNER_COLOUR', OWNER_COLOURS[band]), uniforms,
      ...(riverSurface ? { defines: { RIVER_SURFACE: 1 } } : {}),
    })])), slotRise);
  }

  _renderOwnership(p, target, own) {
    const r = this.renderer;
    // Legacy nonpixel callers can enable multisampling after preparation.
    p.ownershipMaterials ||= this._createOwnershipMaterials(p.uniforms, false, false, p.ownershipVertexShader, p.slotRise);
    // A band's depth meshes: one merged mesh, or a compiled pack's chunks.
    const meshes = Object.fromEntries(BANDS.map(band => [band, [].concat(p.depthBandMeshes?.[band] || [])]));
    for (const band of BANDS) if (p.ownershipMaterials?.[band]) for (const m of meshes[band]) setTerrainMaterial(m, p.ownershipMaterials[band]);
    if (Object.keys(p.riverDepthMeshes || {}).length) p.riverOwnershipMaterials ||= this._createOwnershipMaterials(p.uniforms, false, true, SCENE_VERT, p.slotRise);
    for (const band of BANDS) if (p.riverDepthMeshes?.[band] && p.riverOwnershipMaterials?.[band]) p.riverDepthMeshes[band].material = p.riverOwnershipMaterials[band];
    try { r.render(p.depthScene, this.camera); }
    finally {
      for (const band of BANDS) {
        for (const m of meshes[band]) setTerrainMaterial(m, p.depthMaterial);
        if (p.riverDepthMeshes?.[band]) p.riverDepthMeshes[band].material = p.riverDepthMaterial;
      }
    }
    // The render resolved the samples into target.texture: keep that.
    r.setRenderTarget(own);
    r.setClearColor(0x000000, 0);
    r.clear(true, false, false);
    this._copyTexture(target.texture);
    r.setRenderTarget(target);
  }

  /** Draw only a backdrop. Its caller clears depth immediately afterwards,
   * so even a coarse inferred peak cannot cover a fine source valley. */
  _drawRiseGround(p, camera) {
    const ground = p.riseGround;
    if (!ground?.active) return false;
    ground.prepare(camera);
    const mask = camera.layers.mask;
    camera.layers.set(0);
    try { this.renderer.render(ground.scene, camera); }
    finally { camera.layers.mask = mask; }
    this.stats.riseGroundPasses = (this.stats.riseGroundPasses || 0) + 1;
    return true;
  }

  /**
   * Render one scenic partition ('far' | 'mid' | 'near') of `frame` and
   * return the canvas holding it (valid until the next render call; copy it
   * before calling again). Null when nothing can be drawn for this view.
   */
  renderPartition(frame, pass, viewId = frame.viewFromId, { side = 'A', bandColumns = null, pixelPhase = false } = {}) {
    this.partitionPixelOffset = null;
    const p = this.prepared.get(viewId);
    const target = side === 'B' ? this.sideTargets.B : this.target;
    if (!p || this.contextLost || !target) return null;
    const t0 = performance.now();
    const r = this.renderer;
    // The camera is shared: set this side's pose for every pass, even when
    // its depth pre-pass (kept per side) is reused.
    this._setCamera(p.view, frame, p);
    if (p.windowCache && p.windowCoverage?.covered === false) return null;
    this._setUniforms(p, frame);
    this._prepareMirror(p, frame, side, viewId);
    // Lighting unprojects the nominal sky and the mirror samples the nominal
    // backdrop. Only the terrain visibility raster needs an off-axis camera.
    if (pixelPhase && this.directTerrainMode && this.freePixelMotion && !bandColumns && side === 'A') {
      const scale = this.pixelMotionScale || 1;
      this.partitionPixelOffset = terrainProjectionPhase(this.camera, p.view.camera,
        Math.round(this.size.width/scale), Math.round(this.size.height/scale), frame.scenicViewport);
      if (this.partitionPixelOffset) applyPartitionPixelOffset(this.camera, this.partitionPixelOffset);
    }
    const shift = this.partitionPixelOffset, phaseX = shift?.x ?? 0, phaseY = shift?.y ?? 0;
    this._updateForestDetail(p, frame, this.camera, this.size.width, this.size.height, 'main');
    const softForest = Object.values(p.forest?.counts || {}).some(n => n > 0);
    this.camera.layers.set(0);
    if (!softForest) this.camera.layers.enable(3);
    const sun = pass === 'far' ? this._shaftSource(frame) : null;
    const source = sun && shift ? { ...sun, xFrac: sun.xFrac-phaseX, yFrac: sun.yFrac-phaseY } : sun;
    const forestDepth = p.uniforms.uNarrativeInk.value >= .005
      || !!(source && this.shafts);
    const opaqueKey = this.singleStage ? JSON.stringify([frame.generation, frame.frameId, frame.occurrenceId, viewId, this.contextEpoch, phaseX, phaseY]) : null;
    let opaque = this.singleStage && this.pixelated && this.reuseOpaqueDepth !== false && !bandColumns && !target.samples
      && softForest && (forestDepth || this.opaqueDepth?.[side]?.key === opaqueKey) && this.residency && target.depthTexture?.isDepthTexture
      && this.renderer.initRenderTarget && this.renderer.copyTextureToTexture ? this._opaqueDepthTarget(side, target) : null;
    // The backdrop holds the far partition itself: far water reflecting it
    // would feed back into the next copy, so it keeps the ground mirror only.
    if (pass === 'far') p.uniforms.uBackdropAmount.value = 0;
    const depth = this.depthCache[side];
    let groundDrawn = false;
    if (pass === 'far' && p.riseGround?.active) {
      r.setRenderTarget(target);
      r.setClearColor(0x000000, 0);
      r.clear(true, true, false);
      groundDrawn = this._drawRiseGround(p, this.camera);
      r.clear(false, true, false);
      depth.frame = -1;
    }
    if (bandColumns && p.depthScenes) {
      // Travel: this side draws its nearer bands only in some columns (the
      // other side supplies them elsewhere), so its depth pre-pass holds a
      // nearer band only where it is drawn -- otherwise this pass keeps
      // holes shaped like ridges the frame never shows.
      this._travelDepth(p, target, pass, bandColumns, { clear: !groundDrawn });
      depth.frame = -1;
      depth.owned = false;
      depth.content = null;
    } else if (depth.frame !== frame.frameId || depth.view !== viewId || depth.occurrenceId !== frame.occurrenceId
      || phaseX !== (depth.phaseX ?? 0) || phaseY !== (depth.phaseY ?? 0)) {
      r.setRenderTarget(target);
      r.setClearColor(0x000000, 0);
      if (!groundDrawn) r.clear(true, true, false);
      const own = this.ownership?.[side];
      let restored = false;
      if (opaque?.key === opaqueKey && opaque.source === target && opaque.sourceDepth === target.depthTexture && opaque.prepared === p) {
        restored = this._copyOpaqueDepth(opaque.target, target, target);
        if (restored) this.stats.opaqueDepthRestores = (this.stats.opaqueDepthRestores || 0) + 1;
        else { this._releaseOpaqueDepth(side); opaque = null; r.clear(!groundDrawn, true, false); }
      }
      if (!restored) {
        if (own) {
          // Ownership describes real bands only. Inferred backdrop RGB in
          // uncovered samples must never become a false nearer-band mask.
          if (groundDrawn) r.clear(true, false, false);
          this._renderOwnership(p, target, own);
          // Ownership writes color as well as depth. Keep its saved edge
          // texture, then rebuild the inferred backdrop and real-only depth.
          if (groundDrawn) {
            r.clear(true, true, false);
            this._drawRiseGround(p, this.camera);
            r.clear(false, true, false);
            r.render(p.depthScene, this.camera);
            this.stats.depthPasses++;
          }
        }
        else r.render(p.depthScene, this.camera);
        this.stats.depthPasses++;
        if (opaque) {
          if (this._copyOpaqueDepth(target, opaque.target, target)) {
            Object.assign(opaque, { key: opaqueKey, source: target, sourceDepth: target.depthTexture, prepared: p });
            this.stats.opaqueDepthSaves = (this.stats.opaqueDepthSaves || 0) + 1;
          } else this._releaseOpaqueDepth(side);
        }
      }
      depth.owned = !!own;
      // What the target's depth now holds, for the lake layer to copy
      // instead of drawing the terrain again (renderWater).
      depth.content = own ? null : { target, frame: frame.frameId, view: viewId, occurrenceId: frame.occurrenceId, cut: false, detail: p.forestDetailState ?? null };
      depth.frame = frame.frameId;
      depth.view = viewId;
      depth.occurrenceId = frame.occurrenceId;
      depth.phaseX = phaseX;
      depth.phaseY = phaseY;
    }
    // During travel a side's nearer bands draw only in some columns: its
    // seam fill draws there too (below), never over ground the other side
    // owns.
    for (const fm of p.fringeMeshes || []) fm.visible = !bandColumns;
    r.setRenderTarget(target);
    r.setClearColor(0x000000, 0);
    if (!groundDrawn) r.clear(true, false, false);
    p.uniforms.uDiag.value = this.diag === 'markers' && pass === 'far' ? 1 : 0;
    r.render(p.scenes[pass], this.camera);
    if (bandColumns) this._travelFringe(p, target, pass, bandColumns);
    if (softForest) {
      // Accumulate soft crowns over receivers and each other before their
      // hard depth cut: a half-covered front crown must keep the rear colour.
      this.camera.layers.set(1);
      r.render(p.scenes[pass], this.camera);
      // Keep opaque depth for the next partition when nobody consumes the
      // hard crown cut. A combined cut must never masquerade as opaque depth.
      if (forestDepth) {
        this.camera.layers.set(2);
        if (bandColumns && p.depthScenes) this._travelDepth(p, target, pass, bandColumns, { clear: false });
        else r.render(p.depthScene, this.camera);
        depth.frame = -1;
        if (depth.content) depth.content.cut = true;
        this.camera.layers.set(3);
        r.render(p.scenes[pass], this.camera);
      }
    }
    if (this.crestProbeMode && side === 'A' && !bandColumns && this.pixelated) this._probeCrest(frame, target, p, pass);
    this.camera.layers.set(0); this.camera.layers.enable(3);
    // Far is the single solar boundary, before the inserted Dancing Ridge.
    // During travel its depth was just rebuilt with this side's real columns.
    const scattering = source && this.shafts?.render(r, side, source, this.camera, frame.scenicViewport);
    r.setRenderTarget(null);
    const sampleScale = this.freePixelMotion && this.pixelMotionScale > 1 ? this.pixelMotionScale : 1;
    this._setCanvasSize(Math.round(this.size.width / sampleScale), Math.round(this.size.height / sampleScale));
    this._clearCanvas();
    const owned = !bandColumns && depth.owned && this.ownership?.[side];
    this._copyTexture(target.texture, owned ? { own: owned.texture, pass } : null, sampleScale > 1 ? target.depthTexture : null);
    if (scattering && !this.directTerrainMode) this.shafts.compositeToScreen(r, side, source);
    // Whether translucent sky light now shares the returned image with the
    // terrain: an alpha mask taken from it must not trust faint pixels.
    this.lastShafted = !!scattering;
    this.stats.partitions++;
    this.stats.lastPartitionMs = performance.now() - t0;
    if (shift) this.camera.updateProjectionMatrix();
    return this.canvas;
  }

  /** Resolve the already accumulated shaft field at output resolution. The
   * depth guard stays tied to the terrain grid, retaining its hard edges. */
  renderDirectShaft(frame, width, height, { side = 'A' } = {}) {
    const source = this._shaftSource(frame);
    if (!source || !this.shafts?.buffers?.[side] || !this.shafts?.targets?.[side]) return null;
    const r = this.renderer;
    r.setRenderTarget(null); this._setCanvasSize(Math.max(2, Math.round(width)), Math.max(2, Math.round(height)));
    this._clearCanvas(); this.shafts.compositeToScreen(r, side, source);
    return this.canvas;
  }

  _waterRenderTarget(w, h, { capture = false } = {}) {
    const native = !capture && w === this.size.width && h === this.size.height;
    const property = capture ? 'captureWaterTarget' : native ? 'nativeWaterTarget' : 'waterTarget';
    const key = capture ? 'range:water-capture-output' : native ? 'range:water-native-mask' : 'range:water-output';
    if (!this[property] || this[property].width !== w || this[property].height !== h) {
      if (this.residency) this.residency.release(key); else this[property]?.dispose();
      this[property] = null;
      const protect = [...(this.residency?.entries.keys() || [])];
      // Colour, depth and drawing buffer. Never evict the terrain to add water.
      const res = this.residency?.reserve({ key, bytes: w * h * 12, owner: 'range-water-output', protect });
      if (this.residency && !res) return null;
      const target = this._scenicTarget(w, h);
      this[property] = target;
      if (res && !this.residency.commit(res, target, t => {
        t.dispose(); if (this[property] === t) this[property] = null;
      })) { this[property] = null; target.dispose(); return null; }
    }
    return this[property];
  }

  /** Probe this band's crest columns (CrestProbe.js) from its own target. */
  _probeCrest(frame, target, p, pass) {
    try {
      const fine = this.crestProbeMode === 'refined' ? this._crestFineTarget(target) : null;
      if (this.crestProbeMode !== 'refined') this._releaseFineTarget();
      this.crestProbe ||= new CrestProbe(this.THREE, this.renderer);
      this.crestProbe.begin(frame.frameId, target.width, target.height, fine);
      this.crestProbe.useDepth = this.crestProbeMode === 'refined';
      this.crestProbe.band(target, this.camera, p.uniforms?.uHeightRange?.value || null, pass);
    } catch { this.crestProbe?.dispose(); this.crestProbe = null; this.crestProbeMode = null; this._releaseFineTarget(); return; }
    // After the last band: the fine crest (CrestProbe.js), refined probes only.
    if (pass === 'near' && this.crestProbeMode === 'refined') {
      try { this._probeFineCrest(target, p); } catch { /* omit an unavailable output silhouette */ }
    }
  }

  /** The terrain's band and distance at the physical output sampling scale
   *  (FINE_FRAG), read by the crest probe's fine rows (the crest to an
   *  output pixel instead of a grid row) and edge cells (terrain over
   *  terrain at output resolution). One extra pass, flat shading. */
  _probeFineCrest(target, p) {
    const THREE = this.THREE, r = this.renderer;
    if (!this._crestFineTarget(target)) return false;
    p.fineMaterials ||= allWithSlotRise(Object.fromEntries(BANDS.map((band, i) => [band, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: p.ownershipVertexShader || SCENE_VERT, fragmentShader: FINE_FRAG,
      uniforms: p.uniforms, defines: { FINE_BAND: `${i + 1}.0` } })])), p.slotRise);
    if (!p.depthScene) return false;
    const meshes = Object.fromEntries(BANDS.map(band => [band, [].concat(p.depthBandMeshes?.[band] || [])]));
    const layers = this.camera.layers.mask;
    for (const band of BANDS) for (const m of meshes[band]) setTerrainMaterial(m, p.fineMaterials[band]);
    const hidden = [];
    for (const m of Object.values(p.riverDepthMeshes || {})) if (m.visible) { m.visible = false; hidden.push(m); }
    try {
      this.camera.layers.set(0);
      r.setRenderTarget(this._fineTarget);
      r.setClearColor(0x000000, 0);
      r.clear(true, true, false);
      r.render(p.depthScene, this.camera);
    } finally {
      for (const band of BANDS) for (const m of meshes[band]) setTerrainMaterial(m, p.depthMaterial);
      for (const m of hidden) m.visible = true;
      this.camera.layers.mask = layers;
    }
    const ok = this.crestProbe.fine(this._fineTarget);
    r.setRenderTarget(target);
    return ok;
  }

  /** A travel needs its room before the incoming view or side is admitted.
   * Keep the native probe/readback ring: only the unused fine target leaves. */
  setCrestFineSuspended(suspended) {
    const next = !!suspended;
    if (this.crestFineSuspended === next) return;
    this.crestFineSuspended = next;
    if (next) this._releaseFineTarget();
  }

  _releaseFineTarget() {
    const target = this._fineTarget;
    this._fineTarget = null;
    if (this.residency?.entries?.has(CREST_FINE_KEY)) this.residency.release(CREST_FINE_KEY);
    else target?.dispose();
  }

  _crestFineTarget(target) {
    if (this.crestFineSuspended) return null;
    const size = crestFineSize(target, this.crestOutputScale, this.renderer.capabilities?.maxTextureSize ?? 16384);
    if (!size) { this._releaseFineTarget(); return null; }
    const { width: w, height: h } = size;
    if (this._fineTarget?.width === w && this._fineTarget.height === h) return this._fineTarget;
    this._releaseFineTarget();
    // Colour/depth plus compact probe rows, async/sync readbacks, geometry
    // arrays and bounded color scratch. Existing views cannot be evicted.
    const reservation = this.residency?.reserve({ key: CREST_FINE_KEY, bytes: w * h * 8 + w * 96 + 512 * 64 * 4,
      owner: 'range-crest-fine', evictable: false, protect: [...(this.residency?.entries.keys() || [])] });
    if (this.residency && !reservation) return null;
    let fine;
    try {
      const THREE = this.THREE;
      fine = new THREE.WebGLRenderTarget(w, h, { depthBuffer: true, stencilBuffer: false,
        type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      this._fineTarget = fine;
      if (reservation && !this.residency.commit(reservation, fine, resource => {
        resource.dispose(); if (this._fineTarget === resource) this._fineTarget = null;
      })) { this._fineTarget = null; return null; }
      return fine;
    } catch (error) {
      if (reservation) this.residency.releaseReservation(reservation);
      fine?.dispose(); this._fineTarget = null; throw error;
    }
  }

  /** Collect older readbacks before the presenter starts current-frame GPU work. */
  collectCrestProbe() { if (!this.contextLost) this.crestProbe?.collect(); }

  /** This frame's crest probe data, or null: the newest early-collected
   * asynchronous result (live), or this frame's rows read synchronously
   * (`sync`: exports; unsupported/failed async readback). See CrestProbe.read. */
  readCrestProbe(frameId, options = {}) {
    if (!this.crestProbe || this.contextLost) return null;
    try { return this.crestProbe.read(frameId, options); }
    finally { this.renderer.setRenderTarget(null); }
  }

  /** Discard the crest probe's asynchronous results (a new song). Seeks
   * and view changes are found by CrestProbe.read itself. */
  resetCrestProbe() { this.crestProbe?.reset(); }

  releaseCrestProbe() { this.crestProbe?.dispose(); this.crestProbe = null; this._releaseFineTarget(); }

  /** Render water at display resolution against the complete terrain and
   * forest depth. The caller must copy the returned transient canvas before
   * another scene render. A refused allocation leaves the native pass intact. */
  /** The mirror texels this frame's lake can read, or null for all. */
  _mirrorScissor(p, m) {
    // Main's vertex-binned boxes, so the mirror image is unchanged
    // (MirrorScissor.vertexWaterBoxes).
    const boxes = this._waterBoxes(p, 'mirrorBoxes');
    if (!boxes) return null;
    try {
      this.camera.updateMatrixWorld();
      const viewProj = new this.THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).elements;
      return mirrorScissor(boxes, m.matrix.elements, viewProj, liftBounds(p.uniforms), shiverBounds(p.uniforms), m.target.width, m.target.height);
    } catch { return null; }
  }

  /** The view's water boxes (`which`: 'boxes', MirrorScissor.waterBoxes,
   *  or 'mirrorBoxes', vertexWaterBoxes) when they hold every lake
   *  fragment as drawn: in mesh space, so every terrain mesh must draw
   *  untransformed. Null otherwise. */
  _waterBoxes(p, which = 'boxes') {
    const railKey = which === 'mirrorBoxes' ? 'railMirrorBoxes' : 'railBoxes';
    const boxes = p.terrainMode === 'rail' ? p.waterSubsets?.[railKey] ?? p.waterSubsets?.[which] : p.waterSubsets?.[which];
    if (!boxes) return null;
    if (p.waterBoxesPlain === undefined) {
      p.waterBoxesPlain = BANDS.every(band => p.scenes[band].children.every(mesh => !p.waterSubsets.has(mesh.geometry)
        || mesh.matrixWorld.equals(new this.THREE.Matrix4()) && mesh.parent === p.scenes[band] && p.scenes[band].matrixWorld.equals(new this.THREE.Matrix4())));
    }
    return p.waterBoxesPlain ? boxes : null;
  }

  /** Where this frame's lake layer can draw in a `w` x `h` target, or null
   *  (anywhere): the water boxes through the main camera. Only when the
   *  water pass draws nothing but water-subset triangles: every band and
   *  seam geometry has one (else there are no boxes) and no river surface
   *  shares the band scenes. */
  _waterScissor(p, w, h) {
    const boxes = this._waterBoxes(p);
    if (!boxes || Object.keys(p.riverGeometries || {}).length || Object.keys(p.riverFringeGeometries || {}).length) return null;
    try {
      this.camera.updateMatrixWorld();
      const viewProj = new this.THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).elements;
      return waterScissor(boxes, viewProj, liftBounds(p.uniforms), w, h);
    } catch { return null; }
  }

  /** Water-only index geometries for this view's terrain (WaterSubset.js):
   *  a Map from each band or fringe geometry to the geometry renderWater
   *  draws in its place, or null when a geometry keeps its full index. */
  async _buildWaterSubsets(THREE, data, surface, geos, { mappedOnly = false, stale = () => false } = {}) {
    const rgba = surface.texture?.image?.data, g = data?.grid;
    if (!rgba || !g || surface.width !== g.width || surface.height !== g.height || !geos) return null;
    const mask = mappedOnly ? { count: 0 } : createWetMask(surface.width, surface.height);
    // Bounded slices: preparation runs while a song plays.
    if (!mappedOnly) for (let y = 0; y < surface.height; y += 256) {
      fillWetRows(mask, rgba, y, y + 256);
      await yieldToMain();
      if (stale()) return null;
    }
    const subsets = new Map(), boxSources = [];
    let triangles = 0, bytes = 0, complete = true;
    for (const geometry of [...Object.values(geos.geometries || {}), ...Object.values(geos.fringes || {})]) {
      const position = geometry.attributes.position, index = geometry.index;
      if (!position || position.itemSize !== 3 || !index || position.normalized) { complete = false; continue; }
      let aborted = false;
      const table = geometry.userData?.terrainChunks;
      const chunks = table ? { start: table.start, count: table.count, kept: new Uint32Array(table.length) } : null;
      // A tour package's geometry draws one of two ranges (RailDraw.js): its
      // subset keeps both, cut where they start and end.
      const r = geometry.userData?.terrainRanges;
      const cuts = r ? [r.tour[0], r.rail[0] + r.rail[1]] : [];
      const parts = await waterIndexSubsetPartsAsync(position.array, index.array, g, mask, { cuts, chunks,
        pause: async () => { await yieldToMain(); if (stale()) { aborted = true; throw new Error('stale'); } } }).catch(err => { if (aborted) return undefined; throw err; });
      if (aborted || parts === undefined) { for (const sub of subsets.values()) sub.dispose(); return null; }
      const keep = parts?.keep ?? null;
      const ranges = keep && r ? { rail: [0, parts.before[1]], tour: [parts.before[0], keep.length - parts.before[0]] } : null;
      if (!keep) complete = false;
      else boxSources.push({ positions: position.array, rail: ranges ? keep.subarray(0, ranges.rail[1]) : keep, tour: ranges ? keep.subarray(ranges.tour[0]) : keep });
      if (keep) {
        const sub = new THREE.BufferGeometry();
        sub.setAttribute('position', position);
        sub.setIndex(new THREE.BufferAttribute(keep, 1));
        sub.boundingSphere = geometry.boundingSphere;
        if (ranges) { sub.userData.terrainRanges = ranges; setTerrainDrawMode(sub, 'rail'); }
        // The kept triangles of each tile stay one range, in order: the
        // subset culls by the same tile boxes (TerrainChunks.js).
        const subTable = chunks && chunks.kept.reduce((n, k) => n + k, 0) === keep.length ? subsetChunkTable(table, chunks.kept) : null;
        setChunks(sub, subTable);
        subsets.set(geometry, sub);
        triangles += keep.length / 3; bytes += keep.byteLength;
      }
      await yieldToMain();
      if (stale()) { for (const sub of subsets.values()) sub.dispose(); return null; }
    }
    subsets.triangles = triangles; subsets.bytes = bytes;
    if (complete) {
      const sources = (mode) => boxSources.map(({ positions, [mode]: index }) => ({ positions, index }));
      subsets.boxes = waterBoxes(sources('tour'));
      subsets.railBoxes = waterBoxes(sources('rail'));
      subsets.mirrorBoxes = vertexWaterBoxes(sources('tour'));
      subsets.railMirrorBoxes = vertexWaterBoxes(sources('rail'));
    }
    return subsets;
  }

  /** The depth record of `side`'s target when it holds exactly this
   *  frame's plain depth pre-pass (terrain, rivers and tree cores; `cut`
   *  when the trees' crown cut is in it too), single-sampled with a depth
   *  texture. Null otherwise. */
  _sharedDepth(side, frame, viewId) {
    const target = side === 'B' ? this.sideTargets?.B : this.target;
    const depth = this.depthCache?.[side], c = depth?.content;
    if (!c || !target || c.target !== target || target.samples || !target.depthTexture) return null;
    // Water is rendered through the nominal camera, at native or output
    // resolution. A shifted native z buffer describes different rays.
    if (depth.phaseX || depth.phaseY) return null;
    if (c.frame !== frame.frameId || c.view !== viewId || c.occurrenceId !== frame.occurrenceId) return null;
    return c;
  }

  /** Drop the depth record of `side`, or of both sides when none is named:
   *  its target was released, reallocated or had its depth replaced. */
  _forgetDepth(side = null) {
    for (const s of side ? [side] : ['A', 'B']) {
      const c = this.depthCache?.[s];
      if (c) { c.frame = -1; c.content = null; }
    }
  }

  /** Blit `src`'s depth into `dst` (same size, single-sampled, same depth
   *  texture format) and leave `dst` bound. False when that cannot be done;
   *  the caller then draws the depth pre-pass itself. */
  _copyDepth(src, dst) {
    const r = this.renderer, gl = r?.getContext?.(), THREE = this.THREE;
    const a = src?.depthTexture, b = dst?.depthTexture;
    if (!gl?.blitFramebuffer || !r.properties || !a || !b) return false;
    if (src.samples || dst.samples || src.width !== dst.width || src.height !== dst.height
      || a.type !== b.type || a.format !== b.format || (THREE && a.type !== THREE.UnsignedIntType)) return false;
    r.setRenderTarget(dst);
    const from = r.properties.get(src).__webglFramebuffer, to = r.properties.get(dst).__webglFramebuffer;
    if (!from || !to || Array.isArray(from) || Array.isArray(to)) return false;
    // Raw binds, ending with both read and draw on `dst`'s framebuffer:
    // exactly what three.js's state cache recorded for setRenderTarget(dst).
    // The bound target has no scissor, so the blit covers every pixel.
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
    gl.blitFramebuffer(0, 0, src.width, src.height, 0, 0, dst.width, dst.height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to);
    return true;
  }

  renderWater(frame, viewId, width, height, { pass = null, side = 'A', bandColumns = null, capture = false } = {}) {
    const p = this.prepared.get(viewId);
    if (!p || this.contextLost || !this.target || !(width > 0 && height > 0)) return null;
    const w = Math.max(2, Math.round(width)), h = Math.max(2, Math.round(height));
    const outputTarget = (this._waterRenderTarget || RangeScene.prototype._waterRenderTarget).call(this, w, h, { capture });
    if (!outputTarget) return null;
    const r = this.renderer, u = p.uniforms, hidden = [], swapped = [];
    this._setCamera(p.view, frame, p);
    this._setUniforms(p, frame);
    this._prepareMirror(p, frame, side, viewId);
    // At the native grid the side's target already holds this frame's
    // terrain and forest depth (renderPartition): copy it, not redraw it.
    // Only while the trees keep the detail that depth was drawn with: a
    // mirror drawn first here moves it to the mirror camera.
    const record = !capture && !bandColumns && w === this.size.width && h === this.size.height
      ? this._sharedDepth(side, frame, viewId) : null;
    const shared = record && (record.detail ?? null) === (p.forestDetailState ?? null) ? record : null;
    u.uViewportPx.value.set(w, h);
    r.setRenderTarget(outputTarget);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, false);
    // Above the native grid (output resolution, captures) nothing reads
    // this target's depth, and its water lies on the water triangles: the
    // whole pass, depth included, is scissored to where they project, so
    // the chunk culling (TerrainChunks.js) drops all terrain outside it.
    // The native pass keeps its whole depth (the crest probe reads it).
    const above = capture || w !== this.size.width || h !== this.size.height;
    const scissor = above && !bandColumns && p.waterSubsets ? this._waterScissor(p, w, h) : null;
    if (above && this.stats) this.stats.waterScissor = scissor ? scissor.width * scissor.height / (w * h) : 1;
    if (scissor) {
      outputTarget.scissor.set(scissor.x, scissor.y, scissor.width, scissor.height);
      outputTarget.scissorTest = true;
      r.setRenderTarget(outputTarget);
    }
    try {
      // Terrain and the hard forest cut hide water behind land and trees.
      this.camera.layers.set(0); this.camera.layers.enable(2);
      if (shared && this._copyDepth(shared.target, outputTarget)) {
        // Only the trees' hard crown cut (layer 2) can be missing from it.
        if (!shared.cut) { this.camera.layers.set(2); r.render(p.depthScene, this.camera); }
        this.stats.waterDepthCopies = (this.stats.waterDepthCopies || 0) + 1;
      } else if (bandColumns && pass && p.depthScenes) this._travelDepth(p, outputTarget, pass, bandColumns, { clear: false });
      else r.render(p.depthScene, this.camera);
      this.camera.layers.set(0);
      // Non-partitioned forest meshes share layer 0 with terrain, and so do
      // the tour layer's twin cores (ForestGL.js), which its tour shows.
      for (const band of BANDS) for (const list of [p.forest?.byBand?.[band], p.forest?.tour?.byBand?.[band]]) for (const mesh of list || []) {
        hidden.push([mesh, mesh.visible]); mesh.visible = false;
      }
      // Only triangles that can be wet (WaterSubset.js); the rest would
      // discard every fragment.
      if (p.waterSubsets) for (const band of BANDS) for (const mesh of p.scenes[band].children) {
        const sub = mesh.isMesh && p.waterSubsets.get(mesh.geometry);
        if (!sub) continue;
        swapped.push([mesh, mesh.geometry, mesh.visible]);
        mesh.geometry = sub;
        if (!drawnIndexCount(sub)) mesh.visible = false;
      }
      u.uWaterOnly.value = 1;
      for (const band of pass ? [pass] : BANDS) {
        r.render(p.scenes[band], this.camera);
        if (bandColumns) this._travelFringe(p, outputTarget, band, bandColumns);
      }
      u.uWaterOnly.value = 0;
      if (outputTarget.scissorTest) { outputTarget.scissorTest = false; r.setRenderTarget(outputTarget); }
      if (this.crestProbeMode === 'refined' && !capture && !pass && !bandColumns && side === 'A'
        && w === this.size.width && h === this.size.height && this.crestProbe?.frameId === frame.frameId) {
        try { this.crestProbe.water(outputTarget, this.camera); } catch { /* shorelines are optional */ }
      }
      // The output-resolution layer: its dry pixels in wet grid cells (CrestProbe.js, water edge cells).
      if (this.crestProbeMode === 'refined' && !capture && !pass && !bandColumns && side === 'A'
        && w > this.size.width && this.crestProbe?.frameId === frame.frameId) {
        try { this.crestProbe.waterEdges(outputTarget); } catch { /* the shore keeps the grid's steps */ }
      }
      r.setRenderTarget(null);
      this._setCanvasSize(w, h);
      this._clearCanvas();
      this._copyTexture(outputTarget.texture);
      return this.canvas;
    } finally {
      u.uWaterOnly.value = 0;
      outputTarget.scissorTest = false;
      u.uViewportPx.value.set(this.size.width, this.size.height);
      for (const [mesh, visible] of hidden) mesh.visible = visible;
      for (const [mesh, geometry, visible] of swapped) { mesh.geometry = geometry; mesh.visible = visible; }
      this.camera.layers.set(0); this.camera.layers.enable(3);
      r.setRenderTarget(null);
    }
  }

  releaseWaterTarget() {
    if (this.residency) { this.residency.release('range:water-output'); this.residency.release('range:water-native-mask'); this.residency.release('range:water-capture-output'); }
    else { this.waterTarget?.dispose(); this.nativeWaterTarget?.dispose(); this.captureWaterTarget?.dispose(); }
    this.waterTarget = null;
    this.nativeWaterTarget = null;
    this.captureWaterTarget = null;
  }

  /**
   * Render the fixed-ground rock stage for `frame` at the ground backing
   * size and return { canvas, stage } -- the canvas valid until the next
   * render call, the stage carrying exact pool polygons (wet masks).
   */
  renderGround(frame, viewId = frame.viewFromId, { viewport = null } = {}) {
    if (frame.compositions?.[viewId]?.foreground === 'none') return null;
    const p = this.prepared.get(viewId);
    if (!p?.stageGL || this.contextLost) return null;
    const composition = frame.compositions?.[viewId] ?? resolveRangeComposition(p.view);
    if (composition?.foreground === 'none') return null;
    const vp = viewport || frame.groundViewport;
    const w = Math.max(2, Math.round(vp.backingWidth)), h = Math.max(2, Math.round(vp.backingHeight));
    if (!this.groundTarget || this.groundTarget.width !== w || this.groundTarget.height !== h) {
      const key = 'range:ground-target';
      this.releaseShafts();
      this.releaseGroundTarget();
      const res = this.residency?.reserve({ key, bytes: w * h * 8, owner: 'range-targets' });
      if (this.residency && !res) return null;
      const THREE = this.THREE;
      this.groundTarget = new THREE.WebGLRenderTarget(w, h, { depthBuffer: true, stencilBuffer: false,
        minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      if (res) this.residency.commit(res, this.groundTarget, (t) => { t.dispose(); if (this.groundTarget === t) this.groundTarget = null; });
    }
    const bars = compositionBars(frame.groundBars, vp, composition);
    const stage = buildRockStage({ bars, slabCount: composition ? 1 : undefined, width: vp.logicalWidth, height: vp.logicalHeight,
      worldX: frame.worldX, originX: frame.originX, seed: frame.seed });
    const u = p.uniforms;
    // The scene's key light, re-expressed for the stage: from behind and
    // above, on the celestial's side of the frame.
    const THREE = this.THREE;
    // A lightning flash lights the stage from its strike, as it does the land.
    const storm = frame.storm, strike = Math.min(1, (storm?.flash || 0) * 3);
    const at = strike > 0 ? flashScreenPoint(storm, this.skyPan, vp.logicalWidth, vp.logicalHeight) : null;
    const key = at ? { x: frame.light.ground.x + (at.x - frame.light.ground.x) * strike,
      y: frame.light.ground.y + (at.y - frame.light.ground.y) * strike } : frame.light.ground;
    // Stage normals use +Y upward; the recorded ground anchor is Canvas
    // +Y downward. Keep the existing shallow depth/rock calibration.
    const lightDir = new THREE.Vector3((key.x - vp.logicalWidth * .5) / vp.logicalHeight,
      (vp.logicalHeight - key.y) / vp.logicalHeight, -0.45).normalize();
    p.stageGL.update(stage, { width: vp.logicalWidth, height: vp.logicalHeight, frame, lightDir,
      skyZenith: u.uSkyZenith.value, skyHorizon: u.uSkyHorizon.value });
    // The celestial key, tempered for up-facing slab tops (see RockStageGL's
    // ambient note for the measured calibration).
    p.stageGL.uniforms.uKeyColor.value.copy(u.uLightColor.value).multiplyScalar(0.3);
    p.stageGL.uniforms.uDiag.value = this.diag === 'markers' ? 1 : 0;
    const r = this.renderer;
    this._setCanvasSize(w, h);
    r.setRenderTarget(this.groundTarget);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, false);
    r.render(p.stageGL.scene, p.stageGL.camera);
    r.setRenderTarget(null);
    this._clearCanvas();
    this._copyTexture(this.groundTarget.texture);
    return { canvas: this.canvas, stage };
  }

  releaseGroundTarget() {
    if (this.residency) this.residency.release('range:ground-target');
    else this.groundTarget?.dispose();
    this.groundTarget = null;
  }

  _invalidateContext() {
    this._releaseOpaqueDepth();
    this.releaseCrestProbe();
    this.releaseWaterTarget();
    this.releaseShafts();
    this.releaseBackdrop();
    this.releaseMirror('A');
    this.releaseMirror('B');
    if (this.residency) this.residency.release('range:render-target');
    else { this.target?.dispose(); this.ownership?.A?.dispose(); }
    if (this.ownership) this.ownership.A = null;
    this.releaseGroundTarget();
    this._copy?.mesh.geometry.dispose();
    this._copy?.mesh.material.dispose();
    // Retire handles during the lost event, before Three creates the next
    // context epoch. Deleting old buffers/VAOs after restoration is an
    // INVALID_OPERATION on real drivers. Legacy draws while we re-prepare.
    for (const id of [...this.prepared.keys()]) this.release(id);
    this.size = { width: 0, height: 0 };
    this.target = null;
    this.releaseSide('B');
    this._forgetDepth();
  }

  snapshot() {
    return {
      prepared: [...this.prepared.keys()], pending: [...this.pending.keys()], contextLost: this.contextLost,
      rivers: [...this.prepared.values()].filter(p => p.view.rivers).map(p => ({ viewId: p.view.id, ...p.riverStats })),
      buildAdmission: { requestedBytes: 0, admittedBytes: 0, denials: 0, peakBytes: 0, ...this.buildAdmission },
      windows: [...this.prepared.values()].filter(p=>p.windowCache).map(p=>({id:p.view.id,index:p.windowIndex,resident:[...p.windowCache.resident.keys()],detail:p.activeWindow?.detail,coverage:p.windowCoverage,note:p.windowNote,stats:p.stats,forestDetail:p.forestDetailViews})),
      size: { ...this.size }, stats: { ...this.stats }, terrainCull: { ...this.terrainCull }, forestCull: { ...this.forestCull }, sideB: !!this.sideTargets.B,
      prepareLog: structuredClone(this.prepareLog || {}),
      canopySummary: { requested: this.canopySummary ?? true,
        drawn: Object.fromEntries([...this.prepared.values()].map(p => [p.view.id, p.material?.userData?.canopySummary ?? false])) },
      deformationGradient: { requested: this.deformationGradient,
        drawn: Object.fromEntries([...this.prepared.values()].map(p => [p.view.id, {
          terrain: p.material?.userData?.deformationGradient ?? 'unavailable',
          river: p.riverMaterial?.userData?.deformationGradient ?? null,
        }])) },
      compiledTerrain: { request: { ...this.compiledTerrain?.request }, views: structuredClone(this.compiledTerrain?.views || {}),
        drawn: Object.fromEntries([...this.prepared.values()].map(p => [p.view.id, p.compiled?.representation ?? 'original'])) },
      materialFeatures: { requested: this.materialFeatures || 'reference', drawn: Object.fromEntries([...this.prepared.values()].map(p => [p.view.id, {
        ...(p.materialFeatureStatus || { selected: 'reference', reason: p.compiled ? 'compiled-terrain' : 'off', bytes: 0, width: 0, height: 0 }),
        selected: p.material?.userData?.materialFeatures || 'reference',
        ...(p.materialFeatureStatus?.selected === 'warp' && p.material?.userData?.materialFeatures !== 'warp' ? { reason: 'shader-reference' } : {}),
        material: p.material?.userData?.materialFeatures || 'reference',
      }])) },
      edge: { samples: this.edge?.samples ?? 0, requestedSamples: this.edge?.requestedSamples ?? 0, reason: this.edge?.reason ?? null, capability: this.edge?.capability ?? 0 },
    };
  }

  dispose() {
    this._releaseOpaqueDepth();
    this.releaseCrestProbe();
    this.releaseWaterTarget();
    this.releaseShafts();
    this.releaseBackdrop();
    this.releaseMirror('A');
    for (const id of [...this.prepared.keys()]) this.release(id);
    this.releaseSide('B');
    this.residency?.release('range:render-target');
    this.releaseGroundTarget();
    if (!this.residency) { this.target?.dispose(); this.ownership?.A?.dispose(); }
    this._copy.mesh.geometry.dispose();
    this._copy.mesh.material.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss?.();
  }
}
