// Range v2 presentation boundary (plan §6.2, §7.4). Owns the choice between
// the GPU scene and the legacy painters for each frame, the song's scene
// assignments, the frame snapshot, and the synchronous copy of each GPU
// partition into the authoritative main canvas at its pass boundary. It
// never owns simulation.
//
// Modes: v2 is the default; ?rangeRenderer=legacy opts out (unknown values
// take the default);
// ?rangeView=<id> forces one catalog view for every biome, candidates
// included, and marks the frame forcedCandidate. Any failure -- no WebGL2,
// context loss, 404, bad manifest, decode error, budget denial, stale
// generation -- takes the legacy path for that frame with a recorded
// reason; the cast and music never wait on the GPU.
import { travelSpans } from '../TravelSeam.js';
import { buildRangeFrame, viewportState, scenicProjection, rangeSideFrame } from './RangeFrame.js';
import { compileSceneRailPlan, joinInlandRange, sceneRailPlanFromSnapshot, withSceneRailPace } from '../terrain/SceneRailPlan.js';
import { scenePoseAt, cameraBasis } from '../terrain/SceneTravel.js';
import { loadTourPackage } from '../terrain/TourPackage.js';
import { prepareTourTimeline } from '../terrain/TourRuntime.js';
import { applyCameraMoves, FINALE_MS } from './RangeCamera.js';
import { songprintLandmarks } from './BuildFocus.js';
import { lastAudibleMs } from './EffectsMusic.js';
import { cameraStudioStatus } from './CameraStudio.js';
import { skyTurn, projectRangeCelestials, projectRailCelestials } from './RangeSkyComposition.js';
import { convertLightBetween } from './LightSpace.js';
import { lightDirTo } from '../../render/LightField.js';
import { cyclePhase01, sunScreenFrac } from '../DayNight.js';
import { forcedSceneChoice, sceneViewEligible } from '../terrain/SceneCatalog.js';
import SCENE_CATALOG from '../terrain/sceneCatalogData.js';
import { noteViewShown } from '../terrain/RangeHistory.js';
import { RangeShotTours } from './RangeShotTours.js';
import { AUTO_TOUR_GATE, autoGateEnabled } from './CameraChoice.js';
import { headingPitch, lookDir } from '../terrain/ShotPath.js';
import { RangeCrest, crestBuildOpacity, CREST_GRID_SCAN_LEVEL } from './RangeCrest.js';
import { openingOcean01 } from './BuildOcean.js';
import { sceneTargetBytes, sideTargetBytes } from './RangeRenderPolicy.js';
import { appSettings } from '../../config/appSettings.js';
import { resolveSettings } from '../../config/settingsRegistry.js';

/** Native terrain backing for a full-resolution composition. The selected
 * grid is fitted to the same aspect-preserving output rectangle. */
export function directTerrainViewport(viewport, grid, outputSize) {
  if (!grid || !(outputSize?.width > 0 && outputSize?.height > 0)) return viewport;
  const scale = Math.max(grid.width / outputSize.width, grid.height / outputSize.height);
  return { ...viewport, backingWidth: Math.max(2, Math.round(viewport.backingWidth * scale)),
    backingHeight: Math.max(2, Math.round(viewport.backingHeight * scale)) };
}

// The material grid sets the size of a virtual pixel. A modestly finer
// visibility raster can measure partial coverage of a forest or rock edge.
// Keep output-sized water independent of this optional terrain work.
function coverageScale(native, displayScale, quality, budget) {
  if (quality >= 2 || budget === 'mobile') return 1;
  const maxPixels = 960 * 540;
  return Math.max(1, Math.min(quality === 0 ? 1.5 : 1.25, displayScale,
    Math.sqrt(maxPixels / (native.backingWidth * native.backingHeight))));
}

function hybridWaterScale(output, grid) {
  return Math.min(output.width / grid.width, output.height / grid.height,
    1920 / grid.width, 1080 / grid.height);
}

export const RANGE_RENDERER_MODES = Object.freeze(['legacy', 'v2']);
export const RANGE_DEFAULT_MODE = 'v2';
const ASSET_BASE = new URL('../../assets/range/v2/', import.meta.url).href;
const RUNTIME_URL = new URL('../../vendor/range/three-range.module.js', import.meta.url).href;
const SCENE_URL = new URL('./RangeScene.js', import.meta.url).href;
// Downloading the renderer modules can fail on a flaky (mobile) connection.
// Each load tries again after these waits; a retry adds ?retry=N to the
// top module's URL because the browser keeps a failed module URL failed for
// the life of the page. Once every attempt has failed, live playback tries
// the whole load again after RUNTIME_COOLDOWN_MS.
const RUNTIME_RETRY_MS = Object.freeze([2000, 8000]);
const RUNTIME_COOLDOWN_MS = 60000;
const retryUrl = (url, attempt) => (attempt ? `${url}?retry=${attempt}` : url);

/** ?rangeRenderer=v2|legacy and ?rangeView=<id>. Default v2.
 *  ?rangeTour=shots (the default) plays approved and enabled experimental shot tours,
 *  =off keeps every authored rail, =tetons forces the Teton highway tour;
 *  the choice persists as localStorage 'range-tour'. ?rangeShots=all lets
 *  other candidate shot libraries play, for review only. In shots mode a planned
 *  tour plays only where it beats the rail for the song (CameraChoice.js);
 *  ?rangeTourGate=off plays every planned tour. */
export function resolveRangeMode(search, storage = null) {
  // Without arguments: the page's settings store. With an explicit search
  // (and optional storage), that input alone, as before the registry.
  let v;
  if (search === undefined && storage === null) v = appSettings().values;
  else {
    let store = storage;
    if (!store) { try { store = globalThis.localStorage ?? null; } catch { store = null; } }
    const { entries } = resolveSettings({ search: search ?? '', storage: store, ids: RANGE_MODE_SETTINGS });
    v = Object.fromEntries(RANGE_MODE_SETTINGS.map(id => [id, entries[id].value]));
  }
  const tour = v.rangeTour === 'tetons' ? 'tetons' : null;
  return {
    mode: tour ? 'v2' : RANGE_RENDERER_MODES.includes(v.rangeRenderer) ? v.rangeRenderer : RANGE_DEFAULT_MODE,
    forcedViewId: tour ? 'teton-range-tour' : v.rangeView || null, diag: v.rangeDiag ? 'markers' : null, tour,
    // rangeTourIntended lets a tour shot framed by an alternative try its
    // intended subject. It replaces an accepted subject, so it is opt-in.
    upgradeIntended: !!v.rangeTourIntended, shots: !tour && v.rangeTour !== 'off', shotCandidates: !!v.rangeShots,
  };
}
const RANGE_MODE_SETTINGS = ['rangeRenderer', 'rangeView', 'rangeDiag', 'rangeTour', 'rangeTourIntended', 'rangeShots'];

/** Which legacy range layer's travel timing each partition follows. */
const PASS_LAYER = { far: 'L2', mid: 'L4', near: 'L5' };

/** Heard seconds over which a view that finishes preparing after legacy
 *  scenery was already on screen fades in over it, instead of replacing the
 *  painted ranges in one frame. */
export const ARRIVAL_SEC = 1.2;
// A view refused room is tried again after this long (wall clock).
export const BUDGET_RETRY_MS = 1000;
export const ASSET_RETRY_MS = Object.freeze([2000, 8000]);
/** Shared tour-package download retries. Integrity/decode errors stay final. */
export async function retryAssetDownload(load, { signal = null, delaysMs = ASSET_RETRY_MS } = {}) {
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) throw new Error('asset download aborted');
    try { return await load(); }
    catch (error) {
      if (error?.reason !== 'http' || attempt >= delaysMs.length || signal?.aborted) throw error;
      await new Promise((resolve, reject) => {
        const abort = () => { clearTimeout(timer); reject(new Error('asset download aborted')); };
        const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, delaysMs[attempt]);
        signal?.addEventListener('abort', abort, { once: true });
      });
    }
  }
}

// Feather bands across a view-to-view travel seam (the legacy strips use
// TRAVEL_BANDS = 4; on real terrain four steps read as vertical stripes).
export const V2_TRAVEL_BANDS = 16;

/** Residency key of the travel composition buffer (one stage-sized canvas
 *  the two sides are blended in before the single copy to the stage). */
export const TRAVEL_SCRATCH_KEY = 'range:travel-scratch';
const WATER_LAYER_KEY = 'range:water-layer';
const ARRIVAL_LAYER_KEY = 'range:direct-arrival';
const WATER_EFFECT_MASK_KEY = 'range:water-effect-mask';
const WATER_SHORE_MASK_KEY = 'range:water-shore-mask';
const NEAR_OCCLUSION_KEY = 'range:near-occlusion-mask';
const WATER_CAPTURE_KEY = 'range:water-capture-layer';

const fade01 = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

/** The drawImage source rectangle holding a scene render: the scene's
 *  drawing buffer can be larger than the render (RangeScene._setCanvasSize). */
function sceneRect(scene, image) {
  return scene?.imageRect ? scene.imageRect(image) : { x: 0, y: 0, width: image.width, height: image.height };
}

/** Draw a scene render (only its filled region) into dx, dy, dw, dh. */
function drawScene(ctx, scene, image, dx, dy, dw, dh) {
  const r = sceneRect(scene, image);
  ctx.drawImage(image, r.x, r.y, r.width, r.height, dx, dy, dw, dh);
}

/** Make every nonzero alpha in `mask` (the canvas `ctx` draws into) fully
 *  opaque, on the GPU: eight additive self-blits double every alpha eight
 *  times, so any coverage of at least 1/255 saturates to 255 and zero stays
 *  zero -- the same alpha as reading the pixels back and setting them,
 *  without the readback. That readback (getImageData on a GPU-backed canvas,
 *  every frame a lake was in view) made the CPU wait for the GPU to finish
 *  everything queued so far. Colour channels are not preserved; callers use
 *  the result as an alpha mask only. */
export function saturateMaskAlpha(ctx, mask) {
  try {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = false;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 8; i++) ctx.drawImage(mask, 0, 0);
    ctx.restore();
    return true;
  } catch {
    try { ctx.restore(); } catch { /* the mask is simply not used */ }
    return false;
  }
}

function defaultCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

/** A view's shot tour, unless the scene prepared the view for its rail
 *  alone (its tour does not fit this device): then it plays its rail. It
 *  reads only the presentation's scene and shot tours. */
export function shotTimelineOf(presentation, viewId) {
  return presentation.scene?.prepared?.get?.(viewId)?.railOnly ? null : presentation.shots.timeline(viewId);
}

export class RangePresentation {
  constructor({ mode = 'legacy', forcedViewId = null, tour = null, shots = true, shotCandidates = false, upgradeIntended = false, diag = null, residency = null, budget = 'desktop',
    loadRuntime = (attempt) => import(retryUrl(RUNTIME_URL, attempt)),
    loadScene = (attempt) => import(retryUrl(SCENE_URL, attempt)),
    retryDelaysMs = RUNTIME_RETRY_MS, cooldownMs = RUNTIME_COOLDOWN_MS, sceneFactory = null, catalog = SCENE_CATALOG, assetBase = ASSET_BASE,
    makeCanvas = defaultCanvas, shotTours = null } = {}) {
    this.mode = mode;
    this.forcedViewId = forcedViewId;
    this.tourMode = tour;
    this.upgradeIntended = !!upgradeIntended;
    // Scenic shot tours exclude the forced Teton highway tour.
    this.shots = shotTours || new RangeShotTours({ enabled: shots && !tour, allowCandidates: shotCandidates, assetBase, residency,
      gate: autoGateEnabled() ? AUTO_TOUR_GATE : null });
    this.cameraTourActive = false;
    this.tour = null;
    this.tourData = null;
    this._tourAbort = null;
    this._tourPreparation = { state: tour ? 'idle' : 'off', generation: 0, reason: null };
    this.diag = diag;
    this.residency = residency;
    this.budget = budget;
    this.catalog = catalog;
    this.assetBase = assetBase;
    this._loadRuntime = loadRuntime;
    this._loadScene = loadScene;
    this._retryDelaysMs = retryDelaysMs;
    this._cooldownMs = cooldownMs;
    this._runtimeRetryAt = null; // ms: a failed download is tried again then
    this._three = null; // the Three.js module, once downloaded
    this.runtimeAttempts = 0;
    this._sceneFactory = sceneFactory;
    this._makeCanvas = makeCanvas;
    this.exportMode = false;
    // Set by the presenting renderer each frame: a pixel-grid look.
    this.pixelated = false;
    this.pixelPolicy = null;
    // Travel: the composition buffer and the incoming side's own fade-in
    // (a view that becomes ready after the travel has started).
    this._scratch = null;
    this._scratchBytes = 0;
    this._incomingJoin = null; // { id, tSec } | null
    this.incomingFade = 1;
    this._handoff = null; // { outgoing, incoming } views while a late join fades
    this._waitedFor = null; // incoming view id a travel frame drew without
    this.waterLayer = null;
    this.waterOutputSize = null;
    // Crest line and shorelines (RangeCrest.js), set by the presenting
    // renderer each frame: enabled only for the separate pixel composite.
    this.crestEnabled = false;
    this._crestScan = false;
    this.crest = new RangeCrest({ makeCanvas, residency });
    this.scene = null;
    this.runtimeState = mode === 'v2' ? 'idle' : 'off'; // idle | loading | ready | failed | off
    this._runtimeEpoch = 0; // see _ensureRuntime
    this.generation = 0;
    this.sceneByBiome = null;
    this.railPlan = null;
    this._sideFrames = null;
    this.forced = forcedViewId ? forcedSceneChoice(catalog, forcedViewId) : null;
    this.frame = null;
    this.frameInputs = null;
    this.active = false;
    this.reason = mode === 'v2' ? 'not-started' : 'legacy-mode';
    this.failures = new Map(); // viewId -> reason (not retried this generation)
    // Budget pressure normally retries once room may have been freed, and
    // the biome still counts as covered. The explicit Dual Summits stage
    // instead yields to its catalog fallback after repeated refusals.
    this._preparing = new Map();
    this.assetFailures = new Map();
    this._budgetRefusalAt = new Map();
    this._signatureBudgetRefusals = new Map();
    this.deferred = new Map(); // viewId -> retry-at (ms)
    this._needed = new Set(); // views this frame wanted on screen but lacked
    this._wants = []; // every view this frame wanted (both travel sides)
    this.onBudgetRefusal = null; // (viewId) => void: free fallback scenery
    this.shown = new Set();
    this.frameId = 0;
    // last*: the most recent pass. frame*: every pass of the current frame
    // (scenic partitions and the rock stage, both travel sides), summed.
    this.timings = { lastCopyMs: 0, lastPartitionMs: 0, frameId: 0, frameRenderMs: 0, frameCopyMs: 0 };
    // Arrival fade (ARRIVAL_SEC): 1 = the GPU scene fully replaces legacy.
    this.arrival = 1;
    this._legacyShown = false;
    this._arrivalStartSec = null;
  }

  /** True while the scene is fading in over legacy scenery that is still
   *  drawn underneath it. */
  get arriving() { return this.active && this.arrival < 1; }

  get enabled() { return this.mode === 'v2'; }

  get cameraSchedule() { return this.railPlan?.snapshot ?? null; }

  /** Run owners provide the committed heard high-water; draws never commit. */
  setRailPace(multiplier, committedThroughMs) {
    if (this.railPlan) this.railPlan = withSceneRailPace(this.railPlan, multiplier, committedThroughMs);
    return this.cameraSchedule;
  }

  /** 'tetons' forces the highway tour, 'shots' plays shot tours, null keeps
   *  every authored rail. */
  setTourMode(tour, { terrain = null, mgr = null } = {}) {
    this.dispose();
    this.shots.enabled = tour === 'shots';
    tour = tour === 'tetons' ? 'tetons' : null;
    this.tourMode = tour;
    this.forcedViewId = tour ? 'teton-range-tour' : null;
    this.forced = tour ? forcedSceneChoice(this.catalog, this.forcedViewId) : null;
    this.setSong({ terrain, mgr, generation: this.generation + 1 });
  }

  /** A new song (or world): new generation, new assignments. Pending work
   *  of the previous generation is cancelled; its late results never land. */
  setSong({ terrain = null, mgr = null, generation = this.generation + 1, exportMode = false, cameraContinuation = null,
    cameraSchedule = null, requestedMultiplier = 3, cameraRefineThroughMs = null } = {}) {
    // Replays may reuse the load generation, but every reset supersedes
    // readiness loops that were preparing the previous song's views.
    this._readinessOwner = {};
    this._returningRange = null;
    // Every song (a replay too) is a new crest timeline: asynchronous probe
    // results of the previous one, in flight or finished, are discarded.
    this._crestTimeline = (this._crestTimeline || 0) + 1;
    this.scene?.resetCrestProbe?.();
    this.stage = null;
    this.active = false;
    this.frame = null;
    this.viewId = null;
    this.incomingViewId = null;
    // A new song does not repair a failed renderer. Keep its useful error
    // until the runtime itself retries or is recreated by a mode change.
    if (this.runtimeState !== 'failed') this.reason = this.enabled ? 'not-started' : 'legacy-mode';
    if (this.tourMode || this.residency?.cancelled?.has(generation)) generation = Math.max(generation, this.generation + 1);
    // A recreated Landscape starts at zero while the shared ledger keeps
    // generations cancelled by earlier world switches.
    while (this.residency?.cancelled?.has(generation)) generation++;
    const previous = this.generation;
    if (this._tourCpuKey) this.residency?.release(this._tourCpuKey);
    if (this.tourMode) this.scene?.release('teton-range-tour');
    this.generation = generation;
    this._tourAbort?.abort();
    this._tourPromise = null;
    this.tour = null;
    this.tourData = null;
    this._tourSections = mgr?.sections;
    // The song's manager, for the composed stage's rise diagnostics.
    this._riseMgr = mgr || null;
    this._tourPreparation = { state: this.tourMode ? 'idle' : 'off', generation, reason: null };
    this._replanAbort?.abort();
    // Export draws frames on request and waits for readiness: never fades,
    // never counts as the listener having seen a view.
    this.exportMode = !!exportMode;
    this._incomingJoin = null;
    this.incomingFade = 1;
    this._handoff = null;
    this._waitedFor = null;
    // Generation-local failures go before the rail plan resolves choices:
    // a replay retries a composed range that failed last time.
    this.failures.clear();
    this.deferred.clear();
    this.assetFailures.clear();
    this.sceneByBiome = terrain?.sceneByBiome || null;
    const restored = cameraSchedule ? sceneRailPlanFromSnapshot(cameraSchedule) : null;
    this.railPlan = restored && !Number.isFinite(cameraRefineThroughMs) ? restored : mgr ? compileSceneRailPlan({
      sections: mgr.sections, choiceFor: biome => this._choiceFor(biome), durationMs: mgr.durationMs,
      curves: mgr.energyCurves, response: mgr.world?.response, seed: mgr.songSeed, worldId: mgr.worldId,
      requestedMultiplier, previous: restored, committedThroughMs: cameraRefineThroughMs ?? -1,
      songprint: terrain?.songprint, songprintAdmittedMs: mgr.songprintAdmittedMs ?? 0,
      songprintThroughMs: terrain?.songprint ? lastAudibleMs(mgr.energyCurves, mgr.durationMs) - FINALE_MS : 0,
    }) : restored;
    this._sideFrames = null;
    this._preparing.clear();
    this._budgetRefusalAt.clear();
    this._signatureBudgetRefusals.clear();
    this._needed.clear();
    this._wants = [];
    this.shown.clear();
    this.arrival = 1;
    this._legacyShown = false;
    this._arrivalStartSec = null;
    // A saved/title preference has no song to plan yet. Other worlds keep
    // the preference, but must not spend memory on a camera they never draw.
    const ownsTour = this.tourMode && mgr?.durationMs > 0 && (!mgr.world?.kind || mgr.world.kind === 'alpine');
    if (ownsTour && !this.forced?.view?.tourManifestUrl) {
      const reason = this.forced?.fallbackReason || 'Teton tour files are not available in this version';
      this._tourPreparation = { ...this._tourPreparation, state: 'failed', reason };
      this.failures.set(this.forcedViewId || 'teton-range-tour', reason);
    }
    if (ownsTour && this.forced?.view?.tourManifestUrl) {
      const view = this.forced.view, controller = new AbortController();
      this._tourAbort = controller;
      this._tourPreparation = { ...this._tourPreparation, state: 'loading' };
      this._tourCpuKey = `range:tour-cpu:${generation}`;
      const reservation = this.residency?.reserve({ key: this._tourCpuKey, bytes: 80 * 1024 ** 2, owner: 'range-tour-cpu', generation });
      const load = this.residency && !reservation ? Promise.reject(new Error('No room to plan the tour')) : retryAssetDownload(() => loadTourPackage(new URL(view.tourManifestUrl, this.assetBase).href,
        { signal: controller.signal, expectManifestSha256: view.tourManifestSha256, terrainViewId: view.id }), { signal: controller.signal })
      ;
      this._tourPromise = load
        .then(async pkg => {
          if (controller.signal.aborted || this.generation !== generation) return;
          this._tourPreparation = { ...this._tourPreparation, state: 'planning' };
          const tour = await prepareTourTimeline(pkg.data, mgr, { signal: controller.signal, upgradeIntended: this.upgradeIntended });
          if (controller.signal.aborted || this.generation !== generation) return;
          if (reservation) {
            if (!this.residency.commit(reservation, { data: pkg.data, tour })) throw new Error('Tour planning memory reservation is no longer available');
            this.residency.shrink(reservation.key, 32 * 1024 ** 2);
          }
          this.tour = tour; this.tourData = pkg.data;
          this._tourPreparation = { ...this._tourPreparation, state: 'ready' };
          this.forced = { ...this.forced, view: { ...view, tour } };
          this.scene?.release(view.id);
        }).catch(error => {
          if (controller.signal.aborted || this.generation !== generation) return;
          if (reservation) this.residency?.releaseReservation(reservation);
          const reason = `tour: ${error.message}`;
          this._tourPreparation = { ...this._tourPreparation, state: 'failed', reason };
          this.failures.set(view.id, reason);
          this._availabilityChanged();
          console.warn('[range tour] preparation failed', error);
        });
    }
    // Shot tours: libraries and per-song plans for the views this song may
    // show. A rebuild of the same song in place carries its committed camera.
    this.cameraTourActive = false;
    this.shots.setSong({ mgr, views: this._songViews(), choiceFor: (biome) => this._choiceFor(biome),
      generation, exportMode: this.exportMode, continuation: cameraContinuation, occurrences: this.railPlan?.occurrences });
    // Views the new song still wants move to its generation before the old
    // one is cancelled; everything else of the old song is released.
    const keep = new Set(this._wantedViewIds());
    if (this.scene) {
      for (const [id, p] of [...this.scene.prepared]) {
        if (keep.has(id) && !p.view?.tour) {
          // The new song decides the camera again (_beginScenic, once its
          // plan settles); until then the view is back on its rail.
          this.scene.setCameraTour?.(id, null);
          p.generation = generation;
          this.residency?.retag(p.gpuKey, generation);
          this.residency?.retag(p.cpuKey, generation);
        } else this.scene.release(id);
      }
    }
    if (this.residency && previous && previous !== generation) this.residency.cancelGeneration(previous);
  }

  /** Prepare a late stage alongside the catalog that is playing. A stop,
   * seek, renderer change or second recording invalidates the offer. */
  offerReturningRange(ready, onAdmit) {
    if (this.exportMode || this.forced || !this.enabled) return;
    const owner = this._readinessOwner;
    ready.then(terrain => {
      if (!terrain || owner !== this._readinessOwner) return;
      const view = terrain.sceneByBiome.get(terrain.home)?.view;
      if (view?.songRange?.plan.inland) this._returningRange = { terrain, view, onAdmit };
    }).catch(err => console.warn('[song range] keeping the catalog approach', err));
  }

  _admitReturningRange(mgr, heardMs) {
    const arriving = this._returningRange;
    if (!arriving) return;
    const { view, terrain, onAdmit } = arriving;
    if (this.failures.has(view.id)) {
      this._returningRange = null;
      return;
    }
    this._prepare(view);
    if (!this.scene.isReady(view.id)) return;
    const highWater = Math.max(heardMs, this.shots.heardThroughMs || 0);
    const plan = joinInlandRange(this.railPlan, { view, home: terrain.home, mgr, heardMs: highWater });
    this._returningRange = null;
    if (!plan) return;
    this.railPlan = plan;
    this.sceneByBiome = terrain.sceneByBiome;
    mgr.songTerrain = terrain;
    mgr.songprintAdmittedMs = highWater;
    this.shots.occurrences = plan.occurrences;
    onAdmit(terrain, plan.snapshot, highWater, {
      previous: mgr.landscapeScore ?? null, committedThroughMs: (mgr.tSec || 0) * 1000,
      catalogViewId: plan.occurrences.at(-2)?.viewId,
    });
  }

  _choiceFor(biome) {
    if (this.forced) return this.forced;
    const choice = this.sceneByBiome?.get?.(biome) || null;
    // A composed song range that failed to prepare yields to the catalog
    // view it replaced (RangeLibrary.songRangeChoice).
    return choice?.songRange && this.failures.has(choice.view.id) ? choice.fallback || null : choice;
  }

  /** The song's composed-range choice that owns a view id, if any. */
  _songRangeChoice(viewId) {
    for (const c of this.sceneByBiome?.values?.() || []) if (c?.songRange && c.view?.id === viewId) return c;
    return null;
  }

  /** The view a biome's caption should name, when v2 will draw it. */
  captionViewFor(biome) {
    if (!this.enabled || this.runtimeState === 'failed') return null;
    const v = this._choiceFor(biome)?.view;
    return v && !this.failures.has(v.id) ? v : null;
  }

  /** Whether v2 is expected to draw this biome's scenery, so the legacy
   *  strip set for it is only a fallback and need not be baked ahead. */
  coversBiome(biome) {
    return !!this.captionViewFor(biome);
  }

  _wantedViewIds() {
    return this._songViews().map(view => view.id);
  }

  /** Load the GPU runtime. Each load belongs to a runtime epoch (distinct
   *  from the song generation); dispose() starts a new one, so a load that
   *  settles after its presentation was disposed or reloaded never
   *  publishes: a late scene is disposed exactly once and a late failure is
   *  ignored. */
  async _ensureRuntime() {
    if (this.runtimeState !== 'idle') return;
    const epoch = ++this._runtimeEpoch;
    const current = () => epoch === this._runtimeEpoch;
    const recovering = this._runtimeRetryAt != null;
    this.runtimeState = 'loading';
    this._runtimeRetryAt = null;
    let downloaded = false;
    let scene;
    try {
      if (this._sceneFactory) scene = await this._sceneFactory();
      else {
        const [THREE, { RangeScene }] = await this._downloadRuntime();
        downloaded = true;
        if (!current()) return;
        scene = new RangeScene({ THREE, residency: this.residency, budget: this.budget, diag: this.diag });
      }
    } catch (err) {
      if (!current()) return;
      this.runtimeState = 'failed';
      this.reason = `runtime-unavailable: ${err?.message || err}`;
      // Only a failed download is worth another try; a renderer that could
      // not start (no WebGL2) would fail the same way again.
      if (!this._sceneFactory && !downloaded) this._runtimeRetryAt = Date.now() + this._cooldownMs;
      this._availabilityChanged();
      console.warn('[range v2] renderer unavailable; legacy Range continues', err);
      return;
    }
    if (!current()) {
      if (scene && scene !== this.scene) {
        try { scene.dispose?.(); } catch (err) { console.warn('[range v2] stale runtime dispose failed', err); }
      }
      return;
    }
    this.scene = scene;
    this.runtimeState = 'ready';
    if (recovering) this._availabilityChanged();
  }

  /** The Three.js bundle and the RangeScene module, each download tried
   *  again after the RUNTIME_RETRY_MS waits before the load gives up. A
   *  module that already arrived is kept, never fetched a second time. */
  async _downloadRuntime() {
    for (let i = 0; ; i++) {
      const attempt = this.runtimeAttempts++;
      try {
        this._three ||= await this._loadRuntime(attempt);
        return [this._three, await this._loadScene(attempt)];
      } catch (err) {
        if (i >= this._retryDelaysMs.length) throw err;
        console.warn(`[range v2] renderer download failed (attempt ${attempt + 1}); retrying`, err);
        await new Promise((r) => setTimeout(r, this._retryDelaysMs[i]));
      }
    }
  }

  _prepare(view, now = Date.now()) {
    if (view.tourManifestUrl && !this.tour) return;
    if (view.tourManifestUrl) view = { ...view, tour: this.tour };
    if (!this.scene || this.scene.contextLost || this.failures.has(view.id) || this._preparing.has(view.id)) return;
    if (this.scene.isReady(view.id)) {
      const prepared = this.scene.prepared?.get(view.id);
      // Turning weather on for a retained view should prepare landmarks
      // before playback reaches the first clearing.
      if (this._riseMgr?.songprintAtmosphere && prepared?.mistFlow?.field && prepared.songprintLandmarks == null) {
        prepared.songprintLandmarks = songprintLandmarks(prepared.data, view, { waterLevelM: prepared.waterLevelM });
      }
      this.shots.terrainReady?.(view.id, prepared);
      return;
    }
    // A shot-tour view is prepared for its library's camera footprint, so
    // it waits (briefly) for the library; without one it keeps its rail.
    view = this.shots.prepareView(view);
    if (!view) return;
    const retryAt = this.deferred.get(view.id);
    if (retryAt != null && now < retryAt) return;
    this.deferred.delete(view.id);
    const gen = this.generation, preparation = {};
    this._preparing.set(view.id, preparation);
    const withSongprint = !!this._riseMgr?.songTerrain?.songprint || this._riseMgr?.songprintAtmosphere === true;
    this.scene.prepare(view, { generation: gen, withSongprint, baseUrl: this.assetBase, scenicViewport: this.frameInputs?.scenicViewport,
      pixelated: !!this.pixelated,
      pixelHeightPx: this.detailHeightPx ?? this.pixelPolicy?.grid?.height ?? null,
      tourData: this.tourData, tourCpuKey: this._tourCpuKey, isCurrent: (g) => g === this.generation })
      .then((prepared) => {
        if (gen !== this.generation) return;
        this.assetFailures.delete(view.id);
        this._signatureBudgetRefusals.delete(view.id);
        // A tour the device cannot hold: the view keeps its rail this song.
        if (prepared?.railOnly && view.cameraPaths) this.shots.keepRail?.(view.id, `rail kept: ${prepared.railOnly}`);
        else this.shots.terrainReady?.(view.id, prepared);
      })
      .catch((err) => {
        if (gen !== this.generation) return; // stale: the new song decides again
        const settledAt = Date.now();
        if (err?.reason === 'context-lost') {
          // Context availability gates preparation. A restored context can
          // retry immediately; it must not inherit the budget cooldown.
          this.deferred.set(view.id, settledAt);
          return;
        }
        if (err?.reason === 'http') {
          const failures = (this.assetFailures.get(view.id) || 0) + 1;
          this.assetFailures.set(view.id, failures);
          if (failures <= ASSET_RETRY_MS.length) {
            this.deferred.set(view.id, settledAt + ASSET_RETRY_MS[failures - 1]);
            return;
          }
        }
        if (err?.reason === 'budget') {
          if (this._signatureBudgetRefused(view, err)) return;
          // No room right now (other views still pending or pinned): try
          // again shortly instead of dropping the biome to legacy for good,
          // and let the owner free fallback scenery the retry can use.
          this.deferred.set(view.id, Date.now() + BUDGET_RETRY_MS);
          this._budgetRefused(view.id, settledAt);
          return;
        }
        const reason = err?.reason ? `${err.reason}: ${err.message}` : String(err?.message || err);
        this.failures.set(view.id, reason);
        console.warn(`[range v2] ${view.id} unavailable; legacy Range for its sections`, err);
        this._availabilityChanged();
      }).finally(() => {
        if (this._preparing.get(view.id) === preparation) this._preparing.delete(view.id);
      });
  }

  /** A signature stage has a cheaper catalog fallback. Both preparation and
   * target allocation must yield to it after repeated denial. */
  _signatureBudgetRefused(view, error) {
    if (view.signaturePerformance !== 'dual-summits') return false;
    const refusals = (this._signatureBudgetRefusals.get(view.id) || 0) + 1;
    this._signatureBudgetRefusals.set(view.id, refusals);
    if (refusals < 3) return false;
    this.deferred.delete(view.id);
    this.failures.set(view.id, `budget: Dual Summits unavailable after ${refusals} budget refusals: ${error.message}`);
    this._availabilityChanged();
    return true;
  }

  _budgetRefused(viewId, now = Date.now()) {
    if (now < (this._budgetRefusalAt.get(viewId) ?? -Infinity) + BUDGET_RETRY_MS) return;
    this._budgetRefusalAt.set(viewId, now);
    try { this.onBudgetRefusal?.(viewId, { preserveVisible: true }); }
    catch (err) { console.warn('[range v2] budget reclaim failed', err); }
  }

  /** A view (or the renderer) became unavailable: whoever named scenic
   *  views in captions rebuilds them, so a legacy fallback is never
   *  credited as the scenic location. */
  _availabilityChanged() {
    try { this.onAvailabilityChange?.(); } catch (err) { console.warn('[range v2] caption refresh failed', err); }
  }

  /** Prepares the song's views one at a time in song order, keeping those
   *  already prepared resident, until one no longer fits the budget: the
   *  opening view is always attempted first, and later views are prepared
   *  as their sections approach (live) or by settle() (export). Resolves
   *  with the snapshot. Live playback uses currentFrameOnly to await the
   *  runtime/tour, then draws and settles just its destination. Preparing
   *  every view at once let later biomes' pending
   *  reservations crowd out the view actually on screen. */
  async whenReady({ timeoutMs = 60000, signal = null, currentFrameOnly = false } = {}) {
    const owner = this._readinessOwner;
    const check = () => {
      if (signal?.aborted || this._readinessOwner !== owner)
        throw Object.assign(new Error('Landscape readiness superseded'), { name: 'AbortError' });
    };
    check();
    if (!this.enabled) return this.snapshot();
    // The saved preference is idle on the title and in other worlds.
    // Export calls readiness for every world; there is no tour job to await.
    if (this.tourMode && this._tourPreparation.state === 'idle') return this.snapshot();
    if (this.runtimeState === 'idle') { await this._ensureRuntime(); check(); }
    else while (this.runtimeState === 'loading') {
      await new Promise((r) => setTimeout(r, 20));
      check();
    }
    if (this.runtimeState !== 'ready' || this.scene.contextLost) return this.snapshot();
    if (this.tourMode) { await this._tourPromise; check(); }
    if (currentFrameOnly) return this.snapshot();
    const unique = this._songViews();
    const deadline = Date.now() + timeoutMs;
    const ready = [];
    for (const v of unique) {
      check();
      if (Date.now() >= deadline || this.scene.contextLost) break;
      this._prepare(v);
      while (Date.now() < deadline && !this.scene.contextLost && !(this.scene.isReady(v.id) && this.shots.settled(v.id)) && !this.failures.has(v.id)
        && (!this.deferred.has(v.id) || this.deferred.get(v.id) <= Date.now())) {
        await new Promise((r) => setTimeout(r, 25));
        check();
        // A preparation can retire just after a context restores. Retry
        // due work once its old job settles; HTTP/budget backoff stays put.
        this._prepare(v);
      }
      if (this.scene.contextLost || this.deferred.has(v.id)) {
        // Unavailable: this and later views prepare on demand, not now.
        break;
      }
      if (this.scene.isReady(v.id)) ready.push(v.id);
      // Keep what is prepared while the next view reserves its room.
      this.scene.pinView?.(ready);
    }
    check();
    this.residency?.pin?.([]);
    return this.snapshot();
  }

  /** The song's views in song order (the biome order), each once. */
  _songViews() {
    const views = this.railPlan ? this.railPlan.occurrences.map(occurrence => this._viewForOccurrence(occurrence)).filter(Boolean)
      : this.forced?.view ? [this.forced.view]
      : [...(this.sceneByBiome?.values?.() || [])].map((c) => c?.view).filter(Boolean);
    return [...new Map(views.map((v) => [v.id, v])).values()];
  }

  _viewForOccurrence(occurrence) {
    if (this.forced?.view?.id === occurrence?.viewId) return this.forced.view;
    // Composed ranges are not catalog views. A failed one hands its rail
    // progress to the catalog view it replaced, which keeps its own rail.
    const ranged = this._songRangeChoice(occurrence?.viewId);
    if (ranged) return this.failures.has(ranged.view.id) ? ranged.fallback?.view || null : ranged.view;
    return this.catalog.views.find(view => view.id === occurrence?.viewId) || null;
  }

  _railState(side, frame) {
    const state = this.railPlan?.railStateAt(side?.occurrence?.id, frame.timeMs);
    if (!state) return null;
    const view = side.view;
    const prepared = this.scene.prepared?.get(view.id);
    const preview = this.frameInputs.sim.biomes.terrainPreview || !(this.railPlan.snapshot.durationMs > 0);
    const policy = preview ? 'preview' : view.glacier ? 'glacier'
      : prepared?.cameraTour || view.tour || shotTimelineOf(this, view.id) ? 'tour'
      : sceneViewEligible(view) ? 'rail' : 'candidate';
    if (policy === 'rail') {
      if (state.ordinaryProgress01 !== undefined && (view.id !== state.viewId || frame.cameraStudio?.enabled))
        return Object.freeze({ ...state, progress01: state.ordinaryProgress01 });
      return state;
    }
    return Object.freeze({ ...state, policy,
      progress01: policy === 'preview' ? .5 : policy === 'glacier' ? frame.glacier.journey01 : frame.progress01,
      effectiveMultiplier: 1, coverage01: 1, capped: false });
  }

  _deriveSideFrames(key) {
    this._sideFrames = { A: rangeSideFrame(this.frame, this.frame.railSides?.A, key),
      B: this.incomingViewId ? rangeSideFrame(this.frame, this.frame.railSides?.B, key) : null };
  }

  _sideFrame(side = 'A') { return this._sideFrames?.[side] || this.frame; }

  /**
   * Export: after a frame, wait for the views that frame wanted on screen
   * but lacked (still preparing, or refused room while others were
   * pending), retrying a refusal now that the frame's own views are the
   * only ones pinned. Resolves true when it waited -- the caller then
   * redraws the same heard time, which is deterministic -- false when the
   * frame already had everything it needed.
   */
  async settle({ timeoutMs = 120000, attempts = 3, signal = null } = {}) {
    const owner = this._readinessOwner;
    const check = () => {
      if (signal?.aborted || this._readinessOwner !== owner)
        throw Object.assign(new Error('Landscape readiness superseded'), { name: 'AbortError' });
    };
    check();
    const windows = [...(this.scene?.prepared?.values() || [])].map(p => {
      const cache = p.windowCache;
      // Export settling is an explicit bounded attempt. Playback's admission
      // cooldown must not make a fixed-clock export accept an unsettled mesh.
      if (cache?.retryAt?.has(cache.current)) return cache.request(cache.current, { replace: true, retryNow: true });
      return cache?.pending.get(cache.current);
    }).filter(Boolean);
    const terrainWaited = windows.length > 0;
    if (terrainWaited) {
      let timer;
      try {
        await Promise.race([Promise.allSettled(windows), new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Terrain window settling timed out')), timeoutMs);
        })]);
      } finally { clearTimeout(timer); }
    }
    check();
    const lacking = this._needed.size > 0;
    this._needed.clear();
    // The aurora echoes a skyline read back from the frame's own land; one
    // that arrived only after the sky was drawn needs the instant redrawn.
    const sky = !!this.frameInputs?.sim?.biomes?.takeSkylineUnsettled?.();
    // Every view the frame wanted, not only the missing ones: preparing a
    // missing side must not evict the side that was already there (a frame
    // that drew no GPU scene pinned nothing).
    const views = this._wants;
    // A lost context cannot make progress: nothing is ready until it is
    // restored, and waiting would only run out the timeout.
    if (!lacking || !views.length || !this.scene || this.scene.contextLost) return sky || terrainWaited;
    const deadline = Date.now() + timeoutMs;
    const tries = new Map();
    let waited = false;
    while (Date.now() < deadline) {
      check();
      this.scene.pinView?.(views.filter((v) => this.scene.isReady(v.id)).map((v) => v.id));
      const open = views.filter((v) => !this.scene.isReady(v.id) && !this.failures.has(v.id));
      // A view still being built is always waited for; only one refused
      // room `attempts` times gives up (the frame draws without it).
      const givenUp = (v) => this.deferred.has(v.id) && (tries.get(v.id) || 0) >= attempts;
      if (!open.length || open.every(givenUp)) break;
      waited = true;
      for (const v of open) {
        check();
        if (givenUp(v)) continue;
        if (this.deferred.has(v.id)) {
          tries.set(v.id, (tries.get(v.id) || 0) + 1);
          this.deferred.delete(v.id);
        }
        this._prepare(v);
      }
      await new Promise((r) => setTimeout(r, 25));
      check();
    }
    return waited || sky || terrainWaited;
  }

  _crestProbeShed(sim) {
    return !this.exportMode && !sim?.exportMode && (sim?.perf?.level ?? 0) >= CREST_GRID_SCAN_LEVEL;
  }

  /** Renderer: this frame's inputs, before BiomeManager.draw. */
  setFrameInputs({ sim, pose, scenicViewport, groundViewport }) {
    this.waterLayer = null;
    this.waterEffectMask = null;
    this.waterRecipe = null;
    this.nearOcclusionMask = null;
    this.frameInputs = { sim, pose, scenicViewport, groundViewport };
    // Collect before scenic setup or rendering queues current-frame GPU
    // work. Exact export reads remain at the end of their own frame.
    // Modern non-palette heavy rungs have no fine outline, cut or split
    // consumer. Retire their ring before a readback can stall this frame.
    if (this._crestProbeShed(sim)) this.scene?.releaseCrestProbe?.();
    else if (!this.exportMode && !sim?.exportMode) this.scene?.collectCrestProbe?.();
  }

  /**
   * BiomeManager (alpine path), once light and air are resolved: decide
   * whether the GPU scene draws the scenic partitions this frame.
   */
  beginScenic() {
    const ok = this._beginScenic();
    // A legacy frame draws no view: release the previous frame's pins so a
    // destination (or a legacy strip fallback) may evict what is no longer
    // on screen.
    if (!ok) {
      this.residency?.pin?.([]);
      this.scene?.releaseSide?.('B');
      this._releaseScratch();
      this._handoff = null;
    }
    this._updateArrival(ok);
    // A departure toward legacy scenery fades the scene out over the blend
    // (pure in the blend's heard-time progress, exports included).
    if (ok) {
      this.arrival = Math.min(this.arrival, this._departure ?? 1);
      // Arrival/departure is resolved by this wrapper, after scene setup.
      // Never suppress native water using the previous frame's opacity.
      this._admitDirectWater(this.viewId, this.incomingViewId);
    } else {
      this.directWaterAvailable = false;
      if (this.scene) this.scene.separateWater = false;
    }
    return ok;
  }

  /**
   * Legacy -> GPU scene handoff mid-song (a view that finished preparing
   * after the opening, or a section after a legacy one): fade in over
   * ARRIVAL_SEC of heard time. Pure in heard time within one arrival --
   * pause holds it, a seek before its start completes it -- and an export
   * (which waits for readiness) never fades.
   */
  _updateArrival(ok) {
    const sim = this.frameInputs?.sim;
    const tSec = Number(sim?.biomes?.tSec);
    // Landscape waits for the actual renderer instead of showing legacy
    // loading scenery. No heard-time fade may hold the first ready frame
    // transparent while the transport is still waiting at time zero.
    if (this.enabled && sim?.biomes?.world?.kind === 'alpine') {
      this.arrival = 1;
      this._legacyShown = false;
      this._arrivalStartSec = null;
      return;
    }
    if (!ok) {
      this.arrival = 1;
      this._arrivalStartSec = null;
      // Only a frame that drew legacy scenery for an enabled v2 counts.
      if (this.enabled && sim?.biomes) this._legacyShown = true;
      return;
    }
    if (this.exportMode || sim?.exportMode || !Number.isFinite(tSec)) {
      this.arrival = 1;
      this._legacyShown = false;
      this._arrivalStartSec = null;
      return;
    }
    if (this._legacyShown) {
      this._legacyShown = false;
      this._arrivalStartSec = tSec;
    }
    if (this._arrivalStartSec == null) { this.arrival = 1; return; }
    const u = (tSec - this._arrivalStartSec) / ARRIVAL_SEC;
    if (u < 0 || u >= 1) {
      this.arrival = 1;
      this._arrivalStartSec = null;
      return;
    }
    this.arrival = u * u * (3 - 2 * u);
  }

  _beginScenic() {
    this.resolutionRefused = false;
    this.stage = null;
    this.active = false;
    this.incomingViewId = null;
    this.frame = null;
    this._sideFrames = null;
    if (!this.enabled) { this.reason = 'legacy-mode'; return false; }
    if (this.runtimeState === 'failed' && this._runtimeRetryAt != null && Date.now() >= this._runtimeRetryAt) this.runtimeState = 'idle';
    if (this.runtimeState === 'idle') this._ensureRuntime();
    if (this.runtimeState !== 'ready') { this.reason = this.runtimeState === 'failed' ? this.reason : 'runtime-loading'; return false; }
    const inputs = this.frameInputs;
    if (!inputs?.sim?.biomes) { this.reason = 'no-frame-inputs'; return false; }
    const mgr = inputs.sim.biomes;
    if (this._returningRange) this._admitReturningRange(mgr, inputs.sim.heardTimeMs ?? (mgr.tSec || 0) * 1000);
    // Replan the uncommitted tail when the song's sections change. The newest
    // request wins: an older worker is aborted, so its late reply never lands.
    this.shots.reach(inputs.sim.heardTimeMs ?? (mgr.tSec || 0) * 1000);
    this.shots.refine(mgr);
    if (this.tourMode && this.tour && mgr.sections !== this._tourSections) {
      this._tourSections = mgr.sections;
      this._replanAbort?.abort();
      const controller = new AbortController(), generation = this.generation;
      this._replanAbort = controller;
      const previousNotes = new Map();
      for (const note of this.tour.notes || []) previousNotes.set(note, (previousNotes.get(note) || 0) + 1);
      this._tourPreparation = { ...this._tourPreparation, replanning: true, refinement: { state: 'pending', reason: null } };
      this._replanPromise = prepareTourTimeline(this.tourData, mgr, { signal: controller.signal, previous: this.tour,
        committedThroughMs: (mgr.tSec || 0) * 1000, upgradeIntended: this.upgradeIntended })
        .then(tour => {
          if (controller.signal.aborted || generation !== this.generation) return;
          // A worker freezes only a short prefix beyond its request time.
          // Playback can pass that prefix while the job is still running.
          // Admit the result against the camera being heard NOW, so a late
          // refinement cannot teleport the listener onto a different route.
          const nowMs = (mgr.tSec || 0) * 1000;
          const before = this.tour.poseAt(nowMs), after = tour.poseAt(nowMs);
          const continuous = ['eyeM', 'targetM'].every(key =>
            before[key].every((value, i) => Math.abs(value - after[key][i]) < .1))
            && Math.abs(before.fovYDeg - after.fovYDeg) < .01;
          if (!continuous) {
            this._tourSections = null; // retry from the current committed pose
            this._tourPreparation = { ...this._tourPreparation, replanning: false,
              refinement: { state: 'held', reason: 'Refinement arrived beyond its committed camera; continuing the current flight.' } };
            return;
          }
          this.tour = tour;
          // The worker can safely retain the previous flight when no
          // continuation exists. Only a newly reported deferral describes
          // this job; historical notes must not mark a later success held.
          let deferredReason = null;
          for (const note of tour.notes || []) {
            const count = previousNotes.get(note) || 0;
            if (count) previousNotes.set(note, count - 1);
            else if (/^Refinement (deferred|held):/.test(note)) deferredReason = note;
          }
          this._tourPreparation = { ...this._tourPreparation, replanning: false,
            refinement: { state: deferredReason ? 'held' : 'applied', reason: deferredReason } };
          this.forced = { ...this.forced, view: { ...this.forced.view, tour } };
          this.scene.replaceTour?.(this.forced.view);
        }).catch(error => {
          if (controller.signal.aborted || generation !== this.generation) return;
          this._tourPreparation = { ...this._tourPreparation, replanning: false, refinement: { state: 'held', reason: error.message } };
          this.tour.notes.push(`Refinement held: ${error.message}`);
        });
    }
    const selection = this.railPlan?.selectionAt(inputs.sim.heardTimeMs ?? (mgr.tSec || 0) * 1000);
    const blend = selection ? { t: selection.transition01, travel: true, travelP: selection.travelP } : mgr.currentBlend || {};
    const name = (p) => (typeof p === 'string' ? p : p?.name ?? null);
    const record = occurrence => ({ view: this._viewForOccurrence(occurrence), occurrence });
    const from = selection ? record(selection.from) : this._choiceFor(name(blend.from) ?? name(mgr.sections?.[0]?.profile));
    const to = selection ? record(selection.to) : this._choiceFor(name(blend.to) ?? name(blend.from));
    const sideId = side => side?.occurrence?.id ?? side?.view?.id;
    const t = blend.t ?? 1;
    const blending = t > 0 && t < 1 && (selection ? selection.from.id !== selection.to.id : to !== from);
    const now = Date.now();
    const wanted = [...new Map([from, to].map((c) => c?.view).filter(Boolean).map((v) => [v.id, v])).values()];
    // Reservations below must be able to evict a completed section's view.
    // Otherwise an unready replacement returns before pinView below, leaving
    // the previous frame's pins through every budget retry. Keep both travel
    // sides, including an outgoing side still finishing its late-join fade.
    const hold = this._handoff, join = this._incomingJoin, tNow = Number(mgr.tSec);
    const fading = !!join && join.id === sideId(hold?.incoming) && tNow >= join.tSec && tNow - join.tSec < ARRIVAL_SEC;
    const retained = fading && [from, to].some(side => sideId(side) === sideId(hold.incoming)) ? [hold.outgoing.view.id] : [];
    // Travel never draws the fine crest. Retire its non-evictable target
    // before incoming preparation/scratch admission, and keep it suspended
    // while a late view loads or finishes fading so it cannot churn back in.
    this.scene.setCrestFineSuspended?.(!!(retained.length || blending && from?.view && to?.view && sideId(from) !== sideId(to)));
    this.scene.pinView?.([...wanted.map(v => v.id), ...retained], [TRAVEL_SCRATCH_KEY]);
    for (const v of wanted) this._prepare(v, now);
    // What this frame would draw but cannot yet (export settles these).
    this._wants = wanted;
    this._needed = new Set(wanted.filter((v) => !this.failures.has(v.id) && !this.scene.isReady(v.id)).map((v) => v.id));
    if (!from?.view) { this.reason = from?.fallbackReason || 'no-view-assigned'; return false; }
    // A destination without a view (partial catalog coverage) is legacy
    // scenery: the blend toward it, and the section after it, draw legacy.
    // Leaving for a destination without a view (partial catalog coverage):
    // the outgoing view keeps drawing over the legacy stack and fades out
    // across the blend, instead of cutting to legacy on its first frame.
    this._departure = 1;
    let departing = false;
    if (blending && !to?.view) {
      departing = true;
      this._departure = 1 - t * t * (3 - 2 * t);
    }
    if (t >= 1 && !to?.view) { this.reason = to?.fallbackReason || 'no-view-assigned'; return false; }
    // The late-join marker belongs to one travel: forget it once that travel
    // is over (or another has begun), unless a held handoff still runs.
    const travellingTo = blending && to?.view && sideId(to) !== sideId(from) ? sideId(to) : null;
    if (this._waitedFor && this._waitedFor !== travellingTo && !this._handoff) this._waitedFor = null;
    // View-to-view travel: the outgoing view stays valid for the whole
    // blend and the incoming one joins through the travel seam once it is
    // prepared -- a cancelled, failed or still-loading incoming view simply
    // leaves the outgoing one drawing, never a legacy flash.
    let outgoingSide, incomingSide = null;
    if (departing) {
      outgoingSide = from;
    } else if (blending && sideId(to) !== sideId(from)) {
      outgoingSide = from;
      if (!this.failures.has(to.view.id) && this.scene.isReady(to.view.id) && this.shots.settled(to.view.id)) incomingSide = to;
      // A frame of this travel drew the outgoing view alone: when the
      // incoming one does join, it joins late and fades in.
      else this._waitedFor = sideId(to);
    } else {
      outgoingSide = t >= 1 ? to : from;
    }
    // A view that joined late and is still fading in when the travel ends
    // keeps the A/B handoff (seam fully across, B at its fade) until the fade
    // completes, instead of replacing A in one frame.
    let holding = false;
    if (!incomingSide && hold && fading && sideId(outgoingSide) === sideId(hold.incoming) && sideId(hold.outgoing) !== sideId(outgoingSide)
      && !this.failures.has(hold.outgoing.view.id) && this.scene.isReady(hold.outgoing.view.id)) {
      incomingSide = outgoingSide;
      outgoingSide = hold.outgoing;
      holding = true;
    }
    const view = outgoingSide.view;
    let incoming = incomingSide?.view ?? null;
    if (this.failures.has(view.id)) { this.reason = this.failures.get(view.id); return false; }
    if (!this.scene.isReady(view.id)) { this.reason = this.scene.contextLost ? 'context-lost' : 'preparing'; return false; }
    // A view's camera never switches from rail to tour mid-song: it is not
    // drawn until its plan has settled (ready, or fallen back to the rail).
    if (!this.shots.settled(view.id)) { this.reason = 'preparing: camera tour planning'; return false; }
    this.scene.setCameraTour?.(view.id, shotTimelineOf(this, view.id));
    if (incoming) this.scene.setCameraTour?.(incoming.id, shotTimelineOf(this, incoming.id));
    this.cameraTourActive = !!shotTimelineOf(this, view.id);
    // What this frame draws stays resident (never evicted mid-use) -- pinned
    // before any reservation below, which may evict unpinned entries.
    const vp = inputs.scenicViewport;
    const scratchVp = this.directTerrainMode && this.outputSize ? { ...vp,
      backingWidth: Math.max(vp.backingWidth, this.outputSize.width),
      backingHeight: Math.max(vp.backingHeight, this.outputSize.height) } : vp;
    const needsWater = this.directTerrainMode || (this.waterOutputSize && !incoming);
    const wetA = needsWater && (!this.scene.hasWater || this.scene.hasWater(view.id));
    const wetB = this.directTerrainMode && incoming && (!this.scene.hasWater || this.scene.hasWater(incoming.id));
    const frameViews = incoming ? [view.id, incoming.id] : view.id;
    const previousTarget = this.scene.target;
    this.scene.pinView?.(frameViews, [TRAVEL_SCRATCH_KEY]);
    try {
      this._resizeTerrain(vp, inputs.sim.perf?.level ?? 0, incoming && scratchVp, wetA || wetB);
    } catch (err) {
      this.resolutionRefused = true;
      this.reason = `budget: ${err.message}`;
      // The render target was refused room: let the owner free fallback
      // scenery (legacy strips for covered biomes) before the next frame.
      if (!this._signatureBudgetRefused(view, err)) this._budgetRefused(view.id);
      return false;
    }
    // The incoming side needs its own target and a composition buffer,
    // reserved before they exist; without room the outgoing view carries on
    // alone.
    // Replacing the scenic target releases its old residency pin. Protect
    // its replacement before reserving the travel canvas and side B.
    if (this.scene.target !== previousTarget) this.scene.pinView?.(frameViews, [TRAVEL_SCRATCH_KEY]);
    if (incoming && !(this.scene.ensureSide?.('B') && this._ensureScratch(scratchVp))) {
      // A frame drew the outgoing view alone: if room appears later in this
      // travel, the incoming view joins late and fades in.
      this._waitedFor = sideId(incomingSide);
      incoming = null;
      incomingSide = null;
    }
    if (!incoming) {
      this.scene.releaseSide?.('B');
      this._releaseScratch();
    }
    this.incomingViewId = incoming?.id ?? null;
    this.scene.directTerrainMode = !!this.directTerrainMode;
    this.scene.separateWater = false;
    this.directWaterAvailable = false;
    // Direct mode's full-size output target (range:water-output), reserved
    // and pinned before water is admitted (_admitDirectWater), and only while
    // a drawn view has water: on dry frames the existing entry is left
    // unpinned (evictable) rather than released, so wet/dry travel does not
    // churn it.
    this.directWaterTargetAvailable = false;
    const wet = wetA || (incoming && wetB);
    if (this.directTerrainMode && wet && this.scene._waterRenderTarget && this.scene.size) {
      const scale = this.scene.waterOutputScale || 1;
      try { this.directWaterTargetAvailable = !!this.scene._waterRenderTarget(
        Math.max(2, Math.round(this.scene.size.width * scale)), Math.max(2, Math.round(this.scene.size.height * scale))); }
      catch { this.directWaterTargetAvailable = false; }
    }
    this.seamP = holding ? 1 : blend.travel ? (blend.travelP ?? t) : t;
    this._updateIncomingFade(incomingSide ? { id: sideId(incomingSide) } : null, inputs.sim);
    this._handoff = incoming && this.incomingFade < 1 ? { outgoing: outgoingSide, incoming: incomingSide } : null;
    this.scene.pinView?.(incoming ? [view.id, incoming.id] : view.id,
      [...(incoming ? [TRAVEL_SCRATCH_KEY] : []), ...(this.directWaterTargetAvailable ? ['range:water-output'] : [])]);
    this.timings.frameId = this.frameId + 1;
    this.timings.frameRenderMs = 0;
    this.timings.frameCopyMs = 0;
    this.scene.skyClouds = null;
    this.frame = buildRangeFrame({
      frameId: ++this.frameId, generation: this.generation, sim: inputs.sim, pose: inputs.pose,
      scenicViewport: inputs.scenicViewport, groundViewport: inputs.groundViewport,
      sceneAssignments: this.sceneByBiome, forcedView: this.forced, renderedViews: [view, incoming].filter(Boolean),
    });
    this.frame = Object.freeze({ ...this.frame, cameraScheduleId: this.railPlan?.snapshot.id ?? null,
      railSides: Object.freeze({ A: this._railState(outgoingSide, this.frame), B: this._railState(incomingSide, this.frame) }) });
    const cameraFrameKey = Object.freeze({});
    this._deriveSideFrames(cameraFrameKey);
    if (this.scene.prepareFrameCoverage?.(view, this._sideFrame()) === false) {
      this.reason = 'budget: tour terrain coverage is preparing';
      this._budgetRefused(view.id);
      return false;
    }
    this.skyPan = this._skyPan(view, incoming, this.frame);
    if ((this.skyPan.tourPose || this.skyPan.skyCamera) && mgr.celestialState) {
      const solar = sunScreenFrac(cyclePhase01(this.frame.timeMs, mgr._dayNightCycleMs));
      const state = this.skyPan.tourPose
        ? projectRangeCelestials(mgr.celestialState, this.skyPan.tourPose, this.frame.cameraEffects.halfAngleScale, solar, this.skyPan.celestialOffsetDeg ?? 0)
        : projectRailCelestials(mgr.celestialState, this.skyPan.skyCamera, solar);
      mgr.celestialState = state;
      const active = state[state.activeBody];
      if (active && mgr._scenicLight) {
        const x = active.xFrac * inputs.scenicViewport.logicalWidth;
        const y = active.yFrac * inputs.scenicViewport.logicalHeight;
        const dir = lightDirTo({ x, y }, inputs.scenicViewport.logicalWidth / 2, inputs.scenicViewport.logicalHeight);
        mgr._scenicLight = { ...mgr._scenicLight, x, y, dirX: dir.x, dirY: dir.y };
        mgr._groundLight = convertLightBetween(mgr._scenicLight, inputs.scenicViewport.transform, inputs.groundViewport.transform);
        this.frame = Object.freeze({ ...this.frame, light: Object.freeze({ ...this.frame.light, state,
          celestial: Object.freeze({ ...active, body: state.activeBody, intensity: this.frame.light.celestial.intensity }),
          ground: Object.freeze({ ...mgr._groundLight }) }) });
        this._deriveSideFrames(cameraFrameKey);
      }
    }
    this.scene.prepareShafts?.(this.frame, incoming ? [view.id, incoming.id] : [view.id]);
    // The crest probe runs only on a steady single view drawn into the grid
    // (light, crest rows only, on the heavy governor rungs).
    const crestOn = this.crestEnabled && this.pixelated && !this.directTerrainMode && !incoming && !this._crestProbeShed(inputs.sim);
    this.crest.economy = !!inputs.sim?.perf?.economy;
    this.scene.crestProbeMode = crestOn ? this.crest.probeMode : null;
    const crestGrid = this.pixelPolicy?.grid;
    this.scene.crestOutputScale = crestOn && crestGrid ? Math.max(1, Math.max(
      (this.crestOutputSize?.width || crestGrid.width) / crestGrid.width,
      (this.crestOutputSize?.height || crestGrid.height) / crestGrid.height) / this._coverageScale) : 1;
    this._crestScan = crestOn && this.crest.mode === 'grid';
    if (!crestOn) this.crest.update({ frameId: this.frame.frameId, timeMs: this.frame.timeMs, viewId: view.id, qualityLevel: this.frame.qualityLevel ?? 0 });
    this.scene.skyPan = this.skyPan; // rain curtains and lightning stand where the sky draws them
    this.viewId = view.id;
    this.active = true;
    this.reason = null;
    this._signatureBudgetRefusals.delete(view.id);
    if (!this.shown.has(view.id) && !this.forced && !this.exportMode && !inputs.sim.exportMode && !inputs.sim.identityProvisional) {
      this.shown.add(view.id);
      noteViewShown(view);
    }
    return true;
  }

  _resizeTerrain(vp, quality, travel = null, wet = false) {
    const grid = this.pixelPolicy?.grid;
    const native = this.directTerrainMode ? directTerrainViewport(vp, grid, this.outputSize) : vp;
    const displayScale = this.directTerrainMode
      ? Math.max(1, vp.backingWidth / native.backingWidth, vp.backingHeight / native.backingHeight)
      : this.waterOutputSize && grid ? Math.min(4, this.waterOutputSize.width / grid.width, this.waterOutputSize.height / grid.height) : 1;
    // Measure subpixel silhouette coverage on desktop, resolve it into the
    // native cells, and leave the water on the same target. Mobile never
    // pays for this optional raster. The residency guard below still applies.
    const coverage = this.nativeGrid && !travel ? 1.5 : displayScale;
    const requested = this.freePixelMotion ? coverageScale(native, coverage, quality, this.budget) : 1;
    const key = `${this.generation}/${this.scene.contextEpoch}/${native.backingWidth}/${native.backingHeight}/${requested}`;
    let scale = this._deniedCoverage === key ? 1 : requested;
    if (scale > 1 && this.residency?.entries) {
      // The finer raster is optional. Use spare space only, after the
      // current views, travel blend and full-resolution water have room.
      const deficit = (id, bytes) => Math.max(0, bytes - (this.residency.entries.get(id)?.bytes || 0));
      const w = Math.round(native.backingWidth * scale), h = Math.round(native.backingHeight * scale);
      let extra = deficit('range:render-target', sceneTargetBytes(w, h));
      if (travel) extra += deficit('range:render-target-B', sideTargetBytes(w, h))
        + deficit(TRAVEL_SCRATCH_KEY, travel.backingWidth * travel.backingHeight * 4);
      if (wet && this.directTerrainMode && this.outputSize) {
        const waterW = Math.round(w * displayScale / scale), waterH = Math.round(h * displayScale / scale);
        const waterKey = waterW === w && waterH === h ? 'range:water-native-mask' : 'range:water-output';
        extra += deficit(waterKey, sceneTargetBytes(waterW, waterH))
          + deficit(WATER_LAYER_KEY, this.outputSize.width * this.outputSize.height * 4);
      } else if (wet && this.waterOutputSize && grid) {
        const waterScale = hybridWaterScale(this.waterOutputSize, grid);
        const waterW = Math.round(w * waterScale / scale), waterH = Math.round(h * waterScale / scale);
        extra += deficit('range:water-native-mask', sceneTargetBytes(w, h))
          + deficit(WATER_LAYER_KEY, Math.round(grid.width * waterScale) * Math.round(grid.height * waterScale) * 4)
          + deficit(WATER_EFFECT_MASK_KEY, grid.width * grid.height * 4)
          + deficit(WATER_SHORE_MASK_KEY, grid.width * grid.height * 4);
        if (waterW !== w || waterH !== h) extra += deficit('range:water-output', sceneTargetBytes(waterW, waterH));
      }
      if (extra > 0 && extra > this.residency.budgetBytes - this.residency.usedBytes) {
        this._deniedCoverage = key;
        scale = 1;
      }
    }
    const resize = () => this.scene.resize({
      widthPx: Math.round(native.backingWidth * scale), heightPx: Math.round(native.backingHeight * scale),
      pixelRatio: vp.pixelRatio || 1, quality, pixelated: !!this.pixelated, cinematicPixel: !!this.cinematicPixel,
      pixelScale: 'original', pixelHeightPx: this.detailHeightPx ?? grid?.height ?? null,
      freePixelMotion: !!this.freePixelMotion, pixelMotionScale: scale,
    });
    try { resize(); }
    catch (error) {
      if (scale <= 1 || error.reason !== 'budget') throw error;
      this._deniedCoverage = key;
      scale = 1;
      resize();
    }
    this._coverageScale = scale;
    this.scene.waterOutputScale = Math.max(1, displayScale / scale);
  }

  /** How far the camera's section move has swung and tilted the sky, in
   *  NDC of the rendered lens ({x, y}): the sky's clouds turn with the land
   *  instead of holding still on the screen. Each view's own rail is the
   *  reference; the moved pose is the scene's own (ground clearance
   *  included, RangeScene.movedPose). During a travel the turn and lens
   *  blend as the incoming view shows (seam and late-join fade), so a
   *  handoff between views never jumps the clouds. */
  _skyPan(view, incoming, frame) {
    const still = { x: 0, y: 0 };
    if ((!frame?.cameraMove && !frame?.cameraStudio?.enabled) || !frame.scenicViewport) return still;
    const vp = frame.scenicViewport;
    const one = (v, side) => {
      const sideFrame = this._sideFrames?.[side] || frame;
      let rail, proj, pose;
      if (typeof this.scene.movedPose === 'function') ({ rail, proj, pose } = this.scene.movedPose(v, sideFrame));
      else {
        rail = scenePoseAt(v, { progress01: v.glacier ? (sideFrame.glacier?.journey01 ?? sideFrame.progress01) : sideFrame.progress01,
          timeMs: sideFrame.timeMs, tour: shotTimelineOf(this, v.id) || v.tour });
        proj = scenicProjection(rail.fovYDeg, vp);
        pose = applyCameraMoves(rail, frame.cameraMove, null);
      }
      if (v.tour) return { tourPose: { ...pose, fovYDeg: proj.fovYDeg, aspect: proj.aspect } };
      // A shot tour turns anywhere: its sky and light are world-fixed, with
      // the sun and moon arcs anchored to the view's own rail heading (the
      // highway tour's arcs assume a north-east flight, 45 degrees).
      if (shotTimelineOf(this, v.id)) {
        const railHeading = headingPitch(lookDir(scenePoseAt(v, { progress01: .5 }))).headingDeg;
        return { tourPose: { ...pose, fovYDeg: proj.fovYDeg, aspect: proj.aspect }, celestialOffsetDeg: railHeading - 45 };
      }
      const turn = skyTurn(pose, cameraBasis(rail).forward);
      const referenceProj = scenicProjection(rail.fovYDeg, vp);
      const songprintOrbit = !!pose.songprintOrbit;
      const lensScale = 1 + ((frame.cameraEffects?.halfAngleScale || 1) - 1) * (1 - (pose.songprintOrbit?.gain ?? 0));
      const referenceFov = Math.atan(Math.tan(referenceProj.fovYDeg * Math.PI / 360) / lensScale) * 360 / Math.PI;
      const skyCamera = { referencePose: { ...rail, fovYDeg: referenceFov }, pose: { ...pose, fovYDeg: proj.fovYDeg }, aspect: proj.aspect };
      return { ...turn, skyCamera, songprintOrbit, tanY: Math.tan((proj.fovYDeg * Math.PI) / 360) / lensScale, aspect: proj.aspect };
    };
    try {
      const a = one(view, 'A');
      const b = incoming ? one(incoming, 'B') : a;
      const k = incoming ? Math.min(1, Math.max(0, (this.seamP ?? 0) * (this.incomingFade ?? 1))) : 0;
      // World-fixed and rail-relative skies cannot be blended: a travel that
      // involves a tour hands the sky over at the seam's midpoint.
      if (a.tourPose || b.tourPose) {
        const side = k >= .5 ? b : a;
        if (side.tourPose) return { x: 0, y: 0, tourPose: side.tourPose, ...(side.celestialOffsetDeg != null ? { celestialOffsetDeg: side.celestialOffsetDeg } : {}) };
        if (!(side.tanY > 0 && side.aspect > 0)) return still;
        return { x: side.x / (side.tanY * side.aspect), y: side.y / side.tanY, songprintOrbit: side.songprintOrbit,
          skyCamera: Object.freeze({ from: side.skyCamera, to: side.skyCamera, mix: 0 }) };
      }
      const mix = (key) => a[key] + (b[key] - a[key]) * k;
      const tanY = mix('tanY'), aspect = mix('aspect');
      if (!(tanY > 0 && aspect > 0)) return still;
      return { x: mix('x') / (tanY * aspect), y: mix('y') / tanY, songprintOrbit: (k >= .5 ? b : a).songprintOrbit,
        skyCamera: Object.freeze({ from: a.skyCamera, to: k === 0 ? a.skyCamera : b.skyCamera, mix: k }) };
    } catch { return still; }
  }

  /**
   * An incoming view that joins a travel already under way (it finished
   * preparing late) fades in over ARRIVAL_SEC of heard time instead of
   * appearing at the current seam in one frame. Joining before the seam has
   * entered the frame needs no fade; an export never fades.
   */
  _updateIncomingFade(incoming, sim) {
    const tSec = Number(sim?.biomes?.tSec);
    if (!incoming || this.exportMode || sim?.exportMode || !Number.isFinite(tSec)) {
      this._incomingJoin = null;
      this.incomingFade = 1;
      return;
    }
    if (this._incomingJoin?.id !== incoming.id) {
      const late = this._waitedFor === incoming.id && (this.seamP ?? 0) > 0.001;
      this._incomingJoin = late ? { id: incoming.id, tSec } : { id: incoming.id, tSec: -Infinity };
      this._waitedFor = null;
    }
    const u = (tSec - this._incomingJoin.tSec) / ARRIVAL_SEC;
    this.incomingFade = u < 0 ? 1 : fade01(u);
  }

  /** The travel composition buffer: one canvas at the scenic backing size,
   *  reserved before it exists. False when the budget refuses it. */
  _ensureScratch(vp) {
    const w = Math.max(2, Math.round(vp.backingWidth)), h = Math.max(2, Math.round(vp.backingHeight));
    const bytes = w * h * 4;
    // Both dimensions must fit: a same-area but taller viewport would
    // otherwise be squashed into the stale height.
    if (this._scratch && this._scratch.width >= w && this._scratch.height >= h) return true;
    this._releaseScratch();
    let res = null;
    if (this.residency) {
      res = this.residency.reserve({ key: TRAVEL_SCRATCH_KEY, bytes, owner: 'range-targets' });
      if (!res) return false;
    }
    const canvas = this._makeCanvas(w, h);
    this._scratch = canvas;
    this._scratchBytes = bytes;
    if (res) {
      this.residency.commit(res, canvas, (c) => {
        if (this._scratch === c) { this._scratch = null; this._scratchBytes = 0; }
        c.width = 0; c.height = 0;
      });
    }
    return true;
  }

  _releaseScratch() {
    if (!this._scratch) return;
    if (this.residency) this.residency.release(TRAVEL_SCRATCH_KEY);
    this._scratch = null;
    this._scratchBytes = 0;
  }

  drawSkyGiants(ctx, stage) {
    if (!this.active || !this.frame) return false;
    const cols = this.incomingViewId ? this._travelBandColumns(stage.width) : null;
    const render = (id, side) => this.scene.renderSkyGiants?.(this._sideFrame(side), id, { side, bandColumns: cols?.[side] });
    if (this.incomingViewId) return this._compositeSides(ctx, stage, 'L2',
      () => render(this.viewId, 'A'), () => render(this.incomingViewId, 'B'));
    const image = render(this.viewId, 'A');
    if (!image) return false;
    ctx.save(); ctx.globalAlpha = this.arrival; ctx.globalCompositeOperation = 'source-over';
    drawScene(ctx, this.scene, image, 0, 0, stage.width, stage.height); ctx.restore();
    return true;
  }

  /** Composite one partition into `ctx` over the scenic stage, under the
   *  transform currently in effect (applied exactly once). */
  drawPartition(ctx, pass, stage) {
    this.lastPartition = null;
    if (!this.active || !this.frame) return false;
    const t0 = performance.now();
    // Everything painted before the middle distance (sky, aurora, distant
    // ranges, the far terrain) is the backdrop the lake reflects.
    if (pass === 'mid') {
      const manager = this.frameInputs?.sim?.biomes;
      // The output's sky layer for this frame when the presenter offers one
      // (drawn once, shared with the composite); otherwise the sky again.
      const drawSky = !this.nativeGrid && !this.directTerrainMode && manager?.highResolutionSky && manager.rangeSkyLayer ? (target, width, height) => {
        const layer = manager.outputSkyLayer?.stageImage(stage);
        if (layer) {
          target.imageSmoothingEnabled = true;
          target.drawImage(layer.image, layer.sx, layer.sy, layer.sw, layer.sh, 0, 0, width, height);
          return true;
        }
        return manager.drawHighResolutionSky(target, target.canvas, { transform: [width / stage.width, 0, 0, height / stage.height, 0, 0] });
      } : null;
      this.scene.captureBackdrop?.(ctx, stage, this.frame, drawSky, [this.viewId, this.incomingViewId].filter(Boolean));
    }
    if (this.incomingViewId) {
      // Travel between two views: each side renders into its own target and
      // is composited through the shared travel seam (TravelSeam.js), the
      // nearest partition changing first, as the legacy ranges do.
      const layerKey = PASS_LAYER[pass] || 'L3';
      const cols = this._travelBandColumns(stage.width);
      let renderMs = 0;
      const timed = (fn) => () => { const r0 = performance.now(); const r = fn(); renderMs += performance.now() - r0; return r; };
      const drawn = this._compositeSides(ctx, stage, layerKey,
        timed(() => this.scene.renderPartition(this._sideFrame('A'), pass, this.viewId, { side: 'A', bandColumns: cols.A })),
        timed(() => this.scene.renderPartition(this._sideFrame('B'), pass, this.incomingViewId, { side: 'B', bandColumns: cols.B })));
      this._noteTiming(renderMs, performance.now() - t0 - renderMs);
      if (drawn) {
        this.lastPartition = { pass, ...this._lastComposite, arrival: this.arrival, shafted: !!this.scene.lastShafted };
        if (!this.directTerrainMode && pass === 'near') this._recordNearOcclusion(ctx, stage, this._lastComposite.image, this._lastComposite.width, this._lastComposite.height);
        if (this.directTerrainMode) {
          if (pass === 'far') this._drawDirectShaft(ctx, stage, cols);
          this._drawDirectWater(ctx, stage, pass, cols);
        }
      }
      return drawn;
    }
    const pixelPhase = this.directTerrainMode && this.freePixelMotion && this.arrival >= .999
      && this.frame.scenicViewport?.overscanPx > 0 && typeof this.drawTerrainImage === 'function';
    const img = this.scene.renderPartition(this._sideFrame(), pass, this.viewId, { pixelPhase });
    const t1 = performance.now();
    if (!img) return false;
    const rect = sceneRect(this.scene, img);
    const assembled = this.directTerrainMode && this.arrival < .999 && this._drawDirectArrival(ctx, stage, pass, img);
    if (!assembled) {
      ctx.save();
      const shift = pixelPhase && this.scene.partitionPixelOffset;
      if (shift) ctx.translate(shift.x * stage.width, shift.y * stage.height);
      ctx.globalAlpha = this.arrival;
      ctx.globalCompositeOperation = 'source-over';
      if (!this.directTerrainMode || !this.drawTerrainImage?.(ctx, img, stage, { width: rect.width, height: rect.height })) {
        if (this.directTerrainMode) ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, rect.x, rect.y, rect.width, rect.height, 0, 0, stage.width, stage.height);
      }
      ctx.restore();
    }
    // The partition's own pixels, valid until the next partition renders:
    // light that belongs on this terrain can use them as its mask (the
    // top-left width x height of `image`).
    this.lastPartition = { pass, image: img, width: rect.width, height: rect.height,
      arrival: this.arrival, shafted: !!this.scene.lastShafted };
    if (!this.directTerrainMode && pass === 'near') this._recordNearOcclusion(ctx, stage, img, rect.width, rect.height);
    this._noteTiming(t1 - t0, performance.now() - t1);
    if (this.directTerrainMode) {
      if (pass === 'far') this._drawDirectShaft(ctx, stage);
      if (!assembled) this._drawDirectWater(ctx, stage, pass);
    }
    else if (pass === 'near') this._keepWater(ctx, stage);
    if (!this.directTerrainMode && pass === 'near') this._finishCrest(ctx, stage);
    return true;
  }

  /** After the near partition (and its water): read the frame's crest probe
   * once and freeze the crest line and shorelines this frame draws. */
  _finishCrest(ctx, stage) {
    if (!this.frame || !(this.scene?.crestProbeMode || this._crestScan)) return;
    const steady = this.arrival >= .999;
    // Live frames take the newest finished asynchronous probe readback (one
    // or two frames old); export draws (bulk export, highlight re-renders,
    // visual evaluation) read their own frame synchronously, so exports are
    // reproducible. Either way the frame freezes what it used.
    const sync = !!(this.exportMode || this.frameInputs?.sim?.exportMode);
    const probe = steady && this.scene.crestProbeMode
      ? this.scene.readCrestProbe?.(this.frame.frameId, { sync, viewId: this.viewId, timeline: this._crestTimeline ?? 0,
        timeMs: this.frame.timeMs }) : null;
    const t = ctx.getTransform?.();
    // An export draw with no history (a seek, a new view, an isolated frame)
    // draws the crest at full strength instead of starting its fade.
    this.crest.update({ probe, instant: sync, frameId: this.frame.frameId, timeMs: this.frame.timeMs, viewId: this.viewId,
      opacity: crestBuildOpacity(this.frame.rise01),
      qualityLevel: this.frame.qualityLevel ?? 0, transform: t ? [t.a, t.b, t.c, t.d, t.e, t.f] : null,
      stage: { width: stage.width, height: stage.height },
      grid: { width: ctx.canvas.width, height: ctx.canvas.height },
      sky: this.frameInputs?.sim?.biomes?._airColor ?? null });
  }

  /** Presenter hook, before the grid is composited (RangeCrest.prepareGrid). */
  prepareCrestGrid(options) { return this.crestEnabled ? this.crest.prepareGrid(options) : false; }

  /** Presenter hooks at output resolution: the crest after the terrain,
   * shorelines after the water; live and for recordings alike. */
  drawCrestForeground(ctx, fit, options) { return !this.active || this.crest.drawCrest(ctx, fit, this.frameId, options); }
  /** Presenter hook: draw the terrain (`draw`) clipped below the skyline
   * (RangeCrest.drawTerrain; `source` is the native grid). False when it drew nothing. */
  drawCrestTerrain(ctx, fit, draw, source = null) { return !!this.active && this.crestEnabled && this.crest.drawTerrain(ctx, fit, this.frameId, draw, source); }
  drawShoreForeground(ctx, fit) {
    const land = 1 - openingOcean01(this.frame?.rise01);
    return !this.active || !(land > 0) || this.crest.drawShore(ctx, fit, this.frameId, land);
  }

  /** Blend a late-arriving band once after its terrain and water are united. */
  _drawDirectArrival(ctx, stage, pass, image) {
    const w = ctx.canvas.width, h = ctx.canvas.height;
    let layer = this._arrivalCanvas;
    if (!layer || layer.width !== w || layer.height !== h || this.residency && this.residency.get(ARRIVAL_LAYER_KEY) !== layer) {
      if (this.residency) this.residency.release(ARRIVAL_LAYER_KEY);
      else if (layer) layer.width = layer.height = 0;
      this._arrivalCanvas = null;
      const res = this.residency?.reserve({ key: ARRIVAL_LAYER_KEY, bytes: w * h * 4, owner: 'range-water',
        protect: [...this.residency.entries.keys()] });
      if (this.residency && !res) return false;
      layer = this._makeCanvas(w, h); this._arrivalCanvas = layer;
      if (res && !this.residency.commit(res, layer, x => { x.width = x.height = 0; if (this._arrivalCanvas === x) this._arrivalCanvas = null; })) {
        this._arrivalCanvas = null; return false;
      }
    }
    const lc = layer.getContext('2d');
    if (!lc) return false;
    lc.setTransform(1, 0, 0, 1, 0, 0); lc.clearRect(0, 0, w, h);
    lc.globalCompositeOperation = 'source-over'; lc.globalAlpha = 1;
    const t = ctx.getTransform(); lc.setTransform(t.a, t.b, t.c, t.d, t.e, t.f);
    const rect = sceneRect(this.scene, image);
    if (!this.drawTerrainImage?.(lc, image, stage, { width: rect.width, height: rect.height })) return false;
    const water = this._renderDirectWater(lc, stage, pass, this.viewId);
    lc.setTransform(1, 0, 0, 1, 0, 0);
    if (water) lc.drawImage(water, 0, 0);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = this.arrival;
    ctx.globalCompositeOperation = 'source-over'; ctx.drawImage(layer, 0, 0); ctx.restore();
    return true;
  }

  _ensureWaterCanvas(property, key, width, height) {
    let canvas = this[property];
    if (canvas && canvas.width === width && canvas.height === height && (!this.residency || this.residency.get(key) === canvas)) return canvas;
    if (this.residency) this.residency.release(key);
    else if (canvas) canvas.width = canvas.height = 0;
    this[property] = null;
    const protect = [...(this.residency?.entries.keys() || [])];
    const res = this.residency?.reserve({ key, bytes: width * height * 4, owner: 'range-water', protect });
    if (this.residency && !res) return null;
    try {
      canvas = this._makeCanvas(width, height);
      if (!canvas?.getContext('2d')) throw Error('water canvas unavailable');
      if (res && !this.residency.commit(res, canvas, value => {
        value.width = value.height = 0; if (this[property] === value) this[property] = null;
      })) throw Error('water canvas admission failed');
      return (this[property] = canvas);
    } catch {
      if (res) this.residency?.releaseReservation?.(res);
      if (canvas) canvas.width = canvas.height = 0;
      return null;
    }
  }

  /** Admit everything before suppressing native water color. The full-size
   * water target is already reserved (directWaterTargetAvailable); no extra pass
   * or target is introduced. A denied layer keeps the normal native color. */
  _admitDirectWater(viewId, incomingId = null) {
    this.directWaterAvailable = false;
    if (this.scene) this.scene.separateWater = false;
    if (!this.directTerrainMode || !this.directWaterTargetAvailable || !(this.arrival >= .999) || openingOcean01(this.frame?.rise01) >= 1
      || !(this.outputSize?.width > 0 && this.outputSize?.height > 0)
      || this.scene.hasWater && ![viewId, incomingId].filter(Boolean).some(id => this.scene.hasWater(id))) return false;
    const canvas = this._ensureWaterCanvas('_waterCanvas', WATER_LAYER_KEY, this.outputSize.width, this.outputSize.height);
    if (!canvas) return false;
    this.directWaterAvailable = this.scene.separateWater = true;
    this.scene.pinView?.(incomingId ? [viewId, incomingId] : viewId,
      [...(incomingId ? [TRAVEL_SCRATCH_KEY] : []), 'range:water-output', WATER_LAYER_KEY]);
    return true;
  }

  /** Draw physical water immediately after its pixel terrain, before the
   * next depth layer. Its own geometry/depth owns the shoreline when the
   * layer was admitted; a denied layer retains the native fallback. */
  _drawDirectWater(ctx, stage, pass, columns = null) {
    if (openingOcean01(this.frame?.rise01) >= 1) {
      this.scene.separateWater = false;
      this.directWaterAvailable = false;
      return false;
    }
    if (!this.scene?.renderWater || !this.scene?.size || this.arrival < .999) return false;
    if (this.incomingViewId && columns) return this._compositeSides(ctx, stage, PASS_LAYER[pass] || 'L3',
      () => this._renderDirectWater(ctx, stage, pass, this.viewId, 'A', columns.A),
      () => this._renderDirectWater(ctx, stage, pass, this.incomingViewId, 'B', columns.B), null,
      { smooth: true, screenSpace: true });
    const out = this._renderDirectWater(ctx, stage, pass, this.viewId);
    if (!out) return false;
    ctx.save(); ctx.globalAlpha = this.arrival; ctx.globalCompositeOperation = 'source-over';
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = true; ctx.drawImage(out, 0, 0); ctx.restore();
    return true;
  }

  _renderDirectWater(ctx, stage, pass, viewId, side = 'A', bandColumns = null) {
    if (openingOcean01(this.frame?.rise01) >= 1) return null;
    if (this.scene.hasWater && !this.scene.hasWater(viewId)) return null;
    const nw = this.scene.size.width, nh = this.scene.size.height;
    const scale = Math.max(1, this.scene.waterOutputScale || 1);
    const w = Math.max(2, Math.round(nw * scale)), h = Math.max(2, Math.round(nh * scale));
    const out = this._ensureWaterCanvas('_waterCanvas', WATER_LAYER_KEY, ctx.canvas.width, ctx.canvas.height);
    if (!out) return null;
    if (this.directWaterAvailable && this.scene.separateWater) {
      const high = this.scene.renderWater(this._sideFrame(side), viewId, w, h, { pass, side, bandColumns });
      const oc = out.getContext('2d'), t = ctx.getTransform();
      if (high && oc) {
        oc.setTransform(1, 0, 0, 1, 0, 0); oc.globalCompositeOperation = 'source-over';
        oc.clearRect(0, 0, out.width, out.height);
        oc.setTransform(t.a, t.b, t.c, t.d, t.e, t.f);
        drawScene(oc, this.scene, high, 0, 0, stage.width, stage.height);
        return out;
      }
      // An unexpected loss after admission falls back to the native water
      // itself, so a deferred base can never leave a dry-looking lake.
      this.directWaterAvailable = false;
      this.scene.separateWater = false;
      const low = this.scene.renderWater(this._sideFrame(side), viewId, nw, nh, { pass, side, bandColumns });
      if (!low || !oc) return null;
      oc.setTransform(1, 0, 0, 1, 0, 0); oc.globalCompositeOperation = 'source-over'; oc.clearRect(0, 0, out.width, out.height);
      oc.setTransform(t.a, t.b, t.c, t.d, t.e, t.f);
      if (!this.drawTerrainImage?.(oc, low, stage, { width: nw, height: nh })) {
        oc.imageSmoothingEnabled = false; drawScene(oc, this.scene, low, 0, 0, stage.width, stage.height);
      }
      return out;
    }
    const mask = this._ensureWaterCanvas('_waterShoreMask', WATER_SHORE_MASK_KEY, ctx.canvas.width, ctx.canvas.height);
    const mc = mask?.getContext('2d'), oc = out?.getContext('2d');
    if (!mc || !oc) return null;
    const low = this.scene.renderWater(this._sideFrame(side), viewId, nw, nh, { pass, side, bandColumns });
    if (!low) return null;
    mc.setTransform(1, 0, 0, 1, 0, 0); mc.clearRect(0, 0, mask.width, mask.height);
    const t = ctx.getTransform();
    mc.setTransform(t.a, t.b, t.c, t.d, t.e, t.f);
    if (!this.drawTerrainImage?.(mc, low, stage, { width: nw, height: nh })) return null;
    const high = this.scene.renderWater(this._sideFrame(side), viewId, w, h, { pass, side, bandColumns });
    if (!high) return null;
    oc.setTransform(1, 0, 0, 1, 0, 0); oc.globalCompositeOperation = 'source-over';
    oc.clearRect(0, 0, out.width, out.height);
    oc.setTransform(t.a, t.b, t.c, t.d, t.e, t.f);
    drawScene(oc, this.scene, high, 0, 0, stage.width, stage.height);
    oc.setTransform(1, 0, 0, 1, 0, 0);
    oc.globalCompositeOperation = 'destination-in'; oc.imageSmoothingEnabled = false;
    oc.drawImage(mask, 0, 0); oc.globalCompositeOperation = 'source-over';
    return out;
  }

  _drawDirectShaft(ctx, stage, columns = null) {
    if (!this.scene?.renderDirectShaft || !this.scene.size) return false;
    const scale = Math.max(1, this.scene.waterOutputScale || 1);
    const w = this.scene.size.width * scale, h = this.scene.size.height * scale;
    const render = side => this.scene.renderDirectShaft(this.frame, w, h, { side });
    if (this.incomingViewId && columns) return this._compositeSides(ctx, stage, 'L2',
      () => render('A'), () => render('B'), null, { smooth: true });
    const image = render('A');
    if (!image) return false;
    ctx.save(); ctx.globalAlpha = this.arrival; ctx.globalCompositeOperation = 'source-over';
    const shift = this.scene.partitionPixelOffset;
    if (shift) ctx.translate(shift.x * stage.width, shift.y * stage.height);
    ctx.imageSmoothingEnabled = true; drawScene(ctx, this.scene, image, 0, 0, stage.width, stage.height); ctx.restore();
    return true;
  }

  /** Reserve the mask before mid-depth effects are diverted. An empty mask
   * is valid if this frame has no drawable near partition. */
  prepareNearOcclusion(ctx) {
    this.nearOcclusionMask = null;
    if (!ctx.canvas) return false;
    const w = ctx.canvas.width, h = ctx.canvas.height;
    let canvas = this._nearOcclusionCanvas;
    if (!canvas || canvas.width !== w || canvas.height !== h || this.residency && this.residency.get(NEAR_OCCLUSION_KEY) !== canvas) {
      this._releaseNearOcclusion();
      const res = this.residency?.reserve({ key: NEAR_OCCLUSION_KEY, bytes: w * h * 4, owner: 'range-near-occlusion', evictable: false });
      if (this.residency && !res) return false;
      canvas = this._makeCanvas(w, h); this._nearOcclusionCanvas = canvas;
      if (res && !this.residency.commit(res, canvas, c => { c.width = c.height = 0; if (this._nearOcclusionCanvas === c) this._nearOcclusionCanvas = null; })) {
        this._nearOcclusionCanvas = null; return false;
      }
    }
    const out = canvas.getContext('2d');
    if (!out) return false;
    out.setTransform(1, 0, 0, 1, 0, 0); out.clearRect(0, 0, w, h);
    this.nearOcclusionMask = canvas;
    return true;
  }

  /** Preserve the near partition's actual native alpha immediately, before
   * the shared scene canvas is reused. During travel this is the already
   * blended near seam, including its incoming and arrival fades. */
  _recordNearOcclusion(ctx, stage, image, width, height) {
    if (!this.nearOcclusionMask || !image || !ctx.getTransform) return;
    const canvas = this.nearOcclusionMask, out = canvas.getContext('2d'), t = ctx.getTransform();
    if (!out) { this.nearOcclusionMask = null; return; }
    out.setTransform(t.a, t.b, t.c, t.d, t.e, t.f);
    out.globalAlpha = this.arrival; out.globalCompositeOperation = 'source-over'; out.imageSmoothingEnabled = false;
    out.drawImage(image, 0, 0, width, height, 0, 0, stage.width, stage.height);
    out.globalAlpha = 1;
  }

  _releaseNearOcclusion() {
    this.nearOcclusionMask = null;
    if (this.residency) this.residency.release(NEAR_OCCLUSION_KEY);
    else if (this._nearOcclusionCanvas) this._nearOcclusionCanvas.width = this._nearOcclusionCanvas.height = 0;
    this._nearOcclusionCanvas = null;
  }

  /** Record mid-depth 2D coverage so a later smooth water pass cannot paint
   * over particles or weather which belonged above a middle-distance lake. */
  drawMidDepthForWater(ctx, frame, draw) {
    this.waterEffectMask = null;
    if (this.directTerrainMode) { draw(frame); return; }
    if (openingOcean01(this.frame?.rise01) >= 1 || !this.waterOutputSize || this.incomingViewId || this.arrival < .999 || !ctx.canvas
      || (this.frame?.qualityLevel ?? 0) >= 4 || this.scene?.hasWater && !this.scene.hasWater(this.viewId)) { draw(frame); return; }
    const w = ctx.canvas.width, h = ctx.canvas.height;
    let c = this._waterEffectCanvas;
    if (!c || c.width !== w || c.height !== h || this.residency && this.residency.get(WATER_EFFECT_MASK_KEY) !== c) {
      this._releaseWaterEffects();
      const res = this.residency?.reserve({ key: WATER_EFFECT_MASK_KEY, bytes: w * h * 4, owner: 'range-water' });
      if (this.residency && !res) { draw(frame); return; }
      c = this._makeCanvas(w, h); this._waterEffectCanvas = c;
      if (res && !this.residency.commit(res, c, x => { x.width = x.height = 0; if (this._waterEffectCanvas === x) this._waterEffectCanvas = null; })) {
        this._waterEffectCanvas = null; draw(frame); return;
      }
    }
    const effect = c.getContext('2d');
    if (!effect) { draw(frame); return; }
    effect.setTransform(1, 0, 0, 1, 0, 0); effect.clearRect(0, 0, w, h);
    const t = ctx.getTransform(); effect.setTransform(t.a, t.b, t.c, t.d, t.e, t.f);
    // Keep the original blend against the scene. The second draw records
    // only coverage; its colours never enter the completed frame.
    draw(frame);
    draw({ ...frame, ctx: effect });
    // Partial alpha would blend the native effect a second time when water
    // is overlaid. Keep the already-composited native pixel wherever any
    // effect touched it, including antialiased edges.
    if (!saturateMaskAlpha(effect, c)) return;
    this.waterEffectMask = c;
  }

  _releaseWaterEffects() {
    this.waterEffectMask = null;
    if (this.residency) this.residency.release(WATER_EFFECT_MASK_KEY);
    else if (this._waterEffectCanvas) this._waterEffectCanvas.width = this._waterEffectCanvas.height = 0;
    this._waterEffectCanvas = null;
  }

  _releaseWater() {
    this.waterLayer = null;
    this.waterRecipe = null;
    if (this.residency) this.residency.release(WATER_CAPTURE_KEY);
    else if (this._waterCaptureCanvas) this._waterCaptureCanvas.width = this._waterCaptureCanvas.height = 0;
    this._waterCaptureCanvas = null;
    if (this.residency) this.residency.release(ARRIVAL_LAYER_KEY);
    else if (this._arrivalCanvas) this._arrivalCanvas.width = this._arrivalCanvas.height = 0;
    this._arrivalCanvas = null;
    if (this.residency) this.residency.release(WATER_LAYER_KEY);
    else if (this._waterCanvas) this._waterCanvas.width = this._waterCanvas.height = 0;
    this._waterCanvas = null;
    if (this.residency) this.residency.release(WATER_SHORE_MASK_KEY);
    else if (this._waterShoreMask) this._waterShoreMask.width = this._waterShoreMask.height = 0;
    this._waterShoreMask = null;
    this.scene?.releaseWaterTarget?.();
  }

  _keepWater(ctx, stage) {
    this.waterLayer = null;
    if (openingOcean01(this.frame?.rise01) >= 1) { this._releaseWater(); return; }
    if (!this.waterOutputSize || !this.waterEffectMask || this.incomingViewId || this.arrival < .999 || !this.scene?.renderWater) return;
    const scale = hybridWaterScale(this.waterOutputSize, ctx.canvas);
    const w = Math.max(2, Math.round(ctx.canvas.width * scale)), h = Math.max(2, Math.round(ctx.canvas.height * scale));
    let c = this._waterCanvas;
    if (!c || c.width !== w || c.height !== h || this.residency && this.residency.get(WATER_LAYER_KEY) !== c) {
      this._releaseWater();
      const res = this.residency?.reserve({ key: WATER_LAYER_KEY, bytes: w * h * 4, owner: 'range-water' });
      if (this.residency && !res) return;
      c = this._makeCanvas(w, h); this._waterCanvas = c;
      if (res && !this.residency.commit(res, c, x => { x.width = x.height = 0; if (this._waterCanvas === x) this._waterCanvas = null; })) {
        this._waterCanvas = null; return;
      }
    }
    const nativeWidth = ctx.canvas.width, nativeHeight = ctx.canvas.height;
    let mask = this._waterShoreMask;
    if (!mask || mask.width !== nativeWidth || mask.height !== nativeHeight || this.residency && this.residency.get(WATER_SHORE_MASK_KEY) !== mask) {
      if (this.residency) this.residency.release(WATER_SHORE_MASK_KEY);
      const res = this.residency?.reserve({ key: WATER_SHORE_MASK_KEY, bytes: nativeWidth * nativeHeight * 4, owner: 'range-water' });
      if (this.residency && !res) return;
      mask = this._makeCanvas(nativeWidth, nativeHeight); this._waterShoreMask = mask;
      if (res && !this.residency.commit(res, mask, x => { x.width = x.height = 0; if (this._waterShoreMask === x) this._waterShoreMask = null; })) {
        this._waterShoreMask = null; return;
      }
    }
    const low = this.scene.renderWater(this._sideFrame(), this.viewId, this.scene.size.width, this.scene.size.height);
    if (!low) return;
    const maskCtx = mask.getContext('2d'), t = ctx.getTransform();
    maskCtx.setTransform(1, 0, 0, 1, 0, 0); maskCtx.clearRect(0, 0, nativeWidth, nativeHeight);
    maskCtx.imageSmoothingEnabled = false;
    maskCtx.setTransform(t.a, t.b, t.c, t.d, t.e, t.f);
    drawScene(maskCtx, this.scene, low, 0, 0, stage.width, stage.height);
    const sampling = this._coverageScale || 1;
    const img = this.scene.renderWater(this._sideFrame(), this.viewId, this.scene.size.width * scale / sampling, this.scene.size.height * scale / sampling);
    if (!img) return;
    const out = c.getContext('2d');
    out.setTransform(1, 0, 0, 1, 0, 0); out.clearRect(0, 0, w, h);
    out.setTransform(scale * t.a, scale * t.b, scale * t.c, scale * t.d, scale * t.e, scale * t.f);
    drawScene(out, this.scene, img, 0, 0, stage.width, stage.height);
    // With refined crest probes the layer keeps its own output-resolution
    // waterline: the probe's water edge cells paint the grid's wet cells'
    // dry pixels with the land beside them (RangeCrest). Otherwise it is cut
    // to the grid's own (native) shoreline.
    const fullShore = this.scene.crestProbeMode === 'refined' && !!this.crestEnabled;
    if (!fullShore) {
      out.setTransform(1, 0, 0, 1, 0, 0); out.globalCompositeOperation = 'destination-in';
      out.imageSmoothingEnabled = false; out.drawImage(mask, 0, 0, w, h);
    }
    out.setTransform(1, 0, 0, 1, 0, 0); out.globalCompositeOperation = 'destination-out';
    out.imageSmoothingEnabled = false; out.drawImage(this.waterEffectMask, 0, 0, w, h);
    out.globalCompositeOperation = 'source-over';
    this.waterLayer = c;
    this.waterRecipe = { frame: this.frame, sideFrame: this._sideFrame(), viewId: this.viewId, nativeWidth, nativeHeight,
      stageWidth: stage.width, stageHeight: stage.height, matrix: [t.a, t.b, t.c, t.d, t.e, t.f],
      shoreMask: fullShore ? null : mask, effectMask: this.waterEffectMask, sceneWidth: this.scene.size.width / sampling, sceneHeight: this.scene.size.height / sampling };
  }

  /** Captures can exceed the live window. Re-run the same frame and camera
   * at capture size, while retaining the exact native shoreline and effect
   * masks. On budget/context failure the already completed layer remains. */
  _captureWaterLayer(width, height) {
    const recipe = this.waterRecipe;
    if (!recipe || recipe.frame !== this.frame || recipe.shoreMask && !recipe.shoreMask.width || !recipe.effectMask?.width) return null;
    const scale = Math.min(width / recipe.nativeWidth, height / recipe.nativeHeight);
    const w = Math.max(2, Math.round(recipe.nativeWidth * scale)), h = Math.max(2, Math.round(recipe.nativeHeight * scale));
    if (w <= this.waterLayer.width && h <= this.waterLayer.height) return this.waterLayer;
    let canvas = this._waterCaptureCanvas;
    if (!canvas || canvas.width !== w || canvas.height !== h || this.residency && this.residency.get(WATER_CAPTURE_KEY) !== canvas) {
      if (this.residency) this.residency.release(WATER_CAPTURE_KEY);
      else if (canvas) canvas.width = canvas.height = 0;
      this._waterCaptureCanvas = null;
      recipe.captureWidth = recipe.captureHeight = null;
      const protect = [...(this.residency?.entries.keys() || [])];
      const res = this.residency?.reserve({ key: WATER_CAPTURE_KEY, bytes: w * h * 4, owner: 'range-water-capture', protect });
      if (this.residency && !res) return null;
      canvas = this._makeCanvas(w, h); this._waterCaptureCanvas = canvas;
      if (res && !this.residency.commit(res, canvas, c => { c.width = c.height = 0; if (this._waterCaptureCanvas === c) this._waterCaptureCanvas = null; })) {
        this._waterCaptureCanvas = null; return null;
      }
    }
    if (recipe.captureWidth === w && recipe.captureHeight === h) return canvas;
    const img = this.scene.renderWater(recipe.sideFrame || recipe.frame, recipe.viewId, recipe.sceneWidth * scale, recipe.sceneHeight * scale, { capture: true });
    if (!img) return null;
    const out = canvas.getContext('2d'), m = recipe.matrix;
    if (!out) return null;
    out.setTransform(1, 0, 0, 1, 0, 0); out.clearRect(0, 0, w, h);
    out.setTransform(scale * m[0], scale * m[1], scale * m[2], scale * m[3], scale * m[4], scale * m[5]);
    drawScene(out, this.scene, img, 0, 0, recipe.stageWidth, recipe.stageHeight);
    out.setTransform(1, 0, 0, 1, 0, 0); out.imageSmoothingEnabled = false;
    if (recipe.shoreMask) { out.globalCompositeOperation = 'destination-in'; out.drawImage(recipe.shoreMask, 0, 0, w, h); }
    out.globalCompositeOperation = 'destination-out'; out.drawImage(recipe.effectMask, 0, 0, w, h);
    out.globalCompositeOperation = 'source-over';
    recipe.captureWidth = w; recipe.captureHeight = h;
    return canvas;
  }

  drawWaterForeground(ctx, fit, caption = null, { capture = false } = {}) {
    const c = this.waterLayer && (capture ? this._captureWaterLayer(fit.width, fit.height) || this.waterLayer : this.waterLayer);
    if (!c?.width) return true;
    const b = caption?.plate > 0 ? caption.bounds : null, s = fit.scale;
    ctx.save(); ctx.beginPath(); ctx.rect(fit.x, fit.y, fit.width, fit.height);
    if (b) ctx.rect(fit.x + s * b.x, fit.y + s * b.y, s * b.width, s * b.height);
    ctx.clip(b ? 'evenodd' : 'nonzero');
    ctx.globalCompositeOperation = 'source-over'; ctx.imageSmoothingEnabled = true;
    ctx.drawImage(c, fit.x, fit.y, fit.width, fit.height); ctx.restore();
    return true;
  }

  /** One pass's render and copy cost: kept as the last pass and summed
   *  into the frame's totals (a frame has several passes, two sides each
   *  during a travel). */
  _noteTiming(renderMs, copyMs) {
    const t = this.timings;
    t.lastPartitionMs = renderMs;
    t.lastCopyMs = copyMs;
    t.frameRenderMs += renderMs;
    t.frameCopyMs += copyMs;
  }

  /**
   * Where each side draws its mid and near passes during travel, as width
   * fractions [x0, x1]: side A up to the far edge of that band's seam
   * feather, side B from its near edge (A everywhere while a late-joining B
   * is still fading in). Each side's depth pre-pass holds a nearer band only
   * there, so the far image never keeps ridge-shaped holes for ridges the
   * other side has replaced.
   */
  _travelBandColumns(width) {
    const fading = (this.incomingFade ?? 1) < 1;
    const out = { A: {}, B: {} };
    for (const [band, layer] of [['mid', PASS_LAYER.mid], ['near', PASS_LAYER.near]]) {
      const { lo, hi } = travelSpans(width, layer, this.seamP ?? 0, V2_TRAVEL_BANDS);
      out.A[band] = fading ? [0, 1] : [0, Math.min(1, Math.max(0, hi / width))];
      out.B[band] = [Math.min(1, Math.max(0, lo / width)), 1];
    }
    return out;
  }

  /**
   * Blend side A (left of the seam) and side B (right of it) in the
   * composition buffer, then copy it to the stage once. Each span of the
   * seam gives B a weight w (0 left of the feather, the band's weight inside
   * it, 1 right of it; all scaled by the incoming fade): A is drawn at 1 - w,
   * then B is ADDED at w ('lighter' on premultiplied pixels), so where both
   * sides are opaque the blend stays opaque -- a plain source-over pair would
   * leave the bands up to 25% see-through. Each render returns the shared
   * drawing buffer, so A is fully drawn before B is rendered.
   */
  _compositeSides(ctx, stage, layerKey, renderA, renderB, backing = null, { smooth = false, screenSpace = false } = {}) {
    const { lo, hi, bands } = travelSpans(stage.width, layerKey, this.seamP ?? 0, V2_TRAVEL_BANDS);
    const fadeB = this.incomingFade ?? 1;
    const far = stage.width * 2;
    const spans = [{ x0: -far, x1: lo, w: 0 }, ...bands.map((b) => ({ x0: b.x0, x1: b.x1, w: b.weightB })), { x0: hi, x1: far, w: 1 }]
      .filter((sp) => sp.x1 > sp.x0)
      .map((sp) => ({ ...sp, w: sp.w * fadeB }));
    const out = this._scratch;
    const a = renderA();
    if (!out) return false;
    // Scenic and ground images differ in size: blend in the top-left W x H
    // of the buffer (reserved at the scenic backing size, which the ground
    // image -- same scale, smaller stage -- never exceeds), so the buffer is
    // not reallocated between the two composites of one frame.
    const aRect = a ? sceneRect(this.scene, a) : null;
    const W = screenSpace ? ctx.canvas.width : Math.min(out.width, backing?.backingWidth || aRect?.width || out.width);
    const H = screenSpace ? ctx.canvas.height : Math.min(out.height, backing?.backingHeight || aRect?.height || out.height);
    const sctx = out.getContext('2d');
    const sx = W / stage.width;
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.globalAlpha = 1;
    sctx.globalCompositeOperation = 'source-over';
    sctx.clearRect(0, 0, W, H);
    const put = (img, x0, x1, alpha, op) => {
      if (!img || !(alpha > 0.001)) return;
      // Whole pixels: neighbouring bands share an exact edge (no
      // anti-aliased hairline where both would be partly transparent).
      const cx0 = Math.max(0, Math.round(x0 * sx)), cx1 = Math.min(W, Math.round(x1 * sx));
      if (!(cx1 > cx0)) return;
      sctx.save();
      sctx.beginPath();
      if (screenSpace) {
        const t = ctx.getTransform(); sctx.setTransform(t.a, t.b, t.c, t.d, t.e, t.f);
        sctx.rect(x0, 0, x1 - x0, stage.height); sctx.clip();
        sctx.setTransform(1, 0, 0, 1, 0, 0);
      } else { sctx.rect(cx0, 0, cx1 - cx0, H); sctx.clip(); }
      sctx.globalAlpha = Math.min(1, alpha);
      sctx.globalCompositeOperation = op;
      // A scene render is read where it was drawn, right after it (b
      // replaces a's pixels in the scene's drawing buffer).
      drawScene(sctx, this.scene, img, 0, 0, W, H);
      sctx.restore();
    };
    for (const sp of spans) put(a, sp.x0, sp.x1, 1 - sp.w, 'source-over');
    const b = renderB();
    for (const sp of spans) put(b, sp.x0, sp.x1, sp.w, 'lighter');
    if (!a && !b) return false;
    ctx.save();
    ctx.globalAlpha = this.arrival;
    ctx.globalCompositeOperation = 'source-over';
    if (screenSpace) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(out, 0, 0, W, H, 0, 0, W, H);
    } else if (smooth || !this.directTerrainMode || !this.drawTerrainImage?.(ctx, out, stage, { width: W, height: H })) {
      if (this.directTerrainMode) ctx.imageSmoothingEnabled = smooth;
      ctx.drawImage(out, 0, 0, W, H, 0, 0, stage.width, stage.height);
    }
    ctx.restore();
    this._lastComposite = { image: out, width: W, height: H };
    return true;
  }

  /** Composite the rock stage under the fixed-ground transform. */
  drawGround(ctx, stage) {
    this.stage = null;
    if (!this.active || !this.frame) return false;
    const needsGround = id => this.frame.compositions?.[id]?.foreground === 'ledge';
    const needsA = needsGround(this.viewId), needsB = this.incomingViewId && needsGround(this.incomingViewId);
    if (!needsA && !needsB) { this.scene.releaseGroundTarget?.(); return true; }
    const groundViewport = this.directTerrainMode
      ? directTerrainViewport(this.frame.groundViewport, this.pixelPolicy?.grid, this.outputSize) : null;
    const render = (id, side = 'A') => needsGround(id) ? this.scene.renderGround(this._sideFrame(side), id, { viewport: groundViewport }) : null;
    if (this.incomingViewId) {
      // The rock stage wears each side's material through the nearest seam;
      // its receivers (pools) come from whichever side holds the centre.
      let outA = null, outB = null, renderMs = 0;
      const g0 = performance.now();
      const timed = (fn) => () => { const r0 = performance.now(); const r = fn(); renderMs += performance.now() - r0; return r; };
      const drawn = this._compositeSides(ctx, stage, 'L5',
        timed(() => (outA = render(this.viewId))?.canvas),
        timed(() => (outB = render(this.incomingViewId, 'B'))?.canvas), this.frame.groundViewport);
      this.timings.frameRenderMs += renderMs;
      this.timings.frameCopyMs += performance.now() - g0 - renderMs;
      // Receivers (pools, wet masks) follow the side that visibly holds the
      // centre: B's seam weight there, scaled by its late-join fade.
      const { lo, hi, bands } = travelSpans(stage.width, 'L5', this.seamP ?? 0, V2_TRAVEL_BANDS);
      const cx = stage.width / 2;
      const seamW = cx < lo ? 0 : cx >= hi ? 1 : (bands.find((b) => cx >= b.x0 && cx < b.x1)?.weightB ?? 0.5);
      const bHolds = seamW * (this.incomingFade ?? 1) >= 0.5;
      this.stage = (bHolds ? outB : outA)?.stage || null;
      return drawn;
    }
    const g0 = performance.now();
    const out = render(this.viewId);
    const g1 = performance.now();
    if (!out) return false;
    ctx.save();
    ctx.globalAlpha = this.arrival;
    ctx.globalCompositeOperation = 'source-over';
    const rect = sceneRect(this.scene, out.canvas);
    if (!this.directTerrainMode || !this.drawTerrainImage?.(ctx, out.canvas, stage, { width: rect.width, height: rect.height })) {
      if (this.directTerrainMode) ctx.imageSmoothingEnabled = false;
      ctx.drawImage(out.canvas, rect.x, rect.y, rect.width, rect.height, 0, 0, stage.width, stage.height);
    }
    ctx.restore();
    this.timings.frameRenderMs += g1 - g0;
    this.timings.frameCopyMs += performance.now() - g1;
    this.stage = out.stage;
    return true;
  }

  /** Any actual travel side has adopted geographic foreground ownership. */
  get hasViewComposition() {
    return this.active && [this.viewId, this.incomingViewId].some(id => id && this.frame?.compositions?.[id]);
  }

  /** Wet receivers for GroundResponse / reflections: exact pool polygons
   *  in fixed-ground coordinates (no rectangles). */
  groundReceivers() {
    if (!this.active || !this.stage || this.arrival < 1) return null;
    return { wetMasks: this.stage.wetMasks, litEdges: [], pools: this.stage.pools };
  }

  /** Small enough for the control to poll while paused; unlike the full
   *  snapshot this does not copy scene, terrain or residency diagnostics. */
  status() {
    const selectedViewId = this.forcedViewId || this.viewId || this._wants[0]?.id || null;
    const runtimeReady = this.runtimeState === 'ready' && !!this.scene && !this.scene.contextLost;
    const active = this.active && runtimeReady;
    const fallbackReason = active ? null : this.failures.get(selectedViewId)
      || (this.scene?.contextLost ? 'context-lost' : this.reason);
    return {
      mode: this.mode, requestedMode: this.mode, resolvedMode: active ? 'v2' : 'legacy',
      tourMode: this.tourMode, active, viewId: active ? this.viewId : null, selectedViewId,
      runtime: this.runtimeState, runtimeReady, reason: this.reason, fallbackReason,
      tourPreparation: { ...this._tourPreparation,
        requestedUpgradeIntended: this.upgradeIntended, effectiveUpgradeIntended: this.tour ? !!this.tour.upgradeIntended : null },
      generation: this.generation,
      cameraRails: { scheduleId: this.cameraSchedule?.id ?? null, requestedMultiplier: this.cameraSchedule?.requestedMultiplier ?? 3,
        from: active ? this.frame?.railSides?.A ?? null : null, to: active ? this.frame?.railSides?.B ?? null : null },
      songprintOrbit: active && this.skyPan?.songprintOrbit === true,
      shotTours: { enabled: this.shots.enabled, active: this.active && this.cameraTourActive, views: this.shots.status() },
      cameraStudio: this.scene?.cameraStudioStatus?.(active ? this.viewId : selectedViewId, this.frame?.cameraStudio)
        || cameraStudioStatus(this.frame?.cameraStudio, { fullCoverage: !!this.tourMode }),
    };
  }

  /** The shot tour state of one view at a heard time (capture diagnostics). */
  shotState(viewId, timeMs) { return this.shots.stateAt(viewId, timeMs); }

  /** The current tour timelines and committed horizon for an in-place
   *  rebuild of the same song. An export's own plans were never heard. */
  cameraContinuation(committedThroughMs) { return this.exportMode ? null : this.shots.continuation(committedThroughMs); }

  snapshot() {
    return {
      ...this.status(),
      tour: this.tour ? { durationMs: this.tour.durationMs, heroes: this.tour.heroes, notes: this.tour.notes, meanQualityRatio: this.tour.meanQualityRatio, heroFraming: this.tour.heroFraming || [], heroCoverage: this.tour.heroCoverage || null } : null,
      forcedCandidate: !!this.forced?.forcedCandidate, forcedViewId: this.forcedViewId, diag: this.diag,
      generation: this.generation, runtime: this.runtimeState, runtimeAttempts: this.runtimeAttempts, arrival: this.arrival, incomingFade: this.incomingFade, incomingViewId: this.active ? this.incomingViewId : null, seamP: this.seamP ?? null,
      failures: Object.fromEntries(this.failures), deferred: [...this.deferred.keys()], frameId: this.frameId, progress01: this.frame?.progress01 ?? null,
      scene: this.scene?.snapshot?.() || null, residency: this.residency?.snapshot?.() || null,
      narrative: this.frame?.narrative || null,
      timings: { ...this.timings }, catalogVersion: this.catalog.catalogVersion,
      crest: { ...this.crest.diagnostics, enabled: this.crestEnabled, probe: this.scene?.crestProbeMode ?? null },
      songRange: this._songRangeSnapshot(),
      signaturePerformance: this.frame?.performance?.signature ? {
        ...this.frame.performance.signature,
        cues: this._riseMgr?.landscapeScore?.signatureScore?.cues ?? null,
        evidence: this._riseMgr?.landscapeScore?.signatureScore?.evidence ?? null,
      } : null,
    };
  }

  /** Which slot is rising now (song range composition, Phase 4): the
   *  frame's slot rises, the section heard and the schedule's owners. */
  _stageRiseSnapshot() {
    const stageRise = this._riseMgr?.landscapeScore?.stageRise, f = this.frame;
    if (!stageRise) return null;
    const t = f?.timeMs, section = Number.isFinite(t) ? this._riseMgr.sections?.find((x) => t >= x.startMs && t < x.endMs) : null;
    return { mode: stageRise.mode, labels: stageRise.labels, timeMs: Number.isFinite(t) ? t : null,
      rise01: f?.rise01 ?? null, slotRise01: f?.slotRise01 ?? null,
      section: section ? { label: section.label ?? null, role: section.role ?? null, kind: section.kind ?? null,
        provenance: section.provenance ?? null, confidence: section.confidence ?? null,
        startMs: section.startMs, endMs: section.endMs } : null };
  }

  /** The song's composed range, if any: its view, plan key and state. */
  _songRangeSnapshot() {
    for (const c of this.sceneByBiome?.values?.() || []) {
      if (!c?.songRange) continue;
      const id = c.view.id, failed = this.failures.has(id);
      return { viewId: id, key: c.view.songRange?.key ?? null, forced: !!c.forced, biome: c.view.biome,
        state: failed ? 'fallback' : this.scene?.isReady?.(id) ? 'ready' : 'preparing',
        fallbackViewId: c.fallback?.view?.id ?? null, failure: failed ? this.failures.get(id) : null,
        rise: this._stageRiseSnapshot() };
    }
    return null;
  }

  dispose() {
    this.crest.release();
    this._releaseNearOcclusion();
    this._releaseWater();
    this._releaseWaterEffects();
    this._readinessOwner = {};
    this._returningRange = null;
    this._tourAbort?.abort();
    this._replanAbort?.abort();
    this._releaseScratch();
    if (this.residency && this.generation) this.residency.cancelGeneration(this.generation);
    this.scene?.dispose();
    this.scene = null;
    this.active = false;
    this.frame = null;
    this.viewId = null;
    this.incomingViewId = null;
    this._runtimeEpoch++; // a load still in flight must not publish
    this.runtimeState = this.enabled ? 'idle' : 'off';
  }
}

export { viewportState };
