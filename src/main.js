import { resizeStageCanvas } from './render/CanvasResidency.js';
import { ensureRidgeMusicSession, upgradeRidgeMusicSession } from './world/RidgeMotionHistory.js';
// Bootstrap: file loading UI, audio-clock-driven game loop (spec §6.1).
import { Conductor } from './core/Conductor.js';
import { advanceFixedStepClock } from './core/FixedStepClock.js';
import { ParamBus } from './core/ParamBus.js';
import { synthesizeEnergyCurves } from './core/EnergyCurvesSynth.js';
import { buildDemoSong } from './core/DemoSong.js';
import { audioToTimeline } from './audio/AudioAdapter.js';
import {
  OPENING_SECONDS, asOpening, buildAudioOverview, sliceAudioBuffer, useOpeningAnalysis,
} from './audio/OpeningAnalysis.js';
import {
  AUDIO_LOAD_LIMITS, accumulateDecodedAudioBytes, accumulateDecodedByteLength,
  accumulateEncodedAudioBytes, audioAbortError, throwIfAborted, validateAudioFiles,
  validateDecodedAudioBuffer, validateDecodedByteLength,
} from './audio/loadLimits.js';
import { Simulation } from './sim/Simulation.js';
import { resolveRendererMode } from './render/WebGLRenderer.js';
import { graphicsReport } from './render/GraphicsDiagnostics.js';
import { hitTestComposerStrip } from './render/Renderer.js';
import { AudioEngine } from './audio/AudioEngine.js';
import { renderDemoSongToAudioBuffer } from './audio/DemoSongRender.js';
import { VisionLoop } from './vision/VisionLoop.js';
import { DebugOverlay } from './ui/DebugOverlay.js';
import { FileChooserSupport } from './ui/FileChooserProbe.js';
import { prepareSongTerrain } from './world/terrain/RangeLibrary.js';
import { dualSummitsSelection } from './world/alpine/DualSummitsMusic.js';
import { buildSongIdentity, identityProvisional, provisionalIdentity } from './audio/WholeSongIdentity.js';
import {
  openAudioUrl, UrlAudioError, fetchAudioAsFile, classifyUrl,
} from './net/UrlAudioSource.js';
import { RecalibrationOverlay } from './ui/RecalibrationOverlay.js';
import { rangeCaptionFor, sceneCaptionFor, captionAt, CAPTION_DELAY_MS } from './ui/RangeCaption.js';
import { setCaptionDetails } from './ui/PixelCaption.js';
import { titleCardFor } from './ui/TitleCard.js';
import { TITLE_CARD_END_MS } from './core/OpeningTimeline.js';
import { pixelRenderPolicy } from './render/PixelRenderPolicy.js';
import { realBiomeByName, ecoregionOfRange } from './world/RealBiomes.js';
import { travelMs } from './world/BiomeSchedule.js';
import { noteRangeShown } from './world/terrain/RangeHistory.js';
import { groundSpeedMps } from './world/terrain/ProfileTravel.js';
import { TERRAIN_STRIP_WIDTH } from './world/terrain/StripRead.js';
import { DrawErrorLog } from './render/DrawErrorLog.js';
import { ROLE_LOW, ROLE_HIGH, GrooveFingerprint } from './sim/GrooveFingerprint.js';
import { BT_LATENCY_TRIM_MS, getStoredGroove, setStoredGroove } from './ui/Accessibility.js';
import { getVisualStyle } from './render/VisualStyle.js';
import { PerfGovernor, resolvePerfStartLevel, MAX_LEVEL as PERF_MAX_LEVEL } from './render/PerfGovernor.js';
import { resetSyncWaits, takeSyncWaits, lastSyncWaits } from './render/SyncWaits.js';
import { sharedResidency } from './render/GraphicsResidency.js';
import { RangePresentation, resolveRangeMode } from './world/alpine/RangePresentation.js';
import { INLAND_RIVER_FLOW } from './world/alpine/TerrainPackage.js';
import { openCameraRun, cameraSongOptions, railPaceControlState } from './ui/CameraRun.js';
import { applyTerrainTourPolicy, captureTourTerrainState, restoreTourTerrainState } from './ui/TourTerrain.js';
import { rangeTourControlState } from './ui/RangeTourControl.js';
import { stepDetail, detailKeyDelta, snapshotFileName, captureDetailSnapshots, canvasToPng, snapshotCapturePlan } from './ui/DetailSnapshots.js';
import { REEL_TARGET_SIZE, sizeLabel, reelFileName, planReelRenders, stepTargets, warmupTimes, describeReelSave,
  createReelSaver, ReelSaveCancelled, ReelSizeError, classifyArmError } from './ui/ReelExport.js';
import { residencyBudgetFor } from './render/GraphicsResidency.js';
import { shouldSuggestLandscape } from './render/StagePresets.js';
import { createPresentingRenderer } from './render/PresentingRenderer.js';
import { VoxelRange, voxelRangeRequested } from './render/VoxelRange.js';
import { directTerrainExperiment } from './render/DirectTerrainExperiment.js';
import { createRenderReadyPlayback, waitForScenicReady } from './render/RenderReadyPlayback.js';
import { stageOutputSize } from './render/RenderOutputSize.js';
import { PixelPresentation, fitPixelRect } from './render/PixelPresentation.js';
import { FrameCadence } from './render/FrameCadence.js';
import { readDisplayPrefs, writeDisplayPrefs, resolvePresentation } from './render/DisplayProfile.js';
import { emaFps, resolveFpsHudVisible, PresentedFpsMeter } from './render/FpsMeter.js';
import { LoadingShow } from './ui/LoadingShow.js';
import { TitleBackdrop } from './ui/TitleBackdrop.js';
import { clientToStageCoords } from './ui/StageCoords.js';
import {
  KeepAwake, shouldAbsorbTap, isSystemFullscreenDrop, isDisplaySleepGap,
} from './ui/KeepAwake.js';
import { cssVarMap } from './render/spectral.js';
import { resolveDurationMs } from './core/SongDuration.js';
import { formatSeed, parseSeed } from './utils/seed.js';
import { groundLyrics, hasUsableLyrics } from './lyrics/LyricGrounding.js';
import { fetchLyricsCached } from './lyrics/LyricsClient.js';
import { toBlocks, labelBlocks } from './lyrics/LyricStructure.js';
import { isVocalStemName, vocalActivity, syllableOnsets, alignBlocks } from './lyrics/StemAlign.js';
import { visualNow, VISUAL_LEAD_MS } from './core/ChoreoClock.js';
import { CaptureClock } from './core/CaptureClock.js';
import {
  SyncCalibrator, syncStatusText, syncResultText, positiveTrimCeilingMs, beatPulse01,
  PHASE_EAR, PHASE_EYE,
} from './sim/SyncCalibrator.js';
import { buildWorldVariant, scoreWorlds, formatFitDiagnostic } from './world/WorldScore.js';
import {
  DEFAULT_WORLD_ID, setCustomWorld, clearCustomWorld, getCustomWorld, getWorld, listWorlds, resolveWorldId,
} from './world/Worlds.js';
import { fingerprintBufferOffThread } from './audio/FingerprintWorkerClient.js';
import { readVisionConfig, persistVisionConfig } from './vision/config.js';
import { packBundle, unpackBundle } from './audio/AnalysisBundle.js';
import { analyzeSongprintOffThread } from './audio/SongprintWorkerClient.js';
import {
  analysisCacheKey, fileSignature, getBundle, putBundle, recallFingerprint, rememberFingerprint,
} from './audio/AnalysisCache.js';
import { SongRecorder, recordingBudgetBytes } from './render/SongRecorder.js';
import { readRenderQuality, writeRenderQuality, renderQualityLevel } from './render/RenderQuality.js';
import {
  estimateExportBytes,
  formatBytes, formatElapsed, exportFileName, describeResult, describeEarlyStop,
} from './render/VideoExport.js';
import { stepExportClock, evenExportSize } from './render/BulkExport.js';
import { rangeUserCamera } from './world/alpine/RangeCamera.js';
import { attachRangeZoomInput } from './ui/RangeZoomInput.js';
import { normalizeCameraStudioSettings } from './world/alpine/CameraStudio.js';
import { CameraStudioPanel } from './ui/CameraStudioPanel.js';
import { VideoExportSession, waitForExport } from './ui/VideoExportSession.js';
import { MAX_MP4_BUFFER_BYTES, resolveMp4ExportSettings, estimateMp4ExportBytes, mp4ExportFileName, exportMp4, checkMp4ExportSupport } from './render/Mp4Export.js';
import { MusicLibrary } from './library/MusicLibrary.js';
import { createSongWorldRecord, describeSongWorld } from './library/SongWorld.js';
import { folderPickerMode } from './library/FolderPickerMode.js';
import { LibraryPanel } from './ui/LibraryPanel.js';
import { createAudioSelection } from './audio/AudioSelection.js';
import { normalizeSourceMetadata } from './audio/SourceMetadata.js';
import {
  resolveAudioIdentity, sessionSongName, terrainLyricSections, adoptAudioSessionAnalysis, adoptAudioSessionLyrics,
} from './audio/AudioSessionIdentity.js';
import { PlexSource } from './net/PlexSource.js';
import { PlexLibraryPanel } from './ui/PlexLibraryPanel.js';
import { recentlyPlayed, displayTitle, displayArtist, untaggedTracks, randomTrack } from './library/TrackIndex.js';
import { PlaybackSequence } from './library/PlaybackSequence.js';
import { ContinuousPlayback } from './library/ContinuousPlayback.js';
import { appSettings, cameraStudioPreferences, setCameraStudioPreferences } from './config/appSettings.js';
import { CAMERA_STUDIO_SETTING_IDS } from './config/settingsRegistry.js';
import { mountSettingsPanel } from './ui/SettingsPanel.js';
import { COMPILED_PILOT, COMPILED_ASSET_DIR, compiledManifestPath } from './world/alpine/CompiledTerrain.js';
import { ensureReadPermission } from './library/LibraryScanner.js';


const STEP_MS = 1000 / 120;

// Settings: one registry (src/config/settingsRegistry.js) and one store
// resolve URL overrides, saved preferences and defaults. The panel is
// generated before any control below is looked up by id; applySettingChange
// (further down) carries each change to the running app at its lifecycle
// boundary. See docs/settings.md.
const settings = appSettings();
const settingsPanel = mountSettingsPanel(document.getElementById('settingsPanel'), { store: settings, ...settingsPanelHooks() });

const canvas = document.getElementById('stage');
const errorBannerEl = document.getElementById('errorBanner');
const errorBannerTextEl = document.getElementById('errorBannerText');
const errorBannerCloseEl = document.getElementById('errorBannerClose');
let errorBannerTimer = null;
/** The one user-facing failure surface for this whole app -- replaces the
 *  five native alert() calls that used to dump raw exception text into a
 *  browser dialog. Auto-dismisses after a while but stays reachable via
 *  the close button; a second failure just restarts the timer/text rather
 *  than stacking banners. */
function showErrorBanner(message) {
  if (!errorBannerEl || !errorBannerTextEl) { window.alert(message); return; } // defensive: markup missing
  errorBannerTextEl.textContent = message;
  errorBannerEl.classList.remove('hidden');
  clearTimeout(errorBannerTimer);
  errorBannerTimer = setTimeout(() => errorBannerEl.classList.add('hidden'), 9000);
}
errorBannerCloseEl?.addEventListener('click', () => {
  clearTimeout(errorBannerTimer);
  errorBannerEl?.classList.add('hidden');
});

// Any failure that escapes every local try/catch still reaches the player
// as a plain-language banner instead of vanishing into the console --
// previously the only user-facing error surface was five specific
// alert() call sites, so anything outside those was invisible.
window.addEventListener('error', (e) => {
  console.error('[unhandled error]', e.error || e.message);
  showErrorBanner('Something went wrong. Try reloading, or drop your file again.');
});
window.addEventListener('unhandledrejection', (e) => {
  console.error('[unhandled rejection]', e.reason);
  showErrorBanner('Something went wrong. Try reloading, or drop your file again.');
});

const loaderEl = document.getElementById('loader');
const dropzoneEl = document.getElementById('dropzone');
const fileInputEl = document.getElementById('fileInput');
const demoBtnEl = document.getElementById('demoBtn');
const browseBtnEl = document.getElementById('browseBtn');
const urlLoadEl = document.getElementById('urlLoad');
const urlLoadWhyEl = document.getElementById('urlLoadWhy');
const urlLoadFormEl = document.getElementById('urlLoadForm');
const urlLoadInputEl = document.getElementById('urlLoadInput');
const urlLoadBtnEl = document.getElementById('urlLoadBtn');
const urlLoadStatusEl = document.getElementById('urlLoadStatus');
const urlLoadListEl = document.getElementById('urlLoadList');
const urlLoadCrumbEl = document.getElementById('urlLoadCrumb');
const urlLoadOpenBtnEl = document.getElementById('urlLoadOpenBtn');
// Every song plays in Landscape. A Landscape start waits this long for the
// song's biomes to load before starting on the bundled Tetons instead.
const BIOME_WAIT_MS = 2500;
const progressEl = document.getElementById('progressText');
const hudEl = document.getElementById('hud');
const hudRightEl = document.getElementById('hudRight');
const hudLeftEl = document.getElementById('hudLeft');
const rangeCaptionDetailsEl = document.getElementById('rangeCaptionDetails');
const completePanelEl = document.getElementById('completePanel');
const completeSongNameEl = document.getElementById('completeSongName');
const completeSeedEl = document.getElementById('completeSeed');
const copySeedBtnEl = document.getElementById('copySeedBtn');
const resultsGridEl = document.getElementById('resultsGrid');
const playAgainBtnEl = document.getElementById('playAgainBtn');
const replaySameSeedBtnEl = document.getElementById('replaySameSeedBtn');
const replayNewSeedBtnEl = document.getElementById('replayNewSeedBtn');
const completeRandomSongBtnEl = document.getElementById('completeRandomSongBtn');
const completeNewSeedRowEl = document.getElementById('completeNewSeedRow');
const completeNewSeedInputEl = document.getElementById('completeNewSeedInput');
const completeNewSeedStartBtnEl = document.getElementById('completeNewSeedStartBtn');
const completeNewSeedCancelBtnEl = document.getElementById('completeNewSeedCancelBtn');
const landscapeHintEl = document.getElementById('landscapeHint');
const debugOverlayEl = document.getElementById('debugOverlay');
const fpsHudEl = document.getElementById('fpsHud');
const pauseBtnEl = document.getElementById('pauseBtn');
const stopBtnEl = document.getElementById('stopBtn');
const fullscreenBtnEl = document.getElementById('fullscreenBtn');
const btLatencyBtnEl = document.getElementById('btLatencyBtn');
const btLatencyPopoverEl = document.getElementById('btLatencyPopover');
const btLatencyInputEl = document.getElementById('btLatencyInput');
const btLatencyApplyBtnEl = document.getElementById('btLatencyApplyBtn');
const btLatencyOffBtnEl = document.getElementById('btLatencyOffBtn');
const dragOverlayEl = document.getElementById('dragOverlay');
const filmstripEl = document.getElementById('filmstrip');
const filmstripModalEl = document.getElementById('filmstripModal');
const filmstripModalTitleEl = document.getElementById('filmstripModalTitle');
const filmstripModalCloseEl = document.getElementById('filmstripModalClose');
const filmstripModalImgEl = document.getElementById('filmstripModalImg');
const filmstripModalDownloadEl = document.getElementById('filmstripModalDownload');
const filmstripModalSaveEl = document.getElementById('filmstripModalSave');
const filmstripModalStatusEl = document.getElementById('filmstripModalStatus');
const filmstripActionsEl = document.getElementById('filmstripActions');
const filmstripSaveAllEl = document.getElementById('filmstripSaveAll');
const filmstripStatusEl = document.getElementById('filmstripStatus');
const filmstripFilesEl = document.getElementById('filmstripFiles');
const filmstripModalFilesEl = document.getElementById('filmstripModalFiles');
const auditionPanelEl = document.getElementById('auditionPanel');
const auditionHeadingEl = document.getElementById('auditionHeading');
const auditionCanvasEl = document.getElementById('auditionCanvas');
const auditionTextEl = document.getElementById('auditionText');
const auditionBarFillEl = document.getElementById('auditionBarFill');
const lyricsRowEl = document.getElementById('lyricsRow');
const lyricsStatusEl = document.getElementById('lyricsStatus');
const lyricsFieldsEl = document.getElementById('lyricsFields');
const lyricsArtistInputEl = document.getElementById('lyricsArtistInput');
const lyricsTitleInputEl = document.getElementById('lyricsTitleInput');
const lyricsFindBtnEl = document.getElementById('lyricsFindBtn');
const lyricsSkipBtnEl = document.getElementById('lyricsSkipBtn');
const lyricsNoneBtnEl = document.getElementById('lyricsNoneBtn');
const calibrateBtnEl = document.getElementById('calibrateBtn');
const recalibration = new RecalibrationOverlay({
  panel: document.getElementById('recalPanel'),
  number: document.getElementById('recalNumber'),
  instruction: document.getElementById('recalInstruction'),
  pips: document.getElementById('recalPips'),
  confFill: document.getElementById('recalConfFill'),
  status: document.getElementById('recalStatus'),
  marker: document.getElementById('recalMarker'),
});
// Cross-song groove profile (GrooveFingerprint), rehydrated once at startup
// and handed to every Simulation built afterwards.
const groove = new GrooveFingerprint(getStoredGroove());
// Frame-loop failures, counted and shown rather than swallowed.
const drawErrors = new DrawErrorLog();
let grooveSaveDue = false;
let grooveSaveAtMs = 0;
const GROOVE_SAVE_DEBOUNCE_MS = 2000; // wall-clock auto-dismiss for the nudge

const conductor = new Conductor();
const paramBus = new ParamBus();
let audioEngine = null;
let sim = null;
const rangeNavigationEl = document.getElementById('rangeNavigation');
const rangeSeekEl = document.getElementById('rangeSeek');
rangeSeekEl?.addEventListener('change', () => { if (sim) seekSong(Number(rangeSeekEl.value) * 1000); });
document.getElementById('rangeRestart')?.addEventListener('click', () => { if (sim) seekSong(0); });
const rangeListening = true;
let renderer = null;
let titleBackdrop = null; // living title-screen backdrop (drawn while !running)
let titleRafHandle = null;
const playbackCadence = new FrameCadence();
const titleCadence = new FrameCadence();
let lastSpecSig = null; // cache-gate for the One-Spectrum CSS var sync (write only on key/form change)
// A second, much coarser gate for the --glow-* tokens. See the note on
// #app::before in style.css: those three feed a larger-than-viewport element
// under a 48px blur, so each rewrite is a full-viewport repaint at display
// resolution -- the one CSS variable write in this app whose cost is worth a
// gate of its own. 30 degrees rather than the chrome's 3.
const GLOW_SHIFT_STEP_DEG = 30;
let lastGlowSig = null;
let visionLoop = null;
let debugOverlay = null;
let perfGovernor = null;
let fixturePerfLevel = null; // evidence preference survives governor replacement on analysis adoption/seek
let sceneEpoch = 0; // page-local identity of a constructed simulation, independent of load generation
let sceneGeneration = null;
let sceneStartMs = 0;
let sceneStartedAtMs = null;
let performanceHistoryGeneration = null;
let previousScenePerformance = []; // first measured scene plus the seven most recent completed scenes
let omittedScenePerformance = 0;
let renderedFrames = 0; // successful playback callbacks only; never reset on a scene rebuild
let lastRenderAtMs = null;
let lastFrameTiming = null;
let lastRafMs = null; // separate from lastNowMs (audio clock) -- tracks real rAF-to-rAF cadence for the perf governor
let lastRenderedWorkMs = null; // CPU submission work, never vsync wait or a skipped draw
let lastRenderedSyncWaitMs = null; // the part of that callback spent in synchronous GPU waits (SyncWaits.js)
let rafHandle = null; // tracks the pending frame() call so a mid-song file
                       // drop can cancel the old loop instead of stacking a
                       // second one alongside it
let lyricsDisabled = !settings.get('lyrics'); // "No lyrics": the Timed lyric grounding setting, inverted
let btLatencyTrimMs = settings.get('btLatency'); // manual Bluetooth output-latency correction, player-entered ms; 0 = off
/** Derives that trim from tapping during a Sync pass. See SyncCalibrator.js:
 *  the player's taps are treated as canon, and the value moves after each
 *  one rather than at the end of the pass. */
const syncCalibrator = new SyncCalibrator(btLatencyTrimMs);

/** Effective output latency for beat-anchored visuals: AudioEngine's
 *  auto-detected figure, plus the manual Bluetooth trim the player has
 *  typed in (0 if they haven't set one). The one place this composition
 *  happens -- every consumer (Simulation's per-step envelopes, tap
 *  calibration) reads through here rather than each re-adding the trim its
 *  own way.
 *
 *  Only the trim's POSITIVE part belongs here -- a negative trim (audio
 *  needs to run later relative to visuals, not the other way round) is
 *  applied on the audio side instead, via applyBtLatencyToAudioEngine's
 *  audioEngine.setAudioDelayMs, since a visual can never be shown before
 *  its own real time arrives. */
function effectiveOutputLatencyMs() {
  return audioEngine.outputLatencyMs + Math.max(0, btLatencyTrimMs);
}

/** Recorded audio is tapped before hardware output latency, so an export's
 * choreography must use the same zero-latency clock rather than baking this
 * room's device/Bluetooth compensation into the video.
 *
 * NOT the presentation lead, which a captured frame also does not need --
 * that one is still baked into the recorded choreography, and taking it out
 * is its own piece of work. See docs/video-export.md. */
function choreographyOutputLatencyMs() {
  return captureClock.captureRequested ? 0 : effectiveOutputLatencyMs();
}

/** The other half of the signed BT trim (see effectiveOutputLatencyMs): a
 *  negative value delays the actual audio output by that many ms instead of
 *  asking visuals to run backward. Called once at startup and again on
 *  every trim change -- audioEngine itself only exists once the player has
 *  started a song, so this is a no-op (and re-applied by the next call)
 *  until then. */
function applyBtLatencyToAudioEngine() {
  audioEngine?.setAudioDelayMs(Math.max(0, -btLatencyTrimMs));
}
// Dev surfaces (the `` ` ``/V/T debug overlay + its per-frame render cost,
// and the developer-oriented half of the title screen's key legend) are
// gated behind ?dev=1. V and T sit on bare letter keys right next to the
// gameplay keys F/J -- a player mashing during a hard section, or on a
// non-QWERTY layout, can land on them by accident and silently change
// engine behavior with no visible indication of what happened. Ungated:
// P (fps) and F3 (section labels), both self-explanatory and reversible.
// The Developer keys and overlay setting (?dev=1); live.
let DEV_MODE = settings.get('dev');
// One look remains; the retired ?style= parameter is reported, not read.
let visualStyle = getVisualStyle();
paramBus.visualStyle = visualStyle;



// Guided calibration was previously reachable only via the C key -- this
// is the only way to reach it on a phone or tablet.
if (calibrateBtnEl) {
  calibrateBtnEl.addEventListener('click', () => {
    if (recalibration.active) endRecalibration(); else startRecalibration();
  });
}
let loadShow = null; // percussion loading show, created in bootAudio
const audioSelections = createAudioSelection();
let loadGen = 0;     // a newer load cancels a stale audition gate's start

// Retained so "Replay seed" can restart the same song without a page reload
// (sim is fully seeded + autoplay-driven). `lastAudioBuffer` is the decoded
// recording (or the rendered sample) the song plays from.
let lastTimelineData = null;
// The whole-song analysis of a song started on its opening
// (OpeningAnalysis.js), while it is still running; null otherwise.
let fullAnalysisPending = null;
// What the running song was started with, so an in-place rebuild keeps it.
let lastStartExtra = {};
// Camera history belongs to a run, beyond disposable Simulation rebuilds.
let bulkExportArmed = false;
let cameraRun = null;
let activeCameraSchedule = null;
let requestedRailPace = settings.get('rangePace');
let lastAudioBuffer = null;
let lastWorldId = DEFAULT_WORLD_ID;
// The stock world the song's tailored world was built on (playSelectedWorld),
// so the whole-song identity hand-off can tailor it again.
let lastBaseWorldId = null;
let pendingWorldStart = null;
let lastFitDiagnostic = null;
let lastSongName = 'song';
let lastSongSeed = null; // 32-bit seed used for the run that just finished
const videoExportSession = new VideoExportSession({ onState: syncVideoExportState });
let cameraStudioSettings = normalizeCameraStudioSettings(cameraStudioPreferences(settings));

// Logical composition stays 1280×720. Live output uses the selected pixel
// grid; exports retain their independently requested output dimensions.
const STAGE_W = 1280;
const STAGE_H = 720;
function displayStorage() { try { return localStorage; } catch { return null; } }
let displayPrefs = readDisplayPrefs(displayStorage());
let generalQuality = readRenderQuality(displayStorage(), displayPrefs.quality);
// Migrate the old Economy choice into the separate general detail budget.
displayPrefs = { ...displayPrefs, quality: 'auto' };
writeRenderQuality(displayStorage(), generalQuality);
const selectionExportSettings = new WeakMap();
writeDisplayPrefs(displayStorage(), displayPrefs);
// The effective preferences: a URL override applies to this visit only, so
// it is merged after the saved record is migrated and written back.
generalQuality = settings.get('maxQuality');
function songprintSweepPreferences() {
  return { effect: settings.get('songprintEffect'), periodSec: settings.get('songprintSweepPeriod'),
    withAudio: settings.get('songprintAudioResponse'), entities: settings.get('songprintEntities') };
}
displayPrefs = { ...displayPrefs, pixelGrid: settings.get('pixelGrid'), pixelMotion: settings.get('pixelMotion'), scaling: settings.get('scaling'),
  buildPixelDetail: settings.get('buildPixelDetail'), songprintSweep: songprintSweepPreferences() };
let presentation = resolvePresentation(displayPrefs);
const displayControls = Object.fromEntries(['pixelGrid', 'scaling', 'buildPixelDetail'].map(key => [key, document.getElementById(`display-${key}`)]));
// HUD pixel-detail label and the every-level snapshot (src/ui/DetailSnapshots.js).
const detailLevelEl = document.getElementById('detailLevel');
const snapshotBtnEl = document.getElementById('snapshotBtn');
let snapshotBusy = false;
/** The player's own display preferences while a snapshot borrows the stage. */
let snapshotPlayerPrefs = null;
/** The COMPLETE panel's reel frames. Held here, not read from the sim: a 4K
 *  save rebuilds the song (and its sim) to draw them again. */
let completedReelFrames = [];
const reelSaver = createReelSaver();
let playbackPrefs = { shuffle: settings.get('shuffle'), continuous: settings.get('continuous') };
const playbackSequence = new PlaybackSequence();
const continuousStatusEl = document.getElementById('continuousPlaybackStatus');
const cancelContinuousBtnEl = document.getElementById('cancelContinuousPlaybackBtn');
let continuousPhase = 'idle';
const continuousPlayback = new ContinuousPlayback({ onChange: renderContinuousPlaybackState });
function renderContinuousPlaybackState(state) {
  const wasLoading = continuousPhase === 'loading';
  continuousPhase = state.phase;
  if (continuousStatusEl) {
    continuousStatusEl.textContent = state.phase === 'countdown'
      ? `Next song in ${state.remainingSeconds}…` : state.message;
    continuousStatusEl.hidden = !continuousStatusEl.textContent;
  }
  if (state.phase === 'idle' && state.message && wasLoading) {
    backToTitle({ cancelContinuous: false });
    if (state.message !== 'Next song cancelled.') showErrorBanner(state.message);
  } else if (state.phase === 'idle' && state.message && !running) {
    completePanelEl.classList.remove('hidden');
    loaderEl.classList.add('hidden');
    progressEl.classList.add('hidden');
  }
  if (cancelContinuousBtnEl) cancelContinuousBtnEl.hidden = state.phase === 'idle';
  syncReelSaveControls();
}
// The title screen's quick toggles are a second view of the same settings.
const playbackToggles = { shuffle: document.getElementById('shufflePlayback'), continuous: document.getElementById('continuousPlayback') };
for (const [key, control] of Object.entries(playbackToggles)) {
  if (!control) continue;
  control.checked = playbackPrefs[key];
  control.addEventListener('change', () => settings.set(key, control.checked));
}
function applyPlaybackPref(key, value) {
  playbackPrefs = { ...playbackPrefs, [key]: value };
  if (playbackToggles[key]) playbackToggles[key].checked = value;
  if (key === 'shuffle') playbackSequence.reset();
  if (key === 'continuous' && !value) continuousPlayback.cancel();
}
cancelContinuousBtnEl?.addEventListener('click', () => continuousPlayback.cancel('Next song cancelled.'));
/** The last save's PNGs, offered as links the player clicks: a download
 *  started seconds after the click that asked for it has no user activation,
 *  and browsers block or drop such downloads (several at once especially). */
let reelFiles = [];
let openReelIndex = -1;
let simTime = 0;
let acc = 0;
let lastNowMs = 0;
const captureClock = new CaptureClock({ liveLeadMs: VISUAL_LEAD_MS });
let running = false;
let paused = false; // suspends the AudioContext itself -- the master clock everything derives from
const renderPlayback = createRenderReadyPlayback();
let playbackPreparing = false;
let renderReadyPromise = Promise.resolve({ status: 'idle' });
let terrainRecordingHold = null;
let fpsHudVisible = resolveFpsHudVisible();
let fpsEma = null;
const presentedFps = new PresentedFpsMeter();
fpsHudEl?.classList.toggle('hidden', !fpsHudVisible);
// Renderer path: the WebGL post-effects overlay setting (?renderer=webgl).
// Default remains pure Canvas 2D so loading a song never depends on GL.
// Read again whenever startTimeline creates the renderer.
let rendererMode = resolveRendererMode();
paramBus.rendererMode = rendererMode;
// Range v2 (real-terrain scenic views) is the default; ?rangeRenderer=legacy
// opts out, and any v2 failure falls back to legacy per frame on its own.
// ?rangeView=<id> forces one catalog view for diagnostics. One presentation (and one GPU context) per page.
const rangeMode = resolveRangeMode();
// The voxel pilot is constructed with the page (settings lifecycle: reload).
const voxelRangePilot = voxelRangeRequested()
  ? new VoxelRange({ ownerDocument: document, residency: sharedResidency() }) : null;
const voxelRangeCaption = voxelRangePilot ? sceneCaptionFor(voxelRangePilot.view) : null;
let rangePresentation = rangeMode.mode === 'v2'
  ? new RangePresentation({ mode: 'v2', tour: rangeMode.tour, upgradeIntended: rangeMode.upgradeIntended, shots: rangeMode.shots, shotCandidates: rangeMode.shotCandidates, forcedViewId: rangeMode.forcedViewId, diag: rangeMode.diag, residency: sharedResidency(), budget: residencyBudgetFor().name })
  : null;

const cameraStudioPanel = new CameraStudioPanel({
  hudParent: document.getElementById('app') || document.body,
  settings: cameraStudioSettings,
  onChange: preferences => {
    if (videoExportSession.busy || bulkExportArmed || reelSaver.busy || snapshotBusy) return;
    setCameraStudioPreferences(preferences, settings);
  },
  onRecenter: () => {
    if (videoExportSession.busy || bulkExportArmed || reelSaver.busy || snapshotBusy) return;
    rangeUserCamera.reset();
    if (paused && sim && renderer) redrawPausedCameraStudio();
  },
});
let cameraStudioStatusAt = -Infinity;
let cameraStudioRedraw = null;
async function redrawPausedCameraStudio() {
  cameraStudioRedraw?.abort();
  const controller = cameraStudioRedraw = new AbortController();
  const ownedSim = sim, ownedRenderer = renderer, generation = loadGen;
  const settings = sim?.cameraStudioSettings;
  const current = () => !controller.signal.aborted && paused && running && !snapshotBusy
    && !videoExportSession.busy && !bulkExportArmed && !reelSaver.busy
    && loadGen === generation && sim === ownedSim && renderer === ownedRenderer && sim?.cameraStudioSettings === settings;
  try {
    if (!current()) return;
    ownedRenderer.draw(ownedSim, 1, { preparing: playbackPreparing });
    syncCameraStudio();
    const settled = rangePresentation && await rangePresentation.settle({ signal: controller.signal, timeoutMs: 30000 });
    if (settled && current()) {
      ownedRenderer.draw(ownedSim, 1, { preparing: playbackPreparing });
      syncCameraStudio();
    }
  } catch (error) {
    if (current() && error?.name !== 'AbortError') showErrorBanner(`Camera preview could not finish: ${error.message || error}`);
  } finally { if (cameraStudioRedraw === controller) cameraStudioRedraw = null; }
}
function syncCameraStudio() {
  const status = rangePresentation?.status();
  const camera = status?.cameraStudio;
  cameraStudioPanel.setState({ running: running && !bulkExportArmed && !playbackPreparing,
    available: !!rangePresentation && sim?.biomes?.world?.kind === 'alpine',
    busy: videoExportSession.busy || bulkExportArmed || reelSaver.busy || snapshotBusy,
    positionEnabled: camera?.positionEnabled !== false,
    effectiveDistanceMax: camera?.effectiveDistanceMax, effectiveFovMaxDeg: camera?.effectiveFovMaxDeg,
    status: camera?.reason || (cameraStudioSettings.enabled ? 'Custom camera follows song time. Pause to compose a still.' : 'Automatic camera'),
  });
}

const rangePaceSelect = document.getElementById('range-pace');
const rangePaceStatus = document.getElementById('range-pace-status');
function currentCameraTourMode() {
  return rangePresentation?.tourMode === 'tetons' ? 'tetons' : rangePresentation?.shots?.enabled ? 'shots' : 'off';
}
function cameraScheduleKey(worldId = lastTimelineData?.worldId) {
  return rangePresentation?.tourMode === 'tetons' ? `${worldId}:tetons` : worldId;
}
let rangePaceBlocked = null;
function syncRangePaceControl() {
  const status = rangePresentation?.status();
  const state = railPaceControlState({ tourMode: status?.tourMode || (status?.shotTours?.active || status?.songprintOrbit ? 'shots' : null),
    policy: status?.cameraRails?.to?.policy || status?.cameraRails?.from?.policy });
  const blocked = settingBlockedReason('rangePace');
  if (rangePaceSelect && blocked !== rangePaceBlocked) { rangePaceBlocked = blocked; settingsPanel.syncRow('rangePace'); }
  if (rangePaceStatus && rangePaceStatus.textContent !== state.text) rangePaceStatus.textContent = state.text;
}
/** Landscape pace (lifecycle next-landscape): the run's schedule takes the
 *  new pace from its high-water mark; heard landscapes keep theirs. */
function applyRailPace(pace) {
  requestedRailPace = pace;
  if (cameraRun) {
    cameraRun.reach(sim?.heardTimeMs);
    activeCameraSchedule = cameraRun.setPace(requestedRailPace, cameraScheduleKey());
    if (rangePresentation && activeCameraSchedule) {
      rangePresentation.setRailPace(requestedRailPace, cameraRun.highWaterMs);
      activeCameraSchedule = cameraRun.install(cameraScheduleKey(), rangePresentation.cameraSchedule);
    }
  }
  syncRangePaceControl();
}

const rangeTourStatus = document.getElementById('range-tour-status');
function currentTourControlState() {
  return rangeTourControlState(rangePresentation?.status(), { running, worldKind: sim?.biomes?.world?.kind, paused });
}
function rangeStateSnapshot() {
  return rangePresentation?.snapshot() || { mode: 'legacy', requestedMode: 'legacy', resolvedMode: 'legacy',
    active: false, tourMode: null, runtime: 'off', runtimeReady: false, selectedViewId: null,
    tourPreparation: { state: 'off' }, fallbackReason: 'legacy-mode' };
}
function syncRangeTourControl() {
  syncRangePaceControl();
  settingsPanel.syncRow('rangeTour');
  if (!rangeTourStatus) return;
  const status = currentTourControlState();
  if (rangeTourStatus.textContent !== status.text) rangeTourStatus.textContent = status.text;
  rangeTourStatus.dataset.state = status.state;
  rangeTourStatus.title = status.reason || '';
}
/** Camera tours (lifecycle scene): music-timed shot tours by default, off
 *  keeps every authored rail, tetons forces the Teton highway tour. A
 *  running song is rebuilt in place at its heard position; the audio,
 *  seed and pause state carry over. The store has saved the choice. */
function applyTourMode(choice) {
  rangePresentation ||= new RangePresentation({ mode: 'v2', upgradeIntended: rangeMode.upgradeIntended, residency: sharedResidency(), budget: residencyBudgetFor().name });
  if (renderer) renderer.rangePresentation = rangePresentation;
  applyTerrainTourPolicy(lastTimelineData?.terrain, choice, lastTimelineData?.worldId ? getWorld(lastTimelineData.worldId)?.kind : null);
  rangePresentation.setTourMode(choice === 'off' ? null : choice);
  cameraRun?.forgetTours();
  rebuildSceneInPlace();
  settings.markApplied(['scene']);
  syncRangeTourControl();
  syncCameraStudio();
}

/** The one in-place rebuild: the running song restarts its scene at the
 *  heard position without touching the audio. No-op on the title screen. */
function rebuildSceneInPlace(overrides = {}) {
  if (!(running && sim && audioEngine && lastTimelineData)) return false;
  const wasPaused = paused;
  delete lastTimelineData.chapterState;
  startTimeline(lastTimelineData, {
    ...lastStartExtra, ...overrides, songSeed: sim.songSeed,
    startAtMs: Math.max(0, audioEngine.nowMs), keepAudio: true,
    keepUserCamera: true, preservePause: wasPaused, chapterState: null, cameraRunIntent: 'preserve',
  });
  if (wasPaused) { paused = true; updatePauseButtonUI(); }
  return true;
}

syncRangeTourControl();
// Downloads/workers can settle while the audio is paused and no scenic
// frames are drawn. Poll only lightweight status, and announce changed text.
if (rangeTourStatus) setInterval(syncRangeTourControl, 250);

// The title screen is alive from the very first frame: a living backdrop
// (starfield + nebula) runs on its own rAF loop until a song
// starts, so the loader is never a dead gradient.
startTitleBackdrop();

const isCoarsePointer = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

// Perf tier: ?perf=lite|high overrides; otherwise a coarse-pointer/small-
// viewport device heuristic starts a phone a rung down so the first
// second of play is already smooth instead of janky-then-corrected.
// The Starting quality setting (lifecycle next-song); recomputed when it changes.
function currentPerfStartLevel() {
  return resolvePerfStartLevel(undefined, {
    isCoarsePointer,
    isSmallViewport: typeof window !== 'undefined' && Math.min(window.innerWidth || 9999, window.innerHeight || 9999) < 700,
  });
}
let perfStartLevel = currentPerfStartLevel();

/** General quality (live): the ceiling automatic quality may climb to. */
function applyGeneralQuality(quality) {
  generalQuality = quality;
  perfGovernor?.setQualityLimit(renderQualityLevel(generalQuality));
}

function syncDisplayControls() {
  // The generated controls show the store's values; a snapshot's temporary
  // level is never displayed or saved as the player's.
  for (const id of ['pixelGrid', 'buildPixelDetail', 'pixelMotion', 'scaling']) settingsPanel.syncRow(id);
  const grid = document.getElementById('pixelGridHint');
  const selectedGrid = presentation.grid;
  if (grid) { grid.hidden = running && lastTimelineData?.songVisualization === 'songprint2d'; grid.textContent = displayPrefs.buildPixelDetail
    ? 'Classic → Detailed (640 × 360) as the mountains rise' : `${selectedGrid.width} × ${selectedGrid.height} grid`; }
  syncDetailControls();
}

/** The HUD reports growing detail or the selected fixed preset. */
function syncDetailControls() {
  const songprint2D = running && lastTimelineData?.songVisualization === 'songprint2d';
  const level = displayPrefs.pixelGrid;
  const option = displayControls.pixelGrid?.querySelector(`option[value="${level}"]`);
  if (detailLevelEl) {
    detailLevelEl.parentElement?.classList.toggle('hidden', songprint2D);
    detailLevelEl.textContent = displayPrefs.buildPixelDetail ? 'Building detail' : (option?.textContent || level).split(' — ')[0];
  }
  if (snapshotBtnEl) {
    snapshotBtnEl.disabled = snapshotBusy;
    snapshotBtnEl.setAttribute('aria-busy', snapshotBusy ? 'true' : 'false');
    const single = songprint2D || /Android/i.test(navigator.userAgent);
    snapshotBtnEl.title = single ? 'Save the current frame as a PNG' : 'Save this moment as full-quality PNGs, one at each of the 5 pixel detail levels';
    snapshotBtnEl.setAttribute('aria-label', single ? 'Save the current frame as a PNG' : 'Save snapshots at every detail level');
  }
  document.getElementById('hudRight')?.classList.toggle('snapshotBusy', snapshotBusy);
}

// The Frame rate setting (smw:stageFps; ?fpsCap=30|60).
let fpsCapMs = 1000 / settings.get('fpsCap');
/** Frame rate (live). Halving the draw rate halves the work, so what the
 *  quality ladder learned at the old rate describes a different workload:
 *  forget its recovery history, or a backoff earned before the change would
 *  hold quality down for minutes after the player fixed the problem. */
function applyFpsCap(fps) {
  fpsCapMs = 1000 / fps;
  playbackCadence.reset(); titleCadence.reset(); presentedFps.reset();
  perfGovernor?.forgetRecoveryHistory();
}
function playbackFps() {
  return songRecorder?.recording ? songRecorder.settings?.fps || 60 : Math.round(1000 / fpsCapMs);
}
/** Exact backing-store size while tools/bulk-export.mjs is driving frames.
 *  Display-fit and the perf ladder both stand aside for it. */
let bulkExportSize = null;
/** The governor rung the stage backing was last sized for (fitCanvas). */
let fittedPerfLevel = 0;
let bulkPresentation = null;
let titlePresentation = null;
function effectivePresentation() {
  const requested = bulkPresentation || presentation;
  const songVisualization = bulkPresentation?.songVisualization ?? lastTimelineData?.songVisualization ?? 'off';
  if (songVisualization === 'songprint2d') {
    return { ...requested, songVisualization, pixelated: false, cinematicPixel: false, buildPixelDetail: false, scaling: 'fit' };
  }
  const experimental = directTerrainExperiment();
  const buildPixelDetail = !!requested.buildPixelDetail && !bulkExportSize && !voxelRangePilot && !experimental;
  // Cinematic, the only look, presents through the hybrid composite.
  return { ...requested, buildPixelDetail, rangePipeline: 'hybrid',
    songVisualization,
    ...(buildPixelDetail && requested.scaling === 'integer' ? { scaling: 'fit' } : {}),
    ...(experimental ? { directTerrain: true } : {}),
    ...(!bulkExportSize && typeof document !== 'undefined' && isFullscreen() ? { scaling: 'cover' } : {}) };
}
/** Every song plays in Landscape, which owns the page's one Range v2
 *  presentation (and its GPU context). Created on demand when Range v2 is
 *  the resolved mode; the painted fallback needs none. */
function ensureLandscapePresentation() {
  const mode = resolveRangeMode();
  if (mode.mode === 'v2' && !rangePresentation) {
    rangePresentation = new RangePresentation({ mode: 'v2', tour: mode.tour, upgradeIntended: mode.upgradeIntended, shots: mode.shots, shotCandidates: mode.shotCandidates, forcedViewId: mode.forcedViewId, diag: mode.diag,
      residency: sharedResidency(), budget: residencyBudgetFor().name });
  }
  if (renderer) renderer.rangePresentation = rangePresentation;
  settingsPanel.setOptions('sceneCatalog');
  syncRangeTourControl();
  syncDisplayControls();
}

function fitPixelLayout() {
  const p = effectivePresentation();
  const integer = p.pixelated && p.scaling === 'integer' && !p.buildPixelDetail && !bulkExportSize;
  canvas.classList.toggle('integerPixels', integer);
  canvas.parentElement.classList.toggle('pixelDisplay', p.pixelated);
  if (integer) {
    const box = canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const fit = fitPixelRect(p.grid.width, p.grid.height, box.width * dpr, box.height * dpr, 'integer', { x: box.left * dpr, y: box.top * dpr });
    canvas.style.setProperty('--pixel-grid-width', `${p.grid.width}px`);
    canvas.style.setProperty('--pixel-grid-height', `${p.grid.height}px`);
    canvas.style.setProperty('--pixel-width', `${fit.width / dpr}px`);
    canvas.style.setProperty('--pixel-height', `${fit.height / dpr}px`);
    canvas.style.setProperty('--pixel-scale', String(fit.scale / dpr));
    canvas.style.setProperty('--pixel-left', `${box.left + fit.x / dpr}px`);
    canvas.style.setProperty('--pixel-top', `${box.top + fit.y / dpr}px`);
  }
}

/** `?bulkExport=1&exportW=&exportH=` arms export on the next song start.
 *  An odd or unusable size reads as not armed (evenExportSize -> null);
 *  startTimeline then refuses loudly rather than rendering a wrong size. */
/** An export that can't be armed has to say so where both a person and
 *  tools/bulk-export.mjs will see it. A throw alone doesn't: startTimeline
 *  runs inside the world picker's variant fallback, which catches it as a
 *  variant failure, and its retry is a no-op because confirmWorld already
 *  consumed the pending start. So record it on the page (the tool polls
 *  __SMW_EXPORT_ERROR), show the banner, and hand back the error to throw. */
function failBulkExport(message) {
  if (typeof window !== 'undefined') window.__SMW_EXPORT_ERROR = message;
  showErrorBanner(message);
  return new Error(message);
}

function readBulkExportFromUrl() {
  // URL-only settings (an automation contract); sizes arrive unvalidated.
  if (!settings.get('bulkExport')) return null;
  return { w: settings.get('exportW'), h: settings.get('exportH') };
}

/** Terrain uses its native grid; hybrid sky uses the displayed output density. */
function fitCanvas() {
  const active = effectivePresentation();
  renderer?.setPresentation(active);
  // The title is a legacy illustration; keep optional scene optics out of its
  // hidden buffer when the full landscape starts streaming terrain.
  titlePresentation?.setPresentation({ ...(active.songVisualization === 'songprint2d' ? presentation : active), cinematicPixel: false });
  fitPixelLayout();
  if (perfGovernor) perfGovernor.economy = active.quality === 'economy';
  const worldKind = sim?.biomes?.world?.kind
    || getWorld(lastTimelineData?.worldId || lastWorldId || DEFAULT_WORLD_ID)?.kind;
  const songprint2D = active.songVisualization === 'songprint2d';
  const hybrid = songprint2D || (worldKind === 'alpine' && !!rangePresentation?.enabled);
  const box = canvas.getBoundingClientRect();
  // The quality rung this output was sized for: heavier rungs draw the
  // smooth layers at fewer pixels (the ladder's resolution scale).
  fittedPerfLevel = perfGovernor?.level ?? 0;
  const outputOptions = { grid: active.grid, hybrid, progressiveDetail: active.buildPixelDetail, cssWidth: box.width, cssHeight: box.height,
    fullscreen: typeof document !== 'undefined' && isFullscreen(),
    dpr: window.devicePixelRatio || 1, exportSize: bulkExportSize,
    scale: perfGovernor?.resolutionScale(active.grid.height, { adaptive: true }) ?? 1 };
  const size = stageOutputSize(outputOptions);
  resizeStageCanvas(canvas, size.w, size.h);
  if (perfGovernor) {
    perfGovernor.targetCanvasWidth = active.grid.width;
    perfGovernor.canvasWidth = active.grid.width;
  }
  // Canvas resets clear context state, including nearest-neighbor sampling.
  const ctx2d = canvas.getContext('2d');
  if (ctx2d) ctx2d.imageSmoothingEnabled = false;
  canvas.classList.toggle('retro', !hybrid);
  landscapeHintEl?.classList.toggle(
    'is-visible',
    !songprint2D && !bulkExportSize && shouldSuggestLandscape(canvas.clientWidth, canvas.clientHeight),
  );
}

function fitCanvasAndRedraw() {
  fitCanvas();
  if (paused && sim && renderer && !bulkExportArmed) {
    try { renderer.draw(sim, 1, { preparing: playbackPreparing }); }
    catch (err) { console.warn('[display resize]', err); }
  }
}

function randomizeSeed() {
  const s = (Math.random() * 0x100000000) >>> 0;
  return s;
}

/** Persist a menu or keyboard preference, re-present, and redraw a paused frame. */
function applyDisplayPref(key, value) {
  // A snapshot owns the presentation until it restores the player's own
  // (its finally re-syncs the menu); a change now would save its
  // temporary level and then be undone.
  if (snapshotBusy) return;
  // The settings store has already validated and saved the change.
  displayPrefs = { ...displayPrefs, [key]: value, ...(key === 'pixelGrid' ? { buildPixelDetail: false } : {}) };
  presentation = resolvePresentation(displayPrefs);
  syncDisplayControls();
  perfGovernor?.forgetRecoveryHistory();
  fitCanvas();
  if (paused && sim && renderer && !bulkExportArmed) {
    try {
      const frame = renderer.draw(sim, 1, { preparing: playbackPreparing });
      if (frame?.presented) songRecorder?.captureFrame(renderer.getCaptureSource());
    } catch (err) { console.warn('[display presentation]', err); }
  }
}

// Effective display preferences on boot. Each control is generated and
// bound by SettingsPanel; applySettingChange applies changes.
{
  syncDisplayControls();
  fitCanvas();
  // The backing store is now sized against the element's own CSS box, so a
  // rotation or window resize changes the right answer -- nothing re-ran
  // fitCanvas on either before, since the size used to depend only on the
  // preset. Coalesced onto a frame so a drag-resize doesn't reallocate every
  // buffer sized to the backing store (motion-blur ring, bloom, heat) dozens
  // of times per second.
  if (typeof window !== 'undefined') {
    let resizeRaf = null;
    const onResize = () => {
      if (resizeRaf !== null) return;
      resizeRaf = requestAnimationFrame(() => { resizeRaf = null; fitCanvasAndRedraw(); });
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
  }
}

// --- Settings -> running app ---
// The store (src/config/appSettings.js) has validated and saved a change by
// the time a listener runs; this carries it to the app at the lifecycle the
// registry declares. Live settings apply here; renderer settings mark the
// landscape renderer for recreation (now on the title screen, on "Apply
// now" or at the next song while playing); reload settings wait for one.
let landscapeRendererDirty = false;
function applyCameraStudioPreferences() {
  cameraStudioSettings = normalizeCameraStudioSettings(cameraStudioPreferences(settings));
  cameraStudioPanel.setSettings(cameraStudioSettings);
  if (sim) sim.cameraStudioSettings = cameraStudioSettings;
  syncCameraStudio();
  if (paused && sim && renderer) redrawPausedCameraStudio();
}

const SETTING_APPLIERS = {
  ...Object.fromEntries(CAMERA_STUDIO_SETTING_IDS.map(id => [id, applyCameraStudioPreferences])),
  mp4Resolution: () => syncVideoOutputSettings(),
  mp4Fps: () => syncVideoOutputSettings(),
  songprintEffect: () => applyDisplayPref('songprintSweep', songprintSweepPreferences()),
  songprintSweepPeriod: () => applyDisplayPref('songprintSweep', songprintSweepPreferences()),
  songprintAudioResponse: () => applyDisplayPref('songprintSweep', songprintSweepPreferences()),
  songprintEntities: () => applyDisplayPref('songprintSweep', songprintSweepPreferences()),
  pixelGrid: value => applyDisplayPref('pixelGrid', value),
  pixelMotion: value => applyDisplayPref('pixelMotion', value),
  buildPixelDetail: value => { if (displayPrefs.buildPixelDetail !== value) applyDisplayPref('buildPixelDetail', value); },
  scaling: value => applyDisplayPref('scaling', value),
  maxQuality: value => applyGeneralQuality(value),
  fpsCap: value => applyFpsCap(value),
  rangePace: value => applyRailPace(value),
  rangeTour: value => applyTourMode(value),
  shuffle: value => applyPlaybackPref('shuffle', value),
  continuous: value => applyPlaybackPref('continuous', value),
  lyrics: value => { lyricsDisabled = !value; },
  btLatency: (value, origin) => {
    btLatencyTrimMs = value;
    applyBtLatencyToAudioEngine();
    updateBtLatencyBtnUI();
    if (origin === 'user') adoptManualTrim();
  },
  fps: value => { fpsHudVisible = value; fpsHudEl?.classList.toggle('hidden', !value); },
  dev: value => { DEV_MODE = value; },
  perf: () => { perfStartLevel = currentPerfStartLevel(); },
  directTerrain: () => { perfGovernor?.forgetRecoveryHistory(); fitCanvasAndRedraw(); },
};

function applySettingChange({ changes }) {
  for (const { id, value, lifecycle, origin } of changes) {
    try {
      if (SETTING_APPLIERS[id]) SETTING_APPLIERS[id](value, origin);
      else if (lifecycle === 'renderer') {
        landscapeRendererDirty = true;
        // Nothing is drawing: recreate now, so the title screen and the
        // next song both see the change without a pending notice.
        if (!running) { recreateLandscapePresentation(); settings.markApplied(['renderer']); }
      }
    } catch (err) { console.warn(`[settings] could not apply ${id}`, err); }
  }
}

/** Replace the landscape presentation (and with it the GPU scene) so
 *  constructor-time settings take effect. The painted fallback draws until
 *  the new scene is ready; an in-place rebuild keeps the audio. */
function recreateLandscapePresentation() {
  const old = rangePresentation;
  rangePresentation = null;
  try { old?.dispose(); } catch (err) { console.warn('[settings] presentation dispose failed', err); }
  landscapeRendererDirty = false;
  ensureLandscapePresentation();
}

/** "Apply now" for renderer settings during playback. */
function applyPendingSettings() {
  if (landscapeRendererDirty || [...settings.pending.values()].some(p => p.lifecycle === 'renderer')) {
    // The camera already heard stays heard: capture the old presentation's
    // tour continuation before it is disposed.
    let heardTours;
    if (running && sim) {
      if (cameraRun?.data === lastTimelineData) cameraRun.reach(sim.heardTimeMs);
      heardTours = rangePresentation?.cameraContinuation?.(cameraRun?.highWaterMs ?? 0) || null;
    }
    recreateLandscapePresentation();
    rebuildSceneInPlace(heardTours === undefined ? {} : { heardTours });
    settings.markApplied(['renderer', 'scene']);
  }
}

/** A value set from an in-app control (BT chip, calibrator): through the
 *  store, so it is validated, saved and shown in the panel. */
function setSettingValue(id, value) {
  settings.set(id, value, { origin: 'app' });
  return settings.get(id);
}

/** Why a control cannot change right now, or null. */
function settingBlockedReason(id) {
  try {
    if ((id === 'pixelGrid' || id === 'buildPixelDetail' || id === 'pixelMotion' || id === 'scaling') && snapshotBusy) return 'Unavailable while snapshots are being saved.';
    if (id === 'rangePace' && (bulkExportArmed || reelSaver.busy)) return 'Unavailable while frames are being exported or saved.';
    if (videoExportSession.busy || bulkExportArmed || reelSaver.busy || snapshotBusy) return 'Unavailable while video or snapshots are being saved.';
    return null;
  } catch { return null; } // Called during boot, before that state exists.
}

/** Live engine facts for the settings diagnostics: what was requested and
 *  what is actually running, from existing instrumentation only. */
function settingsRuntimeFacts() {
  const snap = rangeStateSnapshot();
  const scene = rangePresentation?.scene;
  const active = effectivePresentation();
  const edge = scene?.edge;
  const compiled = scene?.compiledTerrain;
  return {
    Playback: running ? (paused ? 'paused' : 'playing') : 'title screen',
    'Landscape renderer': `${snap.requestedMode} requested, ${snap.resolvedMode} running`,
    'Fallback reason': snap.fallbackReason || null,
    'Renderer runtime': snap.runtime,
    'Active view': snap.viewId || snap.selectedViewId || null,
    'Camera tour': snap.tourMode || currentCameraTourMode(),
    'Canvas renderer': renderer?.backend || rendererMode,
    'Quality level': perfGovernor ? `${perfGovernor.level} of ${PERF_MAX_LEVEL} (ceiling ${renderQualityLevel(generalQuality)}, start ${perfStartLevel})` : `starts at ${perfStartLevel}`,
    'Pixel grid': `${active.grid.width}×${active.grid.height}${active.buildPixelDetail ? ', building detail' : ''}${active.directTerrain ? ', terrain-only pipeline' : ''}`,
    'Frame rate cap': `${playbackFps()} fps`,
    'Terrain antialiasing': edge ? `${edge.samples}× (GPU supports ${edge.capability}×; ${edge.reason})` : null,
    // Requested vs drawn, from the scene's own snapshot.
    ...sceneDrawnFacts(snap.scene),
    'Compiled terrain': compiled && compiled.request?.mode !== 'original' ? JSON.stringify(compiled.views) : null,
    'Voxel pilot': renderer?.voxelRange ? JSON.stringify(renderer.voxelRange.status) : null,
    'Memory budget': residencyBudgetFor().name,
  };
}

function sceneDrawnFacts(scene) {
  if (!scene) return {};
  const drawn = (block, pick = v => v) => block ? `${block.requested} requested; drawn ${Object.entries(block.drawn || {})
    .map(([view, v]) => `${view}: ${pick(v)}`).join(', ') || 'no view yet'}` : null;
  return {
    'Canopy summary': drawn(scene.canopySummary),
    'Material features': drawn(scene.materialFeatures, v => v.selected),
    'Deformation gradient': drawn(scene.deformationGradient, v => v.terrain),
  };
}

/** Dedicated controls are useful only once their live camera can be seen. */
function customControlUnavailableReason(target) {
  if (target !== 'cameraStudio') return null;
  try {
    if (!running || playbackPreparing) return 'Load a landscape song before opening Camera Studio.';
    if (!rangePresentation || sim?.biomes?.world?.kind !== 'alpine') return 'Camera Studio needs a 3D landscape song.';
    if (!settings.get('cameraStudioEnabled')) return 'Enable Camera Studio to open its live controls.';
    return settingBlockedReason('cameraStudioEnabled');
  } catch { return 'Load a landscape song before opening Camera Studio.'; }
}

function settingsPanelHooks() {
  return {
    blocked: id => settingBlockedReason(id),
    runtime: () => { try { return settingsRuntimeFacts(); } catch (err) { return { Error: String(err?.message || err) }; } },
    optionSources: {
      sceneCatalog: () => {
        try {
          return (rangePresentation?.catalog?.views || []).map(v => ({
            value: v.id, label: `${v.title}${v.place ? ` — ${v.place}` : ''}${v.status && v.status !== 'approved' ? ` (${v.status})` : ''}`,
          }));
        } catch { return []; }
      },
    },
    availability: {
      // HEAD of the pilot's pack manifest; nothing is downloaded.
      compiledTerrainPacks: async () => {
        const url = new URL(`./assets/range/v2/${compiledManifestPath(COMPILED_PILOT.viewId, 'columns')}`, import.meta.url);
        const res = await fetch(url, { method: 'HEAD' }).catch(() => null);
        return res?.ok ? { supported: true }
          : { supported: false, reason: `No compiled packs in ${COMPILED_ASSET_DIR} on this site; run npm run build:compiled-terrain. The original renderer draws.` };
      },
    },
    actions: {
      controlUnavailable: target => customControlUnavailableReason(target),
      openControl: target => {
        if (customControlUnavailableReason(target)) return;
        if (target === 'cameraStudio') {
          cameraStudioPanel.collapsed = false;
          cameraStudioPanel.setSettings(cameraStudioSettings);
          if (displayDialog?.open) displayDialog.close();
          cameraStudioPanel.element.scrollIntoView?.({ block: 'nearest' });
        } else if (target === 'mp4Export') openVideoExport();
      },
      applyPending: () => applyPendingSettings(),
      reload: () => location.reload(),
      copy: async text => { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } },
    },
  };
}

settings.addGuard(id => settingBlockedReason(id));
settings.setContext({ playing: () => running && !!sim });
settings.subscribe(applySettingChange);

// Keyboard detail control: one level coarser or finer, through the same path as
// the Display menu (persisted, re-presented, a paused frame redrawn).
function stepPixelDetail(delta) {
  wakeHud();
  if (snapshotBusy) return;
  const next = stepDetail(displayPrefs.pixelGrid, delta);
  // Through the store, like the menu: saved, and the menu shows it.
  if (next !== settings.get('pixelGrid')) settings.set('pixelGrid', next, { origin: 'app' });
  else if (displayPrefs.buildPixelDetail) settings.set('buildPixelDetail', false, { origin: 'app' });
}

// Hold the current moment and save lossless PNGs. Desktop Landscape captures
// each detail level at 1920×1080. Songprint 2D and Android save one live-sized
// frame.
const isAndroidSnapshot = /Android/i.test(navigator.userAgent);
if (isAndroidSnapshot && snapshotBtnEl) {
  snapshotBtnEl.title = 'Save the current frame as a PNG';
  snapshotBtnEl.setAttribute('aria-label', 'Save the current frame as a PNG');
}
const nextAnimationFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

function saveSnapshotFile(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Give the browser time to start the download before the URL goes.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function saveDetailSnapshots() {
  if (snapshotBusy || !running || !sim || !renderer) return;
  if (playbackPreparing || bulkExportArmed || songRecorder?.recording) {
    showErrorBanner('Snapshots are unavailable while the song is preparing, exporting or recording.');
    return;
  }
  const wasPaused = paused;
  if (!wasPaused) togglePause(); // the moment holds still while captures are drawn
  // Busy from here: the Display menu, Pause, Record and Sync wait (Stop
  // cancels), so all captured files are this one moment.
  snapshotBusy = true;
  syncCameraStudio();
  syncDetailControls();
  const savedPrefs = displayPrefs, savedPresentation = presentation;
  snapshotPlayerPrefs = savedPrefs;
  const stamp = new Date();
  const songprint2D = lastTimelineData?.songVisualization === 'songprint2d';
  const plan = songprint2D ? { levels: ['songprint2d'], size: null }
    : snapshotCapturePlan(navigator.userAgent, savedPrefs.pixelGrid);
  const stopped = () => !running || !sim || !renderer;
  let cancelled = false;
  try {
    await captureDetailSnapshots({
      levels: plan.levels,
      render: async (level) => {
        if (stopped()) { cancelled = true; throw new Error('the song was stopped'); }
        if (!songprint2D) {
          // Fit scaling gives every grid the full frame, including Classic+
          // and Medium+.
          displayPrefs = { ...savedPrefs, pixelGrid: level, scaling: 'fit', buildPixelDetail: false };
          presentation = resolvePresentation(displayPrefs);
          bulkExportSize = plan.size;
          fitCanvas();
        }
        if (plan.size) {
          if (canvas.width !== plan.size.w || canvas.height !== plan.size.h) {
            throw new Error(`there is no room for a ${plan.size.w}×${plan.size.h} frame right now`);
          }
        }
        // A level whose targets are still being sized can miss a frame;
        // wait a few animation frames for a completed one.
        for (let attempt = 0; attempt < 30; attempt++) {
          if (stopped()) { cancelled = true; throw new Error('the song was stopped'); }
          const frame = renderer.draw(sim, 1, { preparing: false });
          if (frame?.presented) return canvas;
          await nextAnimationFrame();
        }
        throw new Error(`the ${level} frame did not finish drawing`);
      },
      save: async (level, output) => {
        saveSnapshotFile(await canvasToPng(output), snapshotFileName(stamp, level));
        // Browsers drop rapid back-to-back downloads; space them out.
        if (plan.levels.length > 1) await new Promise((resolve) => setTimeout(resolve, 300));
      },
    });
  } catch (err) {
    if (!cancelled) {
      console.error('[snapshot]', err);
      showErrorBanner(`Could not save ${plan.levels.length === 1 ? 'the snapshot' : 'the snapshots'}: ${err?.message || err}`);
    }
  } finally {
    bulkExportSize = null;
    displayPrefs = savedPrefs;
    presentation = savedPresentation;
    snapshotPlayerPrefs = null;
    snapshotBusy = false;
    syncCameraStudio();
    syncDisplayControls();
    fitCanvas();
    if (!stopped()) {
      try { renderer.draw(sim, 1, { preparing: playbackPreparing }); } catch (err) { console.warn('[snapshot] redraw', err); }
      if (!wasPaused && paused) togglePause();
    }
    wakeHud();
  }
}
snapshotBtnEl?.addEventListener('click', () => { wakeHud(); saveDetailSnapshots(); });
// While a snapshot holds the moment, every other HUD button but Stop waits.
document.getElementById('hudRight')?.addEventListener('click', (e) => {
  if (!snapshotBusy) return;
  const button = e.target?.closest?.('button');
  if (button && button.id !== 'stopBtn') { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);


let bootAudioInFlight = null;

/**
 * Starts the audio engine, at most once, and makes every caller wait for
 * the SAME attempt.
 *
 * ORDER MATTERS, and it is the opposite of the obvious one. `bootAudioOnce`
 * assigns `audioEngine` before it awaits `resume()`, so `audioEngine` is
 * truthy for the whole of that window -- which means checking it first
 * returns early against a context that has not resumed, or one the first
 * call is about to null out because resume failed. Checking it first is
 * exactly the bug the in-flight promise exists to close, so the in-flight
 * check has to come first or it is unreachable while it matters.
 *
 * A truthy `audioEngine` with nothing in flight is the only state that
 * means "already booted", and only then is returning immediately correct.
 *
 * `unlockAudio()` fires this from a gesture and discards the promise, so
 * the window is reachable rather than theoretical: a small loopback
 * download can finish well before a slow `resume()` does.
 */
async function bootAudio() {
  if (bootAudioInFlight) return bootAudioInFlight;
  if (audioEngine) return;
  bootAudioInFlight = bootAudioOnce().finally(() => { bootAudioInFlight = null; });
  return bootAudioInFlight;
}

async function bootAudioOnce() {
  audioEngine = new AudioEngine();
  applyBtLatencyToAudioEngine(); // carry over any negative trim set before this song started
  const running = await audioEngine.resume();
  if (!running) {
    // A blocked resume can remain pending until its deadline. Report it
    // and release this failed context so a later gesture can start fresh
    // instead of waking an abandoned startup in the browser.
    try { audioEngine.ctx.close().catch(() => {}); } catch { /* release best-effort */ }
    audioEngine = null;
    throw new Error('Audio is blocked by the browser. Try clicking the page first, then retry.');
  }
  loadShow = new LoadingShow({
    canvasEl: auditionCanvasEl, textEl: auditionTextEl, barFillEl: auditionBarFillEl,
    audioEngine,
  });
}

// --- Fullscreen ---
function isFullscreen() {
  return !!(document.fullscreenElement || document.webkitFullscreenElement);
}
async function enterFullscreen() {
  const root = document.documentElement;
  try {
    if (root.requestFullscreen) {
      // navigationUI: 'hide' asks the browser to skip its own "press Esc to
      // exit" banner. It's a hint, not a guarantee -- browsers are free to
      // show it anyway (deliberately: a page can't be allowed to trap
      // someone in fullscreen with no visible way out), but where it's
      // honored this is the only lever a page has.
      await root.requestFullscreen({ navigationUI: 'hide' });
    } else if (root.webkitRequestFullscreen) {
      await root.webkitRequestFullscreen();
    }
  } catch (err) {
    console.warn('[fullscreen]', err);
  }
  updateFullscreenBtn();
}
async function toggleFullscreen() {
  if (!isFullscreen()) { await enterFullscreen(); return; }
  try {
    if (document.exitFullscreen) await document.exitFullscreen();
    else if (document.webkitExitFullscreen) await document.webkitExitFullscreen();
  } catch (err) {
    console.warn('[fullscreen]', err);
  }
  updateFullscreenBtn();
}
function updateFullscreenBtn() {
  if (!fullscreenBtnEl) return;
  fullscreenBtnEl.title = isFullscreen() ? 'Exit fullscreen' : 'Fullscreen';
  fullscreenBtnEl.setAttribute('aria-pressed', isFullscreen() ? 'true' : 'false');
}
if (fullscreenBtnEl) fullscreenBtnEl.addEventListener('click', () => toggleFullscreen());
if (pauseBtnEl) pauseBtnEl.addEventListener('click', () => togglePause());
if (stopBtnEl) stopBtnEl.addEventListener('click', () => backToTitle());

// --- Car mode: display timeout and fullscreen survival (KeepAwake.js) ---
// On a head-unit projection (Auto Pro X -> car receiver) the display blanks
// after about a minute of no touch input, and the tap that revives it also
// drops the show out of fullscreen. Three parts, none of which fake input --
// a synthesized tap is untrusted and never reaches the OS idle timer:
//   * hold a screen wake lock while a song runs, re-armed on a 30s heartbeat;
//   * if the display blanks anyway, spend the reviving tap on restoring the
//     show instead of letting it reach a button (the HUD's "tap to unlock"
//     beat, one level up);
//   * re-enter fullscreen when the system -- not the player -- dropped it.
const keepAwake = new KeepAwake({ onWarn: (msg, err) => console.warn('[keepawake]', msg, err) });
let lastInputMs = null;
let fullscreenDropped = false;
// Evidence that there was a blanked display to wake: the render loop stopped
// being called, or the page was hidden outright. Without it, a long wait with
// nobody touching the screen -- a 40-second analysis, a song watched straight
// through -- would look exactly like a display timeout, and the next real tap
// would be eaten. Cleared by the tap it is spent on.
let displaySlept = false;
// Touch still synthesizes a click after pointerdown in some browsers even
// when the pointerdown was default-prevented; an absorbed tap has to swallow
// that echo too, or it lands on a button anyway.
let absorbClickUntilMs = 0;
const CLICK_ECHO_MS = 700;

/** Called from the render loop with each frame delta (playing frames only --
 *  a pause leaves the loop running but resets the delta, see togglePause). */
function noteFrameGap(rafDeltaMs) {
  if (isDisplaySleepGap(rafDeltaMs)) displaySlept = true;
}
// Screen-off usually hides the page outright, which is the cleaner signal
// where it happens; the frame-gap check above covers the projection cases
// where it does not.
document.addEventListener('visibilitychange', () => {
  playbackCadence.reset(); titleCadence.reset(); presentedFps.reset();
  lastRafMs = null;
  if (document.visibilityState === 'hidden') { displaySlept = true; return; }
  // Coming back, the first frames are a cold cache and a giant rAF gap, not
  // a scene the machine cannot draw. The ladder must not read them as
  // evidence -- re-arm the same grace a new song gets.
  perfGovernor?.beginWarmup(performance.now());
});

function syncKeepAwake() {
  if (running || isFullscreen()) keepAwake.enable();
  else keepAwake.disable();
}

function onFullscreenChange() {
  updateFullscreenBtn();
  fitCanvasAndRedraw();
  if (isFullscreen()) fullscreenDropped = false;
  else if (isSystemFullscreenDrop(lastInputMs, performance.now())) fullscreenDropped = true;
  syncKeepAwake();
}
document.addEventListener('fullscreenchange', onFullscreenChange);
document.addEventListener('webkitfullscreenchange', onFullscreenChange);

// Capture phase, before every other handler: this is the only place that can
// decide a tap belongs to the screen rather than to the page.
document.addEventListener('pointerdown', (e) => {
  const nowMs = performance.now();
  const absorb = shouldAbsorbTap(lastInputMs, nowMs, displaySlept);
  lastInputMs = nowMs;
  displaySlept = false;
  keepAwake.noteInput();
  if (!absorb) return;
  e.preventDefault();
  e.stopPropagation();
  absorbClickUntilMs = nowMs + CLICK_ECHO_MS;
  if (fullscreenDropped && !isFullscreen()) {
    fullscreenDropped = false;
    // A real user gesture is in hand right now -- the only moment a page is
    // allowed to ask for fullscreen back.
    enterFullscreen();
  }
  if (running) wakeHud();
}, true);

document.addEventListener('click', (e) => {
  if (performance.now() >= absorbClickUntilMs) return;
  absorbClickUntilMs = 0;
  e.preventDefault();
  e.stopPropagation();
}, true);

window.addEventListener('keydown', () => { lastInputMs = performance.now(); displaySlept = false; }, true);

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Tears down whatever is currently playing (if anything) so a new song can
 *  start cleanly: cancels the in-flight frame() loop (otherwise a second
 *  `requestAnimationFrame(frame)` from the new `startTimeline` would run
 *  ALONGSIDE the still-scheduled old one, double-stepping the simulation),
 *  stops any raw audio buffer mid-flight, silences any still-ringing SF2
 *  voices, and resets the UI panels a fresh song should start without. Safe
 *  to call before the very first song too (everything it touches already
 *  tolerates being idle). */
function stopTimeline({ preservePause = false, keepAudio = false } = {}) {
  renderPlayback.cancel();
  playbackPreparing = false;
  if (!keepAudio) terrainRecordingHold = null;
  running = false;
  syncCameraStudio();
  syncKeepAwake();
  recalibration.stop();
  // conductor is a single instance shared across every song (see its
  // construction above); Simulation and its subsystems subscribe to it at
  // construction and never unsubscribe on their own. Without this, a replay
  // leaves the old sim's listeners registered forever -- each stacking on
  // top of the next, still firing into torn-down state on every future
  // dispatch for the rest of the session.
  if (sim) { sim.dispose(); sim = null; }
  // A stop/restart must never leave the AudioContext suspended -- its
  // currentTime is the master clock every song's timing derives from
  // (see AudioEngine.js header), and a still-suspended context would
  // freeze the NEXT song before it even starts.
  if (paused && !preservePause) {
    paused = false;
    audioEngine?.ctx?.resume();
    updatePauseButtonUI();
  }
  if (rafHandle !== null) {
    cancelAnimationFrame(rafHandle);
    rafHandle = null;
  }
  // A recording running when the song is torn down (Stop, or a new drop)
  // is saved rather than dropped: whatever was captured is work the player
  // asked for, and silently discarding it is the worse surprise.
  // An in-place rebuild (the whole-song analysis arriving) keeps the music
  // and any recording running straight through it.
  if (!keepAudio && (songRecorder?.recording || pendingCaptureOptions)) finishRecording();
  if (!keepAudio) audioEngine?.pause();
  // Forget the previous song's decoded buffer -- otherwise it stays
  // attached and the mountain seekbar could start playing it on top of the
  // new one. Every load re-attaches its own buffer via playBuffer() afterward.
  if (!keepAudio) audioEngine?.clearBuffer();
  // The log-on-powers-of-two cadence is meant to keep a PERSISTENT failure
  // legible without flooding the console. Carried across songs, it does the
  // opposite: a brand new regression in song 2 inherits song 1's count and
  // can stay silent until occurrence 1024. Each song gets a clean slate.
  drawErrors.reset();
  // Tear down optional WebGL overlay so a mid-song drop doesn't stack layers.
  if (renderer && typeof renderer.dispose === 'function') {
    try { renderer.dispose(); } catch { /* ignore */ }
  }
  renderer = null;
  completePanelEl.classList.add('hidden');
  completeNewSeedRowEl?.classList.add('hidden');
  debugOverlayEl.classList.add('hidden');
  auditionPanelEl?.classList.add('hidden');
}

function updatePauseButtonUI() {
  if (!pauseBtnEl) return;
  pauseBtnEl.innerHTML = paused ? '&#9654;' : '&#9208;'; // play triangle vs. pause bars
  pauseBtnEl.title = paused ? 'Resume' : 'Pause';
  pauseBtnEl.setAttribute('aria-pressed', paused ? 'true' : 'false');
}

/** Suspends/resumes the AudioContext itself -- since every clock in the
 *  sim (jump timing, note dispatch, ChoreoClock) reads straight off
 *  ctx.currentTime, freezing the context freezes the whole performance
 *  in place with nothing extra to track, and resuming picks up exactly
 *  where it left off. */
function togglePause() {
  if (videoExportSession.busy) return;
  if (!running || !sim || !audioEngine) return;
  if (renderPlayback.status === 'failed') return;
  paused = !paused;
  playbackCadence.reset(); presentedFps.reset();
  if (playbackPreparing) {
    if (paused) audioEngine.ctx.suspend();
    updatePauseButtonUI(); return;
  }
  if (paused) { songRecorder?.pause(); audioEngine.ctx.suspend(); }
  else {
    songRecorder?.resume(); resumeRecordingAfterTerrain(); audioEngine.ctx.resume(); lastRafMs = null;
    // Paused time is not clean evidence: without this, the clean run from
    // before the pause spans it and the first sample recovers a rung.
    perfGovernor?.beginWarmup(performance.now());
  }
  updatePauseButtonUI();
}

/** Back to the title/drop screen so a different song can be chosen. */
function backToTitle({ cancelContinuous = true } = {}) {
  videoExportSession.cancel();
  if (cancelContinuous) continuousPlayback.cancel();
  // Any in-flight analysis belongs to the discarded song. Its progress or
  // failure must not redraw this title screen later.
  audioSelections.cancel();
  loadAudioFiles._abortController?.abort();
  loadShow?.stop();
  auditionPanelEl?.classList.add('hidden');
  lyricsRowEl?.classList.add('hidden');
  cancelUrlLoad();
  loadGen++;
  cameraRun = null; activeCameraSchedule = null;
  stopTimeline();
  completePanelEl.classList.add('hidden');
  hudEl.classList.add('hidden');
  pendingWorldStart = null;
  progressEl.classList.add('hidden');
  loaderEl.classList.remove('hidden');
  startTitleBackdrop();
  dropzoneEl.focus({ preventScroll: true });
}

function offerWorldsThenStart(data, extra = {}) {
  if (extra.recordingSettings) {
    exportSetup.setDuration(data.durationMs);
    const bytes = estimateExportBytes(extra.recordingSettings, data.durationMs + 3000);
    if (!exportSetup.candidate || bytes > recordingBudgetBytes(extra.recordingSettings)) {
      backToTitle();
      showErrorBanner(!exportSetup.candidate ? 'This browser cannot record video.'
        : 'This song exceeds the 512 MB recording budget at these settings. Choose a lower resolution, FPS, or encoding quality.');
      return;
    }
    const settings = extra.recordingSettings;
    exportSetup.toggle.checked = false;
    exportSetup.render();
    extra = { ...extra, captureMode: true, beforePlayback: () => {
      const started = startRecording(settings);
      fullSongRecording = started;
      return started;
    } };
  }
  // Analysis is done and the loader is down. Nothing else covers the terrain
  // race below or confirmWorld's lyrics wait, so show the state startTimeline
  // keeps while it waits for the landscape (it then reveals playback or keeps
  // this up). Exports, and continuous playback's complete panel, need none.
  const coverStart = () => {
    if (extra.automaticTicket || extra.exportMode || readBulkExportFromUrl()) return;
    showProgress('Preparing landscape…'); loaderEl.classList.remove('hidden');
    hudEl.classList.add('hidden'); rangeNavigationEl?.classList.add('hidden');
  };
  try {
    clearCustomWorld();
    // A song's look comes from its whole-song identity (WholeSongIdentity.js).
    // A song still on its opening plays a provisional look built from the
    // opening, which is never stored anywhere; it is handed off when the
    // whole song is in (adoptWholeSongIdentity).
    const provisional = !!data.opening;
    const identity = provisional ? provisionalIdentity(data) : buildSongIdentity(data);
    const profile = identity.songProfile;
    const landscapePrint = data.songprintLandscapeEnabled !== false && identity.songprint?.skyline ? identity.songprint : null;
    const features = profile.watch;
    const seed = identity.seed;
    if (provisional) data.provisionalSeed = seed;
    else {
      data.songIdentity = identity;
      if (extra.localTrack) noteLibrarySongWorld(extra.localTrack, profile, seed, landscapePrint);
      // Terrain prepared for the provisional look is not the song's: a start
      // on the identity that misses the terrain race uses the stand-in.
      if (data.terrainProvisional) { delete data.terrain; delete data.terrainProvisional; }
    }
    pendingWorldStart = { data, extra, features, seed, profile, provisional };
    // The song's real mountain range (RangeLibrary): matched and loaded in
    // the background. Kept on the song's data so it survives the rebuilds a
    // song goes through (seek, replay, export).
    const pendingForRange = pendingWorldStart;
    const exporting = !!(extra.exportMode || readBulkExportFromUrl());
    const signature = dualSummitsSelection({ durationMs: data.durationMs, sourceSha256: data.sourceSha256 });
    // A cold play can open on the matched catalog while its inland stage
    // builds. An export waits for that stage before drawing frame zero.
    const rangeWaitMs = exporting ? Infinity : undefined;
    // Only the latest preparation may land: a provisional look's terrain
    // that resolves after the whole-song identity's must not replace it.
    const terrainToken = data.terrainToken = {};
    // Spend the existing lyric start wait before committing measured summit
    // placements. Cached admissions also resolve through this promise.
    const buildTerrain = () => prepareSongTerrain(profile, seed, undefined, {
      songRangeWaitMs: rangeWaitMs, signature, songprint: landscapePrint,
      lyricSections: landscapePrint?.timeline && !lyricsDisabled ? terrainLyricSections(data) : null,
    });
    let terrainReady;
    if (data.songVisualization === 'songprint2d') terrainReady = Promise.resolve(null);
    else if (landscapePrint?.timeline && !lyricsDisabled && extra.lyricsReady && !extra.lyricsReady.settled) {
      pendingForRange.waitedForTerrainLyrics = true;
      const lyricWait = exporting ? extra.lyricsReady : Promise.race([
        extra.lyricsReady, new Promise(resolve => setTimeout(resolve, LYRICS_START_WAIT_MS)),
      ]);
      terrainReady = lyricWait.then(() => data.terrainToken === terrainToken ? buildTerrain() : null);
    } else terrainReady = buildTerrain();
    pendingForRange.terrainReady = terrainReady.then((terrain) => {
      withSignatureSource(terrain, data);
      if (data.terrainToken === terrainToken) {
        data.terrain = terrain;
        if (provisional) data.terrainProvisional = true;
        else delete data.terrainProvisional;
      }
      return terrain;
    });
    lastFitDiagnostic = recordFitDiagnostic(features, profile);
    // Every song starts straight in Landscape. Its home ranges have to be
    // there first -- briefly, then the bundled Tetons stand in -- and an
    // export waits for every biome, so its frames never depend on load timing.
    const mine = pendingWorldStart, worldId = extra.continuationWorldId || DEFAULT_WORLD_ID;
    const ready = mine.terrainReady.then((t) => (exporting && t?.whenAll ? t.whenAll.then(() => t) : t));
    if (landscapePrint && !exporting) trackReturningRange(data, terrainToken, mine.terrainReady);
    const terrainBudget = BIOME_WAIT_MS + (mine.waitedForTerrainLyrics ? LYRICS_START_WAIT_MS : 0);
    const terrainWait = exporting ? ready : Promise.race([ready, new Promise((r) => setTimeout(r, terrainBudget))]);
    // A provisional look is held back briefly for the whole song: preparing
    // a scene is the heaviest work a start does, and building the opening's
    // only to replace it costs a second preparation mid-song. When the whole
    // song lands inside the hold, the start goes over to its identity
    // (adoptWholeSongIdentity); past it, the opening starts as before.
    const wait = provisional
      ? Promise.all([terrainWait, new Promise((r) => setTimeout(r, IDENTITY_START_HOLD_MS))])
      : terrainWait;
    coverStart();
    wait.then(() => {
      if (pendingWorldStart !== mine) return;
      if (extra.automaticTicket && !continuousPlayback.isCurrent(extra.automaticTicket)) return;
      playSelectedWorld(worldId);
    });
  } catch (err) {
    // A tailored world is a convenience; analysis failing must still start a song.
    console.error('[world start]', err);
    // The seed still comes from the identity when there is one, so this
    // start draws what the cache and the library remember.
    pendingWorldStart = { data, extra, provisional: !!data.opening,
      seed: data.opening ? undefined : data.songIdentity?.seed };
    lastFitDiagnostic = null;
    coverStart();
    confirmWorld(data.worldId || lastWorldId || DEFAULT_WORLD_ID);
  }
}

function trackReturningRange(data, token, ready) {
  data.returningRangePending = true;
  data.returningRangeReady = ready.then(terrain => terrain?.whenComposed ?? terrain).then(terrain => {
    if (data.terrainToken !== token) return null;
    data.returningRangePending = false;
    data.completeRange = terrain?.songRange ? terrain : null;
    return terrain;
  });
}

function noteLibrarySongWorld(localTrack, profile, seed, songprint) {
  const world = createSongWorldRecord(profile, seed, songprint);
  if (world) musicLibrary.noteSongWorld(localTrack, world).catch(error => console.warn('[library] could not remember song world', error));
}

function withSignatureSource(terrain, data) {
  if (terrain?.signaturePerformance) terrain.signaturePerformance = {
    ...terrain.signaturePerformance, sourceSha256: data.sourceSha256 || null,
  };
  return terrain;
}

function playSelectedWorld(baseWorldId) {
  baseWorldId = resolveWorldId(baseWorldId);
  const baseWorld = listWorlds().find((world) => world.id === baseWorldId);
  if (!baseWorld) return;
  ensureLandscapePresentation();

  try {
    const pending = pendingWorldStart;
    if (!pending?.features && !pending?.profile) throw new Error('Missing song profile for world variant');
    const { world } = buildWorldVariant(baseWorldId, pending.features, {
      ...pending.data,
      profile: pending.profile,
    });
    const current = getCustomWorld();
    if (current?.instanceId !== world.instanceId) setCustomWorld(world);
    lastBaseWorldId = baseWorldId;
    confirmWorld(world.id);
  } catch (err) {
    // A tailored palette or terrain is additive. If it cannot be made, the
    // player still gets the world they selected instead of a dead-end picker.
    console.warn('[world variant] failed; starting stock world:', err);
    clearCustomWorld();
    lastBaseWorldId = null;
    confirmWorld(baseWorldId);
  }
}

function recordFitDiagnostic(features, profile) {
  if (!features) return null;
  const ranked = scoreWorlds(features, undefined, { profile });
  const confidence = Number.isFinite(profile?.confidence?.overall)
    ? profile.confidence.overall
    : null;
  return {
    ranked,
    confidence,
    lines: formatFitDiagnostic(ranked, { confidence }),
  };
}

/** Step the armed export clock to `timeMs` and draw that instant.
 *  stepExportClock takes whole fixed steps, so the frame is drawn -- and
 *  reported -- at the instant actually simulated, up to one step short of
 *  the one asked for; the remainder carries into the next frame.
 *  `beforeDraw` (evidence fixtures only) runs after the clock has stepped
 *  and before the one draw, so a fixture configures the frame it captures
 *  instead of painting a second time over the natural one. */
function renderExportFrame(timeMs, { beforeDraw = null } = {}) {
  if (!bulkExportArmed || !sim || !renderer) throw new Error('Bulk export is not armed.');
  const target = Number(timeMs);
  if (!Number.isFinite(target)) throw new Error('Export frame time is not a number.');
  if (audioEngine?.master) audioEngine.master.gain.value = 0;
  if (audioEngine?.ctx?.state === 'running') audioEngine.ctx.suspend();
  try {
    const advanced = stepExportClock({
      simTime,
      targetMs: target,
      stepMs: STEP_MS,
      step: (dt, at) => sim.step(dt, at),
    });
    simTime = advanced.simTime;
    if (typeof beforeDraw === 'function') beforeDraw();
    const drawsBefore = renderer.drawCount ?? 0;
    const result = renderer.draw(sim, 0);
    if (!result?.presented || !renderer.getCaptureSource()) throw new Error(`Export presentation failed: ${result?.reason || 'no completed frame'}.`);
    return {
      width: canvas.width, height: canvas.height, timeMs: simTime,
      draws: (renderer.drawCount ?? 0) - drawsBefore,
      presented: true, generation: result.generation, frameId: result.frameId,
    };
  } catch (err) {
    abortBulkExport();
    throw failBulkExport(`Export presentation failed: ${err?.message || err}`);
  }
}

function abortBulkExport() {
  bulkExportArmed = false;
  bulkExportSize = null;
  bulkPresentation = null;
  abortRecording('Export presentation failed; the recording was discarded.');
  stopTimeline({ preservePause: true });
  rangePresentation?.dispose();
}

/** Rebuild the current song at an exact frame size and arm the export clock.
 *  The seed and the decoded buffer carry over, so each resolution is the
 *  same performance. */
function beginBulkExport({ width, height, presentation: override, qualityLevel = null, cameraSchedule = undefined, cameraTourMode = undefined, cameraStudio = cameraStudioSettings } = {}) {
  continuousPlayback.cancel();
  const size = evenExportSize({ w: width, h: height });
  if (!size) throw new Error(`Export size must be even and at least 2×2 (got ${width}×${height}).`);
  if (!lastTimelineData) throw new Error('Load a song before exporting.');
  // An export is the whole song: never render one from its opening alone.
  if (identityProvisional(lastTimelineData)) throw new Error('Still analysing the whole song. Try the export again in a few seconds.');
  if (lastTimelineData.terrain && !lastTimelineData.terrain.allLoaded) throw new Error('Still loading the song\'s biomes. Try the export again in a few seconds.');
  // A saved run can include a catalog approach, a crossing, or only the
  // inland range. Pair its camera with the terrain it actually played.
  const schedule = cameraSchedule === undefined ? cameraRun?.scheduleFor(cameraScheduleKey()) || null : cameraSchedule;
  const fullRange = lastTimelineData.completeRange;
  if (!schedule && lastTimelineData.returningRangePending) throw Error('The song’s measured range is still loading.');
  const useFull = fullRange && (!schedule || schedule.occurrences?.some(o => o.viewId === fullRange.songRange.viewId));
  const exportTerrain = useFull ? fullRange : lastTimelineData.catalogApproach ?? lastTimelineData.terrain;
  const extra = {
    playBuffer: lastAudioBuffer || undefined,
    exportMode: true,
    // Export frames disable listener input. Keep its shared zoom intact so
    // completion, cancellation and failed preparation can resume that framing.
    keepUserCamera: true,
    cameraSchedule: schedule,
    exportTerrain,
    cameraTourMode: cameraTourMode ?? currentCameraTourMode(),
    cameraStudioSettings: normalizeCameraStudioSettings(cameraStudio),
    exportSize: size,
    exportPresentation: override ? { ...resolvePresentation(override), songprintSweep: override.songprintSweep ?? displayPrefs.songprintSweep,
      songVisualization: override.songVisualization ?? lastTimelineData.songVisualization ?? 'off' } : { ...effectivePresentation() },
    exportQualityLevel: Number.isInteger(qualityLevel) && qualityLevel >= 0 ? qualityLevel : perfGovernor?.level ?? perfStartLevel,
    startAtMs: 0,
    fitDiagnostic: lastFitDiagnostic,
  };
  if (lastSongSeed != null) extra.songSeed = lastSongSeed;
  startTimeline(lastTimelineData, extra);
  if (!bulkExportArmed || !sim || canvas.width !== size.w || canvas.height !== size.h) {
    throw new Error(`Export armed at ${canvas.width}×${canvas.height}, wanted ${size.w}×${size.h}.`);
  }
  return {
    durationMs: conductor?.durationMs || 0,
    width: canvas.width,
    height: canvas.height,
    seed: sim.songSeed,
    worldId: sim.worldId,
    cameraSchedule: activeCameraSchedule,
  };
}

// How long starting a world waits for a lyrics lookup still in flight. The
// 'Preparing landscape…' loader covers it (offerWorldsThenStart); a slow
// network must not hold the song longer.
const LYRICS_START_WAIT_MS = 2000;
// How long a long song's start waits for its whole-song identity before
// starting on its opening's provisional look (offerWorldsThenStart). The
// whole pass takes about 3.8 s for five minutes on a fast desktop.
const IDENTITY_START_HOLD_MS = 5000;

function confirmWorld(id) {
  const pending = pendingWorldStart;
  pendingWorldStart = null;
  if (!pending) return;
  const lyricsReady = pending.extra?.lyricsReady;
  if (!pending.waitedForTerrainLyrics && lyricsReady && !lyricsReady.settled) {
    const gen = loadGen;
    Promise.race([lyricsReady, new Promise((r) => setTimeout(r, LYRICS_START_WAIT_MS))]).then(() => {
      // A newer song chosen while waiting wins.
      if (gen !== loadGen) return;
      startConfirmedWorld(pending, id);
    });
    return;
  }
  startConfirmedWorld(pending, id);
}

function startConfirmedWorld(pending, id) {
  if (pending.extra?.automaticTicket && !continuousPlayback.isCurrent(pending.extra.automaticTicket)) return;
  // The whole song landed while this provisional start waited on lyrics:
  // start over on its identity rather than build the provisional look only
  // to replace it a moment later.
  if (pending.provisional && pending.data.songIdentity && !pending.data.opening) {
    offerWorldsThenStart(pending.data, withoutRecording(pending.extra));
    return;
  }
  id = resolveWorldId(id);
  lastWorldId = id;
  pending.data.worldId = id;
  // Timeline readiness owns audio startup, including a suspended context.
  const extra = { ...(pending.extra || {}) };
  if (pending.seed != null && extra.songSeed === undefined) extra.songSeed = pending.seed;
  try {
    startTimeline(pending.data, extra);
  } catch (error) {
    // confirmWorld already consumed this pending owner. Release an automatic
    // handoff here; retrying that empty pending slot cannot settle its wait.
    if (!extra.onAutomaticStart) throw error;
    extra.onAutomaticStart({ status: 'failed', error });
    return;
  }
  if (extra.onAutomaticStart) {
    completePanelEl.classList.remove('hidden');
    const owner = sim;
    Promise.resolve(renderReadyPromise).then(result => {
      const ready = result?.status === 'ready' && running && sim === owner;
      if (ready && continuousPlayback.isCurrent(extra.automaticTicket)) completePanelEl.classList.add('hidden');
      extra.onAutomaticStart(ready ? { status: 'ready' } : { status: 'failed' });
    });
  }
  if (running) canvas.focus({ preventScroll: true });
  if (extra.playBuffer) {
    lastAudioBuffer = extra.playBuffer;
  }
}

/** Name the real ranges behind The Range (RangeCaption.js): one caption per
 *  biome the song travels through, or one for the song's single range. */
function applyRangeCaptions(timelineData, exportMode) {
  const terrain = sim.biomes?.songTerrain ?? timelineData.terrain ?? null;
  const kind = getWorld(sim.worldId)?.kind;
  const lengthOf = (p) => (p?.spacingM > 0 && p.angles?.length > 1 ? p.spacingM * (p.angles.length - 1) : 0);
  const captionFor = (range, ridges, profiles, biome) => {
    const farM = lengthOf(profiles?.L2) || NaN;
    // Miles sampled covers every real ridge on screen; the speed is the back
    // ridge's, the one the travel is measured on.
    const sampledM = ['L2', 'L3', 'L4'].reduce((sum, k) => sum + lengthOf(profiles?.[k]), 0) || NaN;
    return rangeCaptionFor(range, kind, {
      lengthKm: sampledM / 1000,
      speedMps: groundSpeedMps({
        curves: sim.biomes?.energyCurves,
        durationMs: conductor?.durationMs,
        lengthM: farM,
        stripWidth: TERRAIN_STRIP_WIDTH,
        response: sim.biomes?.world?.response,
        viewWidth: sim.biomes?.w || STAGE_W,
      }),
    }, ridges, biome);
  };
  sim.rangeCaption = null;
  sim.rangeCaptions = null;
  // Every song opens on its title card (TitleCard.js, OpeningTimeline.js);
  // the first place caption follows it.
  sim.titleCard = titleCardFor({
    title: timelineData.sourceTrack?.title || timelineData.lyricIdentity?.title || timelineData.title,
    artist: timelineData.sourceTrack?.artist || timelineData.lyricIdentity?.artist,
    fileName: timelineData.sourceFileName || lastSongName,
  });
  const shown = [];
  const sections = sim.biomes?.sections || [];
  if (kind === 'alpine' && terrain?.byBiome && sim.biomes?.world?.realBiomes && sections.length) {
    // One caption per biome, the first time the song arrives in it --
    // timed to land as the travel into it finishes.
    const captions = [];
    const seen = new Set();
    sections.forEach((sec, i) => {
      const name = sec.profile;
      if (!name || seen.has(name)) return;
      seen.add(name);
      const own = terrain.byBiome.get(name);
      const entry = own || terrain.byBiome.get(terrain.home);
      if (!entry) return;
      const info = realBiomeByName(name);
      // The horizon's and the massif's skylines are the song's, not a
      // biome's: named once, first.
      const ridges = i === 0
        ? { ...entry.ranges, horizon: terrain.horizon?.range, massif: terrain.massif?.range }
        : entry.ranges;
      // Range v2 draws this biome from a curated view: name that place.
      const scene = rangePresentation?.captionViewFor?.(name);
      const caption = scene
        ? sceneCaptionFor(scene, i === 0 && !rangePresentation?.tourMode ? { horizon: terrain.horizon?.range, massif: terrain.massif?.range } : {},
          info ? { title: info.title, ecoregion: scene.place } : null)
        : captionFor(entry.ranges.far, ridges, entry.profiles, info && own ? {
          title: info.title,
          ecoregion: ecoregionOfRange(entry.ranges.far?.id),
        } : null);
      if (!caption) return;
      const atMs = i === 0 ? TITLE_CARD_END_MS : Math.max(TITLE_CARD_END_MS, sec.startMs + travelMs(sec) - CAPTION_DELAY_MS);
      captions.push({ atMs, caption });
      if (!scene) shown.push(entry.ranges.near, entry.ranges.mid, entry.ranges.far);
    });
    sim.rangeCaptions = captions.length ? captions : null;
  } else {
    const profiles = sim.biomes?.terrainProfiles || {};
    const caption = captionFor(terrain?.range || null, terrain?.ranges || {}, profiles, null);
    sim.rangeCaptions = caption ? [{ atMs: TITLE_CARD_END_MS, caption }] : null;
    if (caption) shown.push(terrain?.ranges?.near, terrain?.ranges?.mid, terrain?.range);
  }
  if (!exportMode && !identityProvisional(timelineData) && (!renderer?.voxelRange || renderer.voxelRange.state === 'unavailable')) {
    for (const r of shown) if (r?.id) noteRangeShown(r.id);
  }
  syncCaptionDetails();
}
function syncCaptionDetails() {
  if (lastTimelineData?.songVisualization === 'songprint2d') {
    setCaptionDetails(rangeCaptionDetailsEl, null);
    return;
  }
  const caption = renderer?.diagnostics.voxelRange ? voxelRangeCaption
    : sim?.biomes?.world?.kind === 'alpine' ? captionAt(sim.rangeCaptions || sim.rangeCaption, sim.timeMs)?.caption : null;
  setCaptionDetails(rangeCaptionDetailsEl, caption || null);
}

function startTimeline(timelineData, extra = {}) {
  // Snapshot progress before teardown; exports never advance the live owner.
  if (!extra.exportMode && !bulkExportArmed && cameraRun?.data === lastTimelineData) cameraRun.reach(sim?.heardTimeMs);
  // The heard tours, before a tour-mode change or setSong replaces them.
  // A renderer restart replaces the presentation first and hands over the
  // heard tours it captured from the old one (applyPendingSettings).
  const heardTours = extra.heardTours !== undefined ? extra.heardTours
    : rangePresentation?.cameraContinuation?.(cameraRun?.highWaterMs ?? 0) || null;
  const {
    songSeed: seedOverride = undefined, playBuffer,
    startAtMs = 0, startAtWallMs = 0, preservePause = false, captureMode: captureModeFlag = false,
    exportMode: exportModeFlag = false, exportSize = null, keepAudio = false, keepPerfLevel = false,
  } = extra;
  timelineData.songVisualization ??= settings.get('songVisualization');
  const songprint2D = (extra.exportPresentation?.songVisualization ?? timelineData.songVisualization) === 'songprint2d';
  const previousPresentation = rangePresentation;
  lastStartExtra = { ...extra, automaticTicket: undefined, continuationWorldId: undefined, onAutomaticStart: undefined,
    cameraSchedule: undefined, cameraTourMode: undefined, cameraStudioSettings: undefined, cameraRunIntent: undefined, exportMode: false, exportSize: null, exportTerrain: undefined, exportPresentation: undefined, exportQualityLevel: undefined, beforePlayback: undefined, chapterState: null, keepAudio: false, keepPerfLevel: false, startAtMs: 0, startAtWallMs: 0, keepUserCamera: false, heardTours: undefined };
  // The world decides the presentation, before anything below reads it.
  timelineData.worldId = resolveWorldId(timelineData.worldId || lastWorldId || DEFAULT_WORLD_ID);
  // A new song picks up renderer-lifecycle settings changed since the
  // presentation was created; next-song settings were read at load.
  if (!keepAudio && !exportModeFlag && landscapeRendererDirty) recreateLandscapePresentation();
  if (!keepAudio && !exportModeFlag) settings.markApplied(['next-song'], {
    songprintLandscape: timelineData.songprintLandscapeEnabled ? 'on' : 'off',
    songprintAtmosphere: timelineData.songprintAtmosphere === true,
    songVisualization: timelineData.songVisualization,
  });
  if (songprint2D) {
    rangePresentation?.dispose();
    rangePresentation = null;
  } else ensureLandscapePresentation();
  // Temporary render policy never writes the listener's URL or storage.
  if (extra.cameraTourMode !== undefined && rangePresentation && currentCameraTourMode() !== extra.cameraTourMode) {
    rangePresentation.setTourMode(extra.cameraTourMode === 'off' ? null : extra.cameraTourMode);
  }
  const fromUrl = exportModeFlag ? null : readBulkExportFromUrl();
  const exportMode = !!(exportModeFlag || fromUrl);
  const selectedTerrain = extra.exportTerrain ?? timelineData.terrain;
  // Export may apply its own biome/tour policy. The terrain packages and
  // maps are shared, while the run's policy fields stay on its copy.
  const songTerrain = exportMode && selectedTerrain ? { ...selectedTerrain } : selectedTerrain;
  const joinedHistory = timelineData.rangeApproachHistory;
  const heardApproach = joinedHistory && selectedTerrain === timelineData.completeRange &&
    (!exportMode || extra.cameraSchedule?.occurrences?.some(o => o.viewId === joinedHistory.catalogViewId));
  const chapterState = extra.chapterState || (timelineData.chapterState?.seed === (seedOverride ?? null) ? timelineData.chapterState : null);
  const waitForLandscape = !exportMode && rangePresentation?.enabled
    && getWorld(timelineData.worldId || lastWorldId || DEFAULT_WORLD_ID)?.kind === 'alpine';
  // Freeze a retained recording before world construction. It resumes at
  // the same heard position only after the replacement scene can draw.
  if (waitForLandscape) {
    if (keepAudio) holdRecordingForTerrain();
    audioEngine.pause();
  }
  const exportQualityLevel = extra.exportQualityLevel ?? perfGovernor?.level ?? perfStartLevel;
  if (exportMode) {
    bulkPresentation = extra.exportPresentation || { ...presentation };
    const requested = exportSize || fromUrl || bulkExportSize;
    const size = evenExportSize(requested);
    if (!size) {
      throw failBulkExport(`Bulk export needs an even frame size of at least 2×2 (got ${requested?.w}×${requested?.h}).`);
    }
    if (typeof window !== 'undefined') window.__SMW_EXPORT_ERROR = null;
    bulkExportSize = size;
    bulkExportArmed = true;
  } else {
    bulkExportSize = null;
    bulkExportArmed = false;
    bulkPresentation = null;
  }
  // Bulk export is a full capture on a stepped clock: the same zero lead and
  // frame-0 prime as captureMode, so it rides that path (and CaptureClock's
  // zero-latency choreography) rather than keeping a parallel special case.
  const captureMode = captureModeFlag || exportMode;
  // An export rebuild must not resume the context on the way through
  // stopTimeline: that resume is asynchronous and would land after the
  // suspend below, leaving the song playing under a stepped clock.
  const retainedPerfLevel = keepPerfLevel && running && timelineData === lastTimelineData
    && previousPresentation === rangePresentation ? perfGovernor?.level : undefined;
  retainPerformanceScene();
  stopTimeline({ preservePause: preservePause || exportMode, keepAudio });
  lastTimelineData = timelineData;
  fitCanvas();
  // Guard a degenerate declared duration (<=0): without it, FractureEngine's
  // idle -> about-to-freeze transition never fires and the song never
  // completes -- the engine would just run forever.
  timelineData.durationMs = resolveDurationMs(timelineData.timeline, timelineData.durationMs);
  timelineData.ridgeResponse ??= getWorld(timelineData.worldId || lastWorldId || DEFAULT_WORLD_ID)?.response;
  ensureRidgeMusicSession(timelineData);
  // Keep lastAudioBuffer across replays (same song, new/same seed). Loaders
  // that switch song type clear it themselves — wiping it here made
  // "New seed" / "Replay seed" start a silent level after any audio drop.
  // An uploaded file's final analysis stops at an envelope-frame boundary.
  // Time the 2D sweep and its seek bar to the actual decoded sample count.
  const mediaMs = songprint2D && playBuffer ? playBuffer.length / playBuffer.sampleRate * 1000 : 0;
  conductor.load(mediaMs > 0 ? { ...timelineData, durationMs: mediaMs } : timelineData);
  // Starting part-way in (a recognised song already playing in the room):
  // move the dispatch cursors with the clock, or the first frame fires every
  // note between zero and here at once -- the whole first half of the song
  // arriving in one step.
  if (startAtMs > 0) conductor.seekTo(startAtMs);
  // Carry the last affordable level through a same-song rebuild. Fresh
  // measurements and warmup let Auto recover if the replacement view is cheaper.
  perfGovernor = new PerfGovernor({
    startLevel: exportMode ? exportQualityLevel : retainedPerfLevel ?? perfStartLevel,
    minLevel: exportMode ? 0 : renderQualityLevel(generalQuality),
    economy: effectivePresentation().quality === 'economy',
  });
  // An offline frame's period is its draw time, which the ladder would read
  // as pressure and shed the picture the file exists to keep.
  if (exportMode) perfGovernor.freezeQuality(effectivePresentation().quality === 'economy' ? PERF_MAX_LEVEL : exportQualityLevel);
  if (fixturePerfLevel !== null) perfGovernor.setFixtureLevel(fixturePerfLevel);
  lastRenderedWorkMs = null;
  lastRenderedSyncWaitMs = null;
  fitCanvas(); // sync the new governor's canvasWidth/scale to the live buffer
  // World construction (parallax strips, landmarks) is CPU-heavy; surface a
  // progress line so a multi-second bake never looks like a dead freeze.
  showProgress('Building world…');
  // Seed: explicit replay override, otherwise the song-derived default.
  const pinned = seedOverride !== undefined ? seedOverride : null;
  try {
    applyTerrainTourPolicy(songTerrain, currentCameraTourMode(), getWorld(timelineData.worldId)?.kind);
    sim = new Simulation(conductor, paramBus, {
      bpm: timelineData.bpm || 120,
      rangeListening,
      rangeNarrative: timelineData.rangeNarrative || null,
      energyCurves: timelineData.energyCurves || null,
      ridgeMusicSession: timelineData.ridgeMusicSession,
      // An opening-only analysis must not schedule the finale off the
      // opening's last note (SongFinale.analyzeSongFinale).
      analyzedThroughMs: timelineData.opening ? timelineData.opening.analyzedMs : null,
      // Logical stage always 1280×720 — canvas buffer may be 4K.
      canvasWidth: STAGE_W,
      canvasHeight: STAGE_H,
      // ChoreoClock: live output-latency getter so beat-anchored envelopes
      // peak when the EAR gets the beat (Bluetooth can lag 200ms+), except
      // while exporting, where audio and video share the source clock.
      outputLatencyMs: () => choreographyOutputLatencyMs(),
      // ChoreoClock leg 3: how far ahead frame() steps the world so a frame
      // depicts the moment it reaches the screen, not the moment it was
      // built. Handed in so scoring can subtract it back out.
      visualLeadMs: captureMode ? 0 : VISUAL_LEAD_MS,
      lyricSections: timelineData.lyricSections || null,
      syncedLyrics: timelineData.syncedLyrics || null,
      lyricSession: timelineData.lyricSession || null,
      // SSM structure read (StructureAnalyzer), or the sample's authored
      // sections. Null on free-time, where BiomeManager keeps its own
      // band-energy novelty schedule.
      structure: timelineData.structure || null,
      // The raw-audio Krumhansl timeline is the authoritative live key read;
      // passing it through keeps VibeDirector/KeyDirector aligned with the
      // analysis fingerprint used to build the world's palette.
      tonalityTimeline: timelineData.tonalityTimeline || null,
      // The one piece of state that outlives the song: what previous
      // sessions learned about how this player hears a beat.
      groove,
      songSeed: pinned,
      // The demo song's own authored cue sheet (ConductorTrack.js); always
      // null for any uploaded/dropped file.
      conductorCues: timelineData.conductor || null,
      worldId: timelineData.worldId || lastWorldId || DEFAULT_WORLD_ID,
      // The song's matched real range, if it loaded; Simulation falls back to
      // the bundled Tetons, and uses real terrain only in alpine-kind worlds.
      terrainProfiles: songTerrain?.profiles || null,
      songTerrain: songTerrain || null,
      prewarmScenery: !songprint2D,
      // Live seeks keep the moments the full print became available. Exports
      // have the full print from frame zero, including on their first draw.
      songprintAdmittedMs: exportMode && !heardApproach ? 0 : timelineData.songprintAdmittedMs ?? 0,
      songprintAtmosphere: timelineData.songprintAtmosphere === true,
      songprintWeatherPrint: timelineData.songIdentity?.songprint ?? null,
      songprintWeatherAdmittedMs: exportMode ? 0 : timelineData.songprintWeatherAdmittedMs ?? 0,
      residency: sharedResidency(),
      chapterState: heardApproach ? { ...chapterState, landscapeHistory: joinedHistory } : chapterState,
    });
  } catch (err) {
    console.error('[world build failed]', err);
    progressEl.classList.add('hidden');
    loaderEl.classList.remove('hidden');
    showErrorBanner('Could not build the world: ' + (err?.message || err));
    return;
  }
  if (exportMode) cameraRun?.retainTours(heardTours);
  else cameraRun = openCameraRun(cameraRun, { data: timelineData, seed: sim.songSeed,
    intent: extra.cameraRunIntent || 'fresh', requestedMultiplier: requestedRailPace, tours: heardTours });
  activeCameraSchedule = null;
  sim.audioOverview = timelineData.audioOverview || null;
  // Each highlight frame records the run and look that drew it, so the
  // COMPLETE panel can draw it again at 4K (ReelExport.js). An export's own
  // reel is never shown.
  if (!exportMode && sim.highlightReel) {
    const runSeed = sim.songSeed, runWorldId = timelineData.worldId, scheduleKey = cameraScheduleKey(runWorldId);
    const cameraTourMode = currentCameraTourMode();
    // How this scene was built, which a from-0 redraw cannot reproduce: a
    // start part-way in (seek, in-room start, the mid-song rebuild on the
    // whole analysis, a world or tour switch), a continued chapter plan /
    // camera tours / landscape history, and the analysis it was built on
    // (the song object is upgraded in place when the whole analysis lands).
    const sceneStartMs = Math.max(0, startAtMs || 0);
    const continued = !!extra.chapterState;
    // A scene drawn on the provisional look counts as the opening's: its
    // seed and ranges are not the song's.
    const analysis = identityProvisional(timelineData) ? 'opening' : 'full';
    sim.highlightReel.describeMoment = () => ({
      songSeed: runSeed, worldId: runWorldId,
      displayPrefs: { ...(snapshotPlayerPrefs || displayPrefs), songVisualization: timelineData.songVisualization },
      qualityLevel: renderQualityLevel(generalQuality),
      sceneStartMs, continued, analysis, cameraTourMode, cameraSchedule: cameraRun?.scheduleFor(scheduleKey) || null,
      cameraStudioSettings: normalizeCameraStudioSettings(sim.cameraStudioSettings),
    });
  }
  // The listener's zoom (scroll wheel, pinch) is live-only: exports and
  // captures draw the authored camera. A new song starts unzoomed; a seek
  // or a mid-song rebuild keeps the zoom where it is.
  sim.userCameraEnabled = !captureMode && !songprint2D;
  sim.cameraStudioSettings = normalizeCameraStudioSettings(extra.cameraStudioSettings ?? cameraStudioSettings);
  // Seeks (to 0 too) and the mid-song full-analysis rebuild say so with
  // keepUserCamera; a new song or a replay starts unzoomed.
  if (!extra.keepUserCamera) rangeUserCamera.reset();
  sim.analysisOpening = timelineData.opening || null;
  // Provisional ranges and views stay out of the player's range history.
  sim.identityProvisional = identityProvisional(timelineData);
  sceneEpoch++;
  sceneGeneration = loadGen;
  sceneStartMs = Math.max(0, startAtMs || 0);
  sceneStartedAtMs = performance.now();
  // This snapshot belongs to the song, beyond Simulation teardown/rebuild.
  if (!exportMode && !timelineData.opening) timelineData.rangeNarrative = sim.rangeNarrative;
  if (!exportMode && sim.biomes.chapterPlan) timelineData.chapterState = {
    seed: sim.songSeed, previous: sim.biomes.chapterPlan, committedThroughMs: timelineData.durationMs,
  };
  lastSongSeed = sim.songSeed;
  sim.perf = perfGovernor;
  // A song start is the expensive moment (strip bakes, cold paths); don't let
  // that hitch vote on the shed level -- see PerfGovernor.WARMUP_MS.
  perfGovernor.beginWarmup(performance.now());
  sim.setVisualStyle(visualStyle);
  // Prime one sim step so BiomeManager/update dials (haze, calm, etc.) are
  // initialized before the first paint — a zero-dt first rAF used to draw
  // with undefined multipliers and throw on rgba(...,NaN).
  try {
    if (!(startAtMs > 0)) {
      if (captureMode || waitForLandscape) { sim.step(0, 0); simTime = 0; }
      else { sim.step(STEP_MS, STEP_MS); simTime = STEP_MS; }
    }
  } catch (err) {
    console.warn('[sim prime]', err);
  }
  // Exposed for DebugOverlay only -- resolved song identity has no other
  // consumer in the sim itself (SectionFusion already folded the lyric
  // structure into BiomeManager.sections by this point).
  sim.lyricIdentity = timelineData.lyricIdentity || null;
  sim.fitDiagnostic = extra.fitDiagnostic || lastFitDiagnostic || null;
  // Live listening runs its arc against a nominal length, because the song
  // has not finished happening. Flagged so the transport draws the total as
  // the estimate it is rather than as a measurement.
  sim.estimatedDuration = !!timelineData.estimatedDuration;
  // Canvas is always the scene compositor; 'webgl' adds a non-destructive
  // overlay. Created here per song, after the world is known.
  const voxelRange = waitForLandscape ? voxelRangePilot : null;
  voxelRange?.setSong(loadGen, sim, extra.chapterState?.committedThroughMs ?? startAtMs);
  rendererMode = resolveRendererMode();
  paramBus.rendererMode = rendererMode;
  renderer = createPresentingRenderer({ canvas, mode: songprint2D ? 'canvas' : rendererMode, presentation: effectivePresentation(),
    residency: sharedResidency(), voxelRange });
  if (rangePresentation) {
    rangePresentation.setSong({ terrain: songTerrain || null, mgr: sim.biomes, generation: loadGen, exportMode,
      cameraContinuation: extra.chapterState?.cameraTours || (exportMode ? null : cameraRun?.tourContinuation()) || null,
      ...cameraSongOptions(cameraRun, cameraScheduleKey(timelineData.worldId), exportMode ? 'export' : extra.cameraRunIntent,
        exportMode ? extra.cameraSchedule ?? null : undefined),
      requestedMultiplier: requestedRailPace });
    activeCameraSchedule = rangePresentation.cameraSchedule;
    if (!exportMode && activeCameraSchedule) cameraRun.install(cameraScheduleKey(timelineData.worldId), activeCameraSchedule);
    const arrivingRange = timelineData.terrain?.whenComposed ?? timelineData.returningRangeReady;
    if (!exportMode && arrivingRange && !timelineData.terrain?.songRange) {
      rangePresentation.offerReturningRange(arrivingRange, (terrain, schedule, admittedMs, history) => {
        timelineData.rangeApproachHistory = history;
        timelineData.catalogApproach = timelineData.terrain;
        timelineData.songprintAdmittedMs = admittedMs;
        timelineData.terrain = terrain;
        activeCameraSchedule = cameraRun.install(cameraScheduleKey(timelineData.worldId), schedule);
        applyRangeCaptions(timelineData, false);
      });
    }
    renderer.rangePresentation = rangePresentation;
  }
  // An exported frame is the picture, not the player: no seekbar strip.
  if (exportMode) renderer.hudInFrame = false;
  // enabled stays false (opt-in via V); provider/key/model/endpoint persist
  // across songs since they're a machine-level setting, not a per-song one.
  visionLoop = new VisionLoop(canvas, paramBus, sim, { enabled: false, perfGovernor, ...readVisionConfig() });
  debugOverlay = new DebugOverlay(debugOverlayEl, sim, paramBus, visionLoop, perfGovernor, drawErrors);
  debugOverlay.presentationDiagnostics = () => renderer?.diagnostics;
  debugOverlay.onVisionConfigChange = persistVisionConfig;
  if (filmstripEl) { filmstripEl.innerHTML = ''; filmstripEl.classList.add('hidden'); }
  // A new song's COMPLETE panel starts without the last song's 4K files.
  if (!reelSaver.busy) showReelFiles([]);

  acc = 0;
  lastRafMs = null;
  playbackCadence.reset(); presentedFps.reset(); fpsEma = null;
  // Fresh song, fresh button: the demo/play buttons must lose focus so a
  // stray keypress never re-"clicks" them.
  document.activeElement?.blur?.();
  audioEngine.restoreLevel?.(0.85);
  // A recognised song is already playing in the room, some way in. The clock
  // every system reads (AudioEngine.nowMs) is just an offset from the context
  // time, so starting it AT that position is all it takes for the whole show
  // -- notes, sections, the arc -- to arrive already in step with the music.
  //
  // But the position was measured BEFORE everything above ran, and building a
  // world takes seconds (strip bakes, cold paths). Starting at the raw
  // measurement would put the show that far behind the music -- measured at
  // about two seconds, which the periodic re-sync then had to correct as a
  // visible jump rather than an ease. So the wall-clock time spent getting
  // here is added back: `startAtWallMs` is when `startAtMs` was true.
  // Kept audio is still playing (or paused) where it was: the show joins it
  // at the clock's own position, which the build above moved on from.
  const startedAt = keepAudio
    ? audioEngine.nowMs
    : (startAtWallMs > 0 ? startAtMs + (performance.now() - startAtWallMs) : startAtMs);
  if (keepAudio) conductor.seekTo(startedAt);
  if (waitForLandscape) { audioEngine.pause(); audioEngine.seekToMs(startedAt); }
  else if (!keepAudio) audioEngine.start(startedAt);
  if (captureMode) captureClock.beginFullCapture(startedAt);
  else captureClock.resetLive(startedAt);
  const presentationLeadMs = captureClock.leadMs;
  // A live re-analysis rejoins here, after the build: the land's swells
  // start from boundaries after this point only (RangeFrame.landMoment01).
  // On the heard clock, as the first rebuilt frame samples it (Simulation.step).
  if (keepAudio) sim.biomes?.commitLandRejoin?.(visualNow(startedAt + presentationLeadMs, choreographyOutputLatencyMs()));
  if (startedAt > 0) sim.startAt(startedAt + presentationLeadMs);
  if (!exportMode) cameraRun?.reach(sim.heardTimeMs);
  // Both seeded in led time (see frame()), or the first frame would see the
  // whole lead as a delta and spend it on fixed steps nobody asked for.
  simTime = startedAt + presentationLeadMs;
  // After start(), not before: the clock's origin has only just been set, and
  // reading it earlier leaves the first frame with a delta of the entire
  // start offset -- which the 250ms clamp then turns into a quarter second of
  // sim time nobody asked for.
  lastNowMs = audioEngine.nowMs + presentationLeadMs;
  if (exportMode) {
    // The source file is muxed in later. Silence the graph and freeze the
    // audio clock; renderExportFrame advances simTime on its own.
    if (audioEngine.master) audioEngine.master.gain.value = 0;
    paused = true;
    try { audioEngine.ctx.suspend(); } catch { /* already suspended */ }
    lastNowMs = simTime;
  }
  // Bake the biome on screen before the first paint. The next section's
  // set is pumped a layer at a time from Simulation, ahead of its boundary.
  // The presentation is attached first (Renderer.draw would do it on the
  // first frame), so strips for biomes Range v2 covers are adopted as
  // evictable fallback from the start.
  if (rangePresentation?.enabled && sim.biomes) sim.biomes.rangePresentation = rangePresentation;
  try { if (!songprint2D && !rangePresentation?.tourMode) sim.biomes.preparePlaybackStrips(); }
  catch (err) { console.warn('[strip prepare]', err); }
  running = true;
  syncKeepAwake();
  stopTitleBackdrop();

  const revealPlayback = () => {
    progressEl.classList.add('hidden'); loaderEl.classList.add('hidden');
    syncDisplayControls();
    hudEl.classList.remove('hidden'); rangeNavigationEl?.classList.remove('hidden');
  };
  if (waitForLandscape) {
    showProgress('Preparing landscape…'); loaderEl.classList.remove('hidden');
    hudEl.classList.add('hidden'); rangeNavigationEl?.classList.add('hidden');
  } else revealPlayback();
  if (rangeSeekEl) { rangeSeekEl.max = String((conductor.durationMs || 0) / 1000); rangeSeekEl.value = String(startedAt / 1000); }
  wakeHud();
  // Name the real range behind The Range. The renderer draws it on the
  // canvas, so recordings and bulk exports carry it. Chrome must never stop
  // a song: a throw here once aborted starting the world.
  try {
    applyRangeCaptions(timelineData, exportMode);
    // A scenic view that turns out unavailable falls back to legacy
    // scenery; its caption must stop naming the scenic location.
    if (rangePresentation) {
      const owner = sim;
      rangePresentation.onAvailabilityChange = () => {
        if (sim !== owner) return;
        try { applyRangeCaptions(timelineData, exportMode); } catch (err) { console.warn('[range caption]', err); }
      };
      // A view refused GPU room: legacy strips baked for biomes the scene
      // covers are fallback-only and cannot be evicted by the ledger.
      rangePresentation.onBudgetRefusal = (viewId, options) => {
        if (sim !== owner) return;
        sim.biomes?.dropCoveredStrips?.(options);
      };
    }
    // Biomes after the first load in the background; name them once they
    // have, unless the song has been rebuilt since.
    const terrain = timelineData.terrain;
    if (terrain?.whenAll && !terrain.allLoaded) {
      const mine = sim;
      terrain.whenAll.then(() => {
        if (sim !== mine) return;
        try { applyRangeCaptions(timelineData, exportMode); } catch (err) { console.warn('[range caption]', err); }
      });
    }
  } catch (err) {
    console.warn('[range caption]', err);
  }
  if (exportMode) {
    // No rAF loop: the exporter asks for each frame. The opening prime
    // requests terrain even when not ready yet; the armed stepped clock
    // stays frozen until the caller awaits readiness and requests a frame.
    try {
      const result = renderer.draw(sim, 0, { preparing: true });
      if (!result?.presented && result?.reason !== 'terrain-not-ready')
        throw new Error(result?.reason || 'no completed frame');
    } catch (err) {
      abortBulkExport();
      const failure = failBulkExport(`Export presentation failed on the first frame: ${err?.message || err}`);
      failure.presentationFailure = true; // a smaller frame may still present (reel 4K saves)
      throw failure;
    }
  } else if (!waitForLandscape) {
    rafHandle = requestAnimationFrame(frame);
  }

  // Exposed for the debug overlay and for smoke-testing internals.
  // `rafHandle` is a live getter (not a snapshot) so smoke tests can
  // precisely confirm stopTimeline() cancels the CURRENT pending frame
  // (rather than inferring it from run rates, which headless Chromium's
  // rAF throttling and AudioContext clock drift make unreliable to assert on).
  window.__SMW = {
    conductor, paramBus, sim, audioEngine, visionLoop, debugOverlay,
    renderer, rendererMode, rendererBackend: renderer?.backend || 'canvas',
    analysis: timelineData.analysis || null,
    stems: timelineData.stems || null,
    get sourceTrack() { return lastTimelineData?.sourceTrack || null; },
    get trackIdentity() { return lastTimelineData?.lyricIdentity || null; },
    get audioBuffer() { return lastAudioBuffer; },
    songSeed: sim.songSeed,
    worldId: sim.worldId,
    // Which real range the song was matched to (null: bundled Tetons or a
    // non-alpine world), and the ranges on all three ridges.
    terrainRange: timelineData.terrain?.range || null,
    terrainRidges: timelineData.terrain?.ranges || null,
    get rafHandle() { return rafHandle; },
    // The shed level decides which passes are running at all (rim light,
    // contact shadows, phenomena, the heavy overlay passes), so "why did
    // that effect disappear a few seconds in" is unanswerable from outside
    // without it. Live getters, not a snapshot: the governor mutates.
    // The real seek, not a clock nudge. Setting audioEngine's origin alone
    // leaves `simTime` where it was, so the sim keeps stepping from the old
    // position and everything downstream of it (the song-progress arc, the
    // celestial approach, the section schedule) stays at the start -- which
    // silently made every seek-based screenshot a picture of second one.
    seek: (ms) => seekSong(ms),
    // tools/bulk-export.mjs drives these: arm at an exact size, then ask for
    // each output frame by time. See docs/video-export.md, "Bulk export".
    get exportReady() { return bulkExportArmed; },
    get cameraRunState() { return { requestedMultiplier: requestedRailPace, highWaterMs: cameraRun?.highWaterMs ?? 0,
      cameraSchedule: cameraRun?.scheduleFor(cameraScheduleKey()) || null, activeCameraSchedule }; },
    get durationMs() { return conductor?.durationMs || 0; },
    get exportSize() { return { width: canvas.width, height: canvas.height }; },
    get presentationDiagnostics() { return renderer?.diagnostics || titlePresentation?.diagnostics; },
    get frameRates() { return { presented: presentedFps.fps, callback: fpsEma, renderedFrames, lastRenderAtMs }; },
    get lastFrameTiming() { return lastFrameTiming ? { ...lastFrameTiming } : null; },
    get sceneIdentity() { return sceneIdentitySnapshot(); },
    get playbackState() { return { running, paused, preparing: playbackPreparing, status: renderPlayback.status }; },
    get videoExportState() { return videoExportSession.state; },
    get cameraStudioSettings() { return sim?.cameraStudioSettings || cameraStudioSettings; },
    setFixtureLevel,
    get fixtureLevel() { return fixturePerfLevel; },
    // Device probes: what bounds delivered frames (the FPS cap) and whether
    // the song is paused, so callback cadence is not read as delivery.
    get fpsCap() { return playbackFps(); },
    get paused() { return paused; },
    // Requested vs effective settings and why (src/config/appSettings.js).
    get settings() { return settings.describe(); },
    get playbackPreparing() { return playbackPreparing; },
    get renderReady() { return renderReadyPromise; },
    get continuousPlaybackState() { return { ...continuousPlayback.snapshot, ...playbackPrefs,
      currentTrackId: lastLibraryTrackId, trackCount: musicLibrary.tracks.length }; },
    get renderReadiness() { return { status: renderPlayback.status, reason: renderPlayback.error?.message || null }; },
    get displayPrefs() { return { ...displayPrefs }; },
    beginBulkExport: (size) => beginBulkExport(size),
    renderExportFrame: (timeMs, options) => renderExportFrame(timeMs, options),
    get perfLevel() { return perfGovernor?.level ?? null; },
    // The load generation this simulation belongs to; evidence records it
    // so a late response from an older load can be told apart.
    get generation() { return loadGen; },
    get ridgeStateKey() { return lastTimelineData?.ridgeMusicSession?.stateKey ?? null; },
    // Range v2: which renderer the Range uses and why, and a promise that
    // settles once the song's scenic views are prepared or have failed
    // (evidence/export wait on it; playback never does).
    get rangeRenderer() { return rangePresentation?.mode || rangeMode.mode; },
    get rangeState() { return rangeStateSnapshot(); },
    get rangeTourStatus() { return currentTourControlState(); },
    rangeReady: (opts) => (rangePresentation ? rangePresentation.whenReady(opts) : Promise.resolve({ mode: 'legacy' })),
    // Export: after a frame, wait for the scenic views it lacked; true means
    // the caller should redraw the same heard time (deterministic).
    rangeSettle: (opts) => (rangePresentation ? rangePresentation.settle(opts) : Promise.resolve(false)),
    get perf() { return perfGovernor || null; },
    performanceSnapshot,
    // Car mode (KeepAwake.js): live state for debugging on a head unit, plus
    // the one hook a smoke test needs -- backdating the last-input clock, so
    // the wake-tap path can be exercised without idling for a real 20s.
    carMode: {
      keepAwake,
      get lastInputMs() { return lastInputMs; },
      get fullscreenDropped() { return fullscreenDropped; },
      get displaySlept() { return displaySlept; },
      backdateInput: (idleMs) => { lastInputMs = performance.now() - idleMs; },
      simulateDisplaySleep: (idleMs) => {
        lastInputMs = performance.now() - idleMs;
        displaySlept = true;
      },
    },
  };
  if (!exportMode) {
    const owner = sim, ownedRenderer = renderer, generation = loadGen;
    const buffer = playBuffer || (waitForLandscape && keepAudio ? lastAudioBuffer : null);
    const beginPreparation = () => {
      const ownedPresentation = rangePresentation;
      renderReadyPromise = renderPlayback.begin({
        isCurrent: () => sim === owner && renderer === ownedRenderer && loadGen === generation && running,
        hold() { playbackPreparing = !!waitForLandscape || !!extra.recordingSettings; },
        async prepare(signal) {
          if (waitForLandscape) {
            const pilot = ownedRenderer.voxelRange;
            let voxelReady = false;
            if (pilot) {
              await pilot.prepare();
              if (signal.aborted) return;
              if (pilot.state === 'ready') {
                voxelReady = !!ownedRenderer.draw(owner, 1, { preparing: true })?.presented;
                if (!voxelReady) pilot.fail('Could not present the voxel range');
              }
            }
            if (!voxelReady) {
              await waitForScenicReady({ presentation: ownedPresentation, draw: options => ownedRenderer.draw(owner, 1, options), signal });
            }
          }
          // suspend() is asynchronous. A paused startup cannot create its
          // BufferSource until the context has actually stopped rendering.
          if (paused) await audioEngine.ctx.suspend();
        },
        async start() {
          if (extra.recordingSettings) {
            const opening = ownedRenderer.draw(owner, 0);
            if (!opening?.presented) throw new Error('The opening frame is not ready to record.');
          }
          if (extra.beforePlayback?.() === false) throw new Error('Could not start recording. Choose different export settings and try again.');
          if (extra.recordingSettings) {
            // Warm capture while holding the opening picture, before source audio.
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            if (sim !== owner || renderer !== ownedRenderer || loadGen !== generation || !running) return;
          }
          if (paused) songRecorder?.pause();
          if (terrainRecordingHold) terrainRecordingHold.ready = true;
          resumeRecordingAfterTerrain();
          if (waitForLandscape) {
            if (buffer) audioEngine.playBuffer(buffer, startedAt / 1000);
            else audioEngine.start(startedAt);
            if (paused) audioEngine.ctx.suspend(); else audioEngine.resume();
            acc = 0; lastRafMs = null; lastNowMs = startedAt + captureClock.leadMs;
            playbackCadence.reset(); presentedFps.reset(); perfGovernor.beginWarmup(performance.now());
            revealPlayback();
          } else {
            if (buffer) audioEngine.playBuffer(buffer, startedAt / 1000);
            else if (extra.recordingSettings && !keepAudio) audioEngine.start(startedAt);
            if (paused) audioEngine.ctx.suspend(); else audioEngine.resume();
          }
          playbackPreparing = false;
          if (waitForLandscape) rafHandle = requestAnimationFrame(frame);
        },
        fail(error) {
          holdRecordingForTerrain();
          audioEngine.pause(); paused = true; playbackPreparing = false; updatePauseButtonUI();
          progressEl.classList.add('hidden');
          showErrorBanner('Could not prepare the landscape: ' + (error?.message || error));
        },
      });
    };
    beginPreparation();
  } else renderReadyPromise = Promise.resolve({ status: 'export' });
}

function showProgress(text) {
  progressEl.textContent = text;
  progressEl.classList.remove('hidden');
}

async function loadAudioFile(file) {
  return loadAudioFiles([file]);
}

/** Sums N decoded stems into one stereo mix buffer -- the mix is both the
 *  analysis subject and what actually plays. Stems shorter than the longest
 *  simply end early (silence-padded by construction). */
function sumToMixBuffer(buffers, signal = null) {
  const rate = buffers[0].sampleRate;
  const length = Math.max(...buffers.map((b) => b.length));
  const mix = audioEngine.ctx.createBuffer(2, length, rate);
  // Peak is tracked during the LAST stem's accumulation (sum order doesn't
  // change the result, so the longest stem goes last -- it spans the whole
  // mix, making every out[i] final under it), sparing a separate full scan.
  const ordered = [...buffers].sort((a, b) => a.length - b.length);
  let peak = 0;
  for (let c = 0; c < 2; c++) {
    const out = mix.getChannelData(c);
    for (let bi = 0; bi < ordered.length; bi++) {
      throwIfAborted(signal);
      const src = ordered[bi].getChannelData(Math.min(c, ordered[bi].numberOfChannels - 1));
      const last = bi === ordered.length - 1;
      for (let i = 0; i < src.length; i++) {
        out[i] += src[i];
        if (last) { const a = Math.abs(out[i]); if (a > peak) peak = a; }
        if ((i & 0x7fff) === 0) throwIfAborted(signal);
      }
    }
  }
  // Normalize only if the sum actually clips -- quiet stems stay quiet.
  if (peak > 1) {
    const g = 0.98 / peak;
    for (let c = 0; c < 2; c++) {
      const ch = mix.getChannelData(c);
      for (let i = 0; i < ch.length; i++) {
        ch[i] *= g;
        if ((i & 0x7fff) === 0) throwIfAborted(signal);
      }
    }
  }
  return mix;
}

const LYRICS_AUTO_SKIP_MS = 15000;

/** Downmixes a decoded AudioBuffer to one mono Float32Array (plain average
 *  of its channels) -- StemAlign.vocalActivity only wants a single channel
 *  and doesn't know or care about the browser AudioBuffer type. */
function monoChannel(buffer) {
  const ch0 = buffer.getChannelData(0);
  if (buffer.numberOfChannels === 1) return ch0;
  const out = new Float32Array(ch0.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i] += data[i] / buffer.numberOfChannels;
  }
  return out;
}

/** LyricsClient's `{synced, plain, instrumental}` result -> LyricStructure's
 *  labeled/emotion-scored blocks -> the lyricSections shape SectionFusion
 *  consumes. Returns null for anything unusable (no match, instrumental
 *  track, or a match with no actual text) -- BiomeManager's fuseSections
 *  already treats a null/absent lyricSections as a strict no-op.
 *
 *  When the lyrics came back plain (no per-line timestamps) AND the drop
 *  included a stem whose filename reads as a true vocal track, this also
 *  tries the StemAlign fallback: syllable-onset detection in that stem,
 *  matched against each block's cumulative syllable count. It's always the
 *  weaker signal (confidence pinned to 0.3) -- kind/valence/intensity still
 *  come from the plain-text label pass; only the timing is borrowed from
 *  the stem. A silent/onset-free stem or any failure in this path simply
 *  falls back to the untimed plain-text labels, exactly as if no stem had
 *  been dropped at all. */
function buildLyricSections(lyricResult, durationMs, vocalStem) {
  if (!lyricResult || lyricResult.instrumental) return null;
  const synced = !!(lyricResult.synced && lyricResult.synced.length);
  const lines = synced ? lyricResult.synced : (lyricResult.plain || []);
  if (lines.length === 0) return null;
  const blocks = toBlocks(lines, { synced });
  if (blocks.length === 0) return null;

  if (!synced && vocalStem) {
    try {
      const mono = monoChannel(vocalStem.buffer);
      const onsets = syllableOnsets(vocalActivity(mono, vocalStem.buffer.sampleRate));
      if (onsets.length > 0) {
        const labeled = labelBlocks(blocks, { durationMs: null }); // plain-text kind/emotion, no timing
        const timed = alignBlocks(blocks, onsets); // stem-derived startMs/endMs only
        return labeled.map((sec, i) => ({
          ...sec,
          startMs: timed[i]?.startMs ?? undefined,
          endMs: timed[i]?.endMs ?? undefined,
          confidence: 0.3,
        }));
      }
    } catch (err) {
      console.warn('[lyrics] stem-aligned syllable fallback failed, using untimed plain labels', err);
    }
  }

  const sections = labelBlocks(blocks, { durationMs });
  return sections.length ? sections : null;
}

/** Shows the identity/lyrics row on the (already-visible) audition panel
 *  and resolves once the player has a verdict: a silent auto-match off the
 *  resolved identity, a manual Find, an explicit Skip, or a 15s auto-skip
 *  so an unattended run never hangs waiting on a human. Always resolves
 *  (never rejects); the resolved value is LyricsClient's raw result or
 *  null ("proceed exactly as before, no lyric data at all"). */
function promptForLyrics(identity, durationSec) {
  return new Promise((resolve) => {
    if (!lyricsRowEl) { resolve(null); return; }
    let settled = false;
    let skipTimer = null;
    const cleanup = () => {
      if (skipTimer) clearTimeout(skipTimer);
      lyricsFindBtnEl?.removeEventListener('click', onFind);
      lyricsSkipBtnEl?.removeEventListener('click', onSkip);
      lyricsNoneBtnEl?.removeEventListener('click', onNever);
    };
    const finish = (result) => {
      if (settled) return;
      settled = true;
      cleanup();
      lyricsRowEl.classList.add('hidden');
      resolve(result);
    };
    const armSkipTimer = () => {
      if (skipTimer) clearTimeout(skipTimer);
      skipTimer = setTimeout(() => finish(null), LYRICS_AUTO_SKIP_MS);
    };
    const lookup = (attempt) => fetchLyricsCached(
      { artist: attempt.artist, title: attempt.title, album: attempt.album, durationSec: attempt.durationSec },
      typeof fetch !== 'undefined' ? fetch : null,
    );
    const textOf = hasUsableLyrics;
    const runFind = async (artist, title) => {
      if (skipTimer) { clearTimeout(skipTimer); skipTimer = null; }
      lyricsFieldsEl?.classList.add('hidden');
      // Timed lyric grounding: walk the identity ladder (LyricGrounding.js)
      // rather than issuing one query and giving up. The tags exactly as
      // they came are always rung one and win if they resolve; each rung
      // after that loosens the identity a little -- modifiers stripped, the
      // album dropped, the artist reduced to the primary act, and so on --
      // because a provider indexes the canonical release and a rip's tags
      // describe a particular file.
      const { result, attempt } = await groundLyrics(
        { artist, title, album: identity.album, durationSec },
        lookup,
        {
          cancelled: () => settled,
          onAttempt: (a, i, total) => {
            if (!lyricsStatusEl) return;
            lyricsStatusEl.textContent = i === 0
              ? 'Searching for lyrics…'
              : `Searching for lyrics… (${i + 1}/${total}: ${a.why})`;
          },
        },
      );
      if (settled) return;
      if (attempt) { artist = attempt.artist ?? artist; title = attempt.title ?? title; }
      const hasText = textOf(result);
      if (hasText) {
        if (lyricsStatusEl) lyricsStatusEl.textContent = `✓ ${result.synced ? 'synced' : 'plain'} lyrics found — ${artist || '?'} — ${title || '?'}`;
        setTimeout(() => finish(result), 700);
      } else {
        if (lyricsStatusEl) lyricsStatusEl.textContent = result?.instrumental ? 'Marked instrumental — no lyrics.' : 'No lyrics found.';
        if (lyricsArtistInputEl) lyricsArtistInputEl.value = artist || '';
        if (lyricsTitleInputEl) lyricsTitleInputEl.value = title || '';
        lyricsFieldsEl?.classList.remove('hidden');
        armSkipTimer();
      }
    };
    const onFind = () => runFind(lyricsArtistInputEl?.value.trim(), lyricsTitleInputEl?.value.trim());
    const onSkip = () => finish(null);
    // Turn timed lyric grounding OFF: skip this song and remember the
    // choice, so future songs skip the lookup entirely (loadAudioFiles reads
    // lyricsDisabled).
    const onNever = () => {
      settings.set('lyrics', false, { origin: 'app' });
      finish(null);
    };
    lyricsFindBtnEl?.addEventListener('click', onFind);
    lyricsSkipBtnEl?.addEventListener('click', onSkip);
    lyricsNoneBtnEl?.addEventListener('click', onNever);

    lyricsRowEl.classList.remove('hidden');
    lyricsFieldsEl?.classList.add('hidden');
    if (lyricsArtistInputEl) lyricsArtistInputEl.value = identity.artist || '';
    if (lyricsTitleInputEl) lyricsTitleInputEl.value = identity.title || '';

    if (identity.title) {
      runFind(identity.artist, identity.title);
    } else {
      if (lyricsStatusEl) lyricsStatusEl.textContent = 'Enter the song info to find lyrics (optional).';
      lyricsFieldsEl?.classList.remove('hidden');
      armSkipTimer();
    }
  });
}

async function resolveLyricsForAudio(identity, durationSec, vocalStem = null, { prompt = false, signal = null } = {}) {
  try {
    let lyricResult = null;
    if (prompt) {
      lyricResult = await promptForLyrics(identity, durationSec);
    } else if (identity.title && !lyricsDisabled) {
      lyricResult = await fetchLyricsCached(
        { artist: identity.artist, title: identity.title, album: identity.album, durationSec },
        typeof fetch !== 'undefined' ? fetch : null,
        signal,
      );
    }
    if (signal?.aborted) return { identity, lyricSections: null, syncedLyrics: null };
    const lyricSections = buildLyricSections(lyricResult, Math.round((durationSec || 0) * 1000), vocalStem);
    const syncedLyrics = lyricResult?.synced?.length ? lyricResult.synced : null;
    return { identity, lyricSections, syncedLyrics };
  } catch (err) {
    console.warn('[lyrics] lyrics resolution failed, continuing without it', err);
    return { identity, lyricSections: null, syncedLyrics: null };
  }
}

/** One audio file plays as itself; SEVERAL dropped together are treated as
 *  stems of one song -- summed into a mix for analysis/playback, with each
 *  file's NAME casting its notes to a character (see Casting.js). */
function beginAudioSelection(source, automaticTicket = null) {
  videoExportSession.cancel();
  if (!automaticTicket) continuousPlayback.cancel();
  const ticket = audioSelections.begin(source);
  selectionExportSettings.set(ticket, exportSetup.snapshot());
  loadGen++;
  // Keep an already playing song's whole-song analysis alive while a remote
  // choice downloads. The handoff to loadAudioFiles stops and aborts it.
  if (!(running && lastTimelineData === loadAudioFiles._preparedData)) loadAudioFiles._abortController?.abort();
  cancelUrlLoad();
  return ticket;
}

async function loadAudioFiles(files, { selection = null, sourceMetadata = null, localTrack = null, onPrepared = null, playbackOptions = null } = {}) {
  selection ||= beginAudioSelection('local');
  if (!audioSelections.isCurrent(selection)) return;
  const libraryRoot = selection.source === 'library' ? musicLibrary.root : null;
  let selectedFiles;
  try {
    selectedFiles = validateAudioFiles(files, AUDIO_LOAD_LIMITS);
  } catch (err) {
    showErrorBanner(err?.message || 'The selected audio cannot be loaded.');
    return false;
  }
  // Abort the previous decode/analysis before claiming the new generation.
  // Web Audio cannot interrupt a native decode already in progress, but every
  // boundary below observes this signal so stale work cannot commit or start
  // another expensive phase after a replacement selection.
  loadAudioFiles._abortController?.abort();
  const abortController = new AbortController();
  loadAudioFiles._abortController = abortController;
  const { signal } = abortController;
  let preparedData = null;
  const cancelSelection = () => {
    if (!(running && preparedData && lastTimelineData === preparedData)) abortController.abort();
  };
  const canUpdatePrepared = () => !signal.aborted && (audioSelections.isCurrent(selection)
    || (running && preparedData && lastTimelineData === preparedData));
  selection.signal.addEventListener('abort', cancelSelection, { once: true });
  if (selection.signal.aborted) abortController.abort();
  // Claim the load before the first await. Otherwise an older picker/drop
  // stalled in bootAudio() can wake up later and overwrite the newer choice.
  const myGen = loadGen;
  const isStale = () => signal.aborted || myGen !== loadGen || !audioSelections.isCurrent(selection);
  stopTimeline();
  if (playbackOptions?.automaticTicket) completePanelEl.classList.remove('hidden');
  stopTitleBackdrop();
  loadShow?.stop();
  pendingWorldStart = null;
  hudEl.classList.add('hidden');
  // Freeze learned settings for both cache identity and the analysis itself.
  const analysisGroove = new GrooveFingerprint(groove.toJSON());
  const songprintLandscapeEnabled = settings.get('songprintLandscape') === 'on';
  const songprintAtmosphere = settings.get('songprintAtmosphere') === true;
  const songprintPhrases = songprintLandscapeEnabled || songprintAtmosphere;
  const songVisualization = settings.get('songVisualization');
  const songprintFable = songVisualization === 'songprint2d';
  const songprint = songprintPhrases || songprintFable;
  showProgress('Reading file…');
  try {
    await bootAudio();
  } catch (err) {
    if (isStale()) return;
    showErrorBanner('Could not start audio: ' + (err?.message || err));
    progressEl.classList.add('hidden');
    loaderEl.classList.remove('hidden');
    return false;
  }
  // A second load started while this one is still analysing (another drop,
  // a sample click) bumps loadGen -- that's the load the player
  // actually wants now, so this one must bail before it commits rather than
  // clobbering it. Analysis here is the longest of any load path (band
  // separation + onset/tempo/pitch + an awaited lyrics prompt), so it's the
  // one most likely to still be in flight when a second drop lands.
  if (isStale()) return;
  const decoded = [];
  let encodedBytes = 0;
  let decodedBytes = 0;
  for (const file of selectedFiles) {
    try {
      const bytes = await file.arrayBuffer();
      if (isStale()) return;
      encodedBytes = accumulateEncodedAudioBytes(
        encodedBytes, bytes?.byteLength, file.name || 'audio file', AUDIO_LOAD_LIMITS,
      );
      const signatureCandidate = selectedFiles.length === 1 && (/^ds182\.wav$/i.test(file.name || '')
        || settings.get('performance') === 'dual-summits');
      const sourceSha256 = signatureCandidate && globalThis.crypto?.subtle
        ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('') : null;
      if (isStale()) return;
      const buffer = await audioEngine.decodeFile(bytes, { signal });
      validateDecodedAudioBuffer(buffer, AUDIO_LOAD_LIMITS);
      decodedBytes = accumulateDecodedAudioBytes(decodedBytes, buffer, AUDIO_LOAD_LIMITS);
      decoded.push({ name: file.name || 'stem', buffer, sourceSha256 });
    } catch (err) {
      if (isStale() || err?.name === 'AbortError') return;
      showErrorBanner(`Could not decode audio file "${file.name}": ` + err.message);
      progressEl.classList.add('hidden');
      loaderEl.classList.remove('hidden');
      return false;
    }
    if (isStale()) return;
  }
  const isStemDrop = decoded.length > 1;
  let audioBuffer;
  try {
    if (isStemDrop) {
      const mixLength = Math.max(...decoded.map(({ buffer }) => buffer.length));
      const mixBytes = mixLength * 2 * Float32Array.BYTES_PER_ELEMENT;
      validateDecodedByteLength(mixBytes, AUDIO_LOAD_LIMITS);
      accumulateDecodedByteLength(decodedBytes, mixBytes, AUDIO_LOAD_LIMITS);
    }
    audioBuffer = isStemDrop ? sumToMixBuffer(decoded.map((d) => d.buffer), signal) : decoded[0].buffer;
    validateDecodedAudioBuffer(audioBuffer, AUDIO_LOAD_LIMITS);
    if (isStemDrop) accumulateDecodedAudioBytes(decodedBytes, audioBuffer, AUDIO_LOAD_LIMITS);
  } catch (err) {
    if (isStale() || err?.name === 'AbortError') return;
    showErrorBanner('Could not prepare the selected audio: ' + (err?.message || err));
    progressEl.classList.add('hidden');
    loaderEl.classList.remove('hidden');
    return false;
  }

  // A play, and the one fact a folder scan can never know: how long the
  // track actually is. Decoding is the only place that learns it, so this
  // is where it goes back to the library. Fire-and-forget -- a storage
  // failure must not delay the song by a frame.
  if (localTrack && selection.source === 'library' && !isStale()) {
    musicLibrary.notePlayed(localTrack, audioBuffer.duration).catch(() => {});
  }

  // A dropped audio file has real work ahead of it (band separation, onset/
  // tempo detection, pitch tracing) with no timeline yet to drive the usual
  // percussion loading show -- so it runs visual-only (star glyph +
  // orbiters + bar, no beat) while staged progress narrates what's
  // happening, instead of leaving the player looking at a bare text line.
  loaderEl.classList.add('hidden');
  hudEl.classList.add('hidden');
  if (auditionHeadingEl) auditionHeadingEl.textContent = 'PULLING THE RECORDING APART';
  auditionPanelEl?.classList.remove('hidden');
  const loadShowSession = loadShow?.start(null);
  loadShow?.setStage(isStemDrop ? `Mixing ${decoded.length} stems…` : 'Separating into 7 frequency bands…', 0);
  // Everything below can throw (analysis, lyric lookups, world build). An
  // uncaught failure here left the loader hidden, the HUD hidden, and the audition panel
  // stuck on screen forever with no alert and no way back but a reload.
  try {
    // Identity + lyrics resolution runs concurrently with separation/analysis
    // on the same audition panel (a distinct row within it, so the two never
    // fight over the same text) -- the panel stays up until BOTH have
    // settled, so the identity row can't flash and vanish before the player
    // gets a chance to Find/Skip.
    // StemAlign fallback gate (Task E of the lyrics plan): only relevant when
    // several stems were dropped together and one of their filenames reads as
    // an actual vocal track -- buildLyricSections only touches it if the
    // lyrics that come back have no per-line timestamps of their own.
    const vocalStem = isStemDrop ? decoded.find((d) => isVocalStemName(d.name)) : null;
    // Identity always resolves; the "No lyrics" preference skips lyric work.
    const identityReady = resolveAudioIdentity(selectedFiles[0], audioBuffer.duration, { signal, sourceMetadata });
    const lyricsPromise = identityReady.then(identity => resolveLyricsForAudio(identity, audioBuffer.duration, vocalStem, { prompt: false, signal }));
    // Reuse only the same decoded fingerprint, stem assignments, and learned
    // rhythm settings. Different encodings may have different fingerprints.
    //
    // The analysis starts FIRST and the fingerprint is taken while it runs:
    // the analysis's first long stretch is native band rendering on other
    // threads (and pitch in a worker), which leaves this thread free. When
    // the fingerprint finds the song in the cache, the analysis is cancelled
    // instead. Fingerprint-then-analyse had the two queue one behind the
    // other, ~0.5s of a 3.5-minute song's load.
    const analysisAbort = new AbortController();
    const cancelAnalysis = () => analysisAbort.abort();
    signal.addEventListener('abort', cancelAnalysis, { once: true });
    let fingerprint = null;
    let cacheKey = null;
    let data = null;
    // A long song starts on its opening and is analysed whole while it plays
    // (OpeningAnalysis.js). The first pass is then just the opening.
    const openingFirst = useOpeningAnalysis({
      durationSec: audioBuffer.duration, stemDrop: isStemDrop, exporting: !!(readBulkExportFromUrl() || selectionExportSettings.get(selection)),
      rangeListening,
    });
    const analysis = audioToTimeline(openingFirst ? sliceAudioBuffer(audioBuffer, OPENING_SECONDS) : audioBuffer, {
      userStems: isStemDrop ? decoded : null,
      // Everything previous sessions learned about how this player splits a
      // kick from a hat, applied to a song they've never played.
      groove: analysisGroove,
      songprint: songprint && !openingFirst,
      songprintPhrases: songprintPhrases && !openingFirst,
      songprintFable: songprintFable && !openingFirst,
      signal: analysisAbort.signal,
      onProgress: ({ phase, progress }) => {
        if (isStale() || analysisAbort.signal.aborted) return;
        if (phase === 'separate') loadShow?.setStage(`Separating into 7 frequency bands… ${Math.round(progress * 100)}%`, progress);
        else if (phase === 'analyze') loadShow?.setStage('Detecting onsets, tempo, and downbeat…', 0.7);
        else if (phase === 'pitch') loadShow?.setStage('Tracing melody, bass, and harmony…', 0.9);
      },
    });
    // Settled either way; a cancelled analysis is not an error.
    analysis.catch(() => {});
    // Fingerprint the song and look it up in the analysis cache. A hit is the
    // whole-song analysis, ready-made.
    const fileSig = isStemDrop ? null : fileSignature(selectedFiles[0], audioBuffer);
    const hasRequestedPrint = data => !songprint || (Object.hasOwn(data, 'songprint')
      && (!songprintPhrases || data.songprint === null || data.songprint?.phraseFamilies || (data.songprint?.fable && !data.songprint.skyline))
      && (!songprintFable || data.songprint === null || data.songprint?.fable));
    const restoreCached = (bundle) => {
      const restored = bundle ? unpackBundle(bundle) : null;
      return restored && hasRequestedPrint(restored) ? restored : null;
    };
    const lookUp = async () => {
      try {
        // A file opened before is looked up at once by its remembered
        // fingerprint summary (AnalysisCache.js); on a miss the fingerprint
        // is taken, which takes seconds on a long song.
        const recalled = recallFingerprint(fileSig);
        if (recalled) {
          const key = analysisCacheKey(recalled, { stems: [], groove: analysisGroove, songprint, songprintPhrases, songprintFable });
          const cached = key ? await getBundle(key) : null;
          if (!canUpdatePrepared()) throw audioAbortError();
          const restored = restoreCached(cached);
          if (restored) {
            fingerprint = recalled;
            cacheKey = key;
            console.info('[analysis] restored from cache by file:', recalled.key);
            return restored;
          }
        }
        fingerprint = await fingerprintBufferOffThread(audioBuffer, { signal });
        if (!canUpdatePrepared()) throw audioAbortError();
        rememberFingerprint(fileSig, fingerprint);
        cacheKey = analysisCacheKey(fingerprint, { stems: isStemDrop ? decoded : [], groove: analysisGroove, songprint, songprintPhrases, songprintFable });
        const cached = cacheKey ? await getBundle(cacheKey) : null;
        if (!canUpdatePrepared()) throw audioAbortError();
        // An unreadable bundle (older layout, truncated, hand-edited) is not
        // an error worth surfacing: unpackBundle returns null and we analyse
        // from scratch, which is slow but always correct.
        const restored = restoreCached(cached);
        if (restored) console.info('[analysis] restored from cache:', fingerprint.key);
        return restored;
      } catch (err) {
        if (err?.name === 'AbortError' || !canUpdatePrepared()) throw audioAbortError();
        // Fingerprinting must never be able to stop a song from playing.
        console.warn('[analysis] fingerprint/cache lookup failed', err);
        return null;
      }
    };
    let fullAnalysis = null;
    try {
      if (!openingFirst) {
        const restored = await lookUp();
        if (restored) {
          data = restored;
          cancelAnalysis();
        } else {
          data = await analysis;
        }
      } else {
        // A cache hit can start the final world immediately. On a miss,
        // only the opening analysis can supply the first result.
        const early = lookUp();
        const openingReady = analysis.then(openingResult => ({ openingResult }));
        const { hit, openingResult } = await Promise.race([
          early.then(hit => hit ? { hit } : openingReady),
          openingReady,
        ]);
        if (hit) {
          data = hit;
          cancelAnalysis();
        } else {
          data = asOpening(openingResult, audioBuffer.duration * 1000);
          // The whole song, in the background, once the picker has had a
          // moment to paint. The opening only drives a provisional look
          // until it lands. The analysis takes turns with the page rather
          // than holding it (cooperative), and lands on the same data object
          // the picker and the running song hold (adoptFullAnalysis).
          fullAnalysis = new Promise((resolve) => setTimeout(resolve, 150)).then(async () => {
            if (analysisAbort.signal.aborted) throw audioAbortError();
            const whole = audioToTimeline(audioBuffer, {
              groove: analysisGroove, signal: analysisAbort.signal, cooperative: true, songprint, songprintPhrases, songprintFable,
            });
            whole.catch(() => {});
            const restored = await early;
            if (restored) {
              cancelAnalysis();
              return restored;
            }
            return whole;
          });
        }
      }
    } finally {
      if (!fullAnalysis) signal.removeEventListener('abort', cancelAnalysis);
      loadShow?.stop(loadShowSession);
    }
    if (isStale()) return;
    data.songVisualization = songVisualization;
    data.songprintLandscapeEnabled = songprintLandscapeEnabled;
    data.songprintAtmosphere = songprintAtmosphere;
    data.sourceTrack = normalizeSourceMetadata(sourceMetadata);
    data.lyricIdentity = await identityReady;
    if (isStale()) return;
    data.sourceFileName = selectedFiles[0].name || 'song';
    data.sourceSha256 = isStemDrop ? null : decoded[0].sourceSha256;
    data.lyricSession = { generation: myGen, admissions: [] };
    data.lyricSections = null;
    data.syncedLyrics = null;
    data.audioOverview = buildAudioOverview(audioBuffer);
    const opened = data;
    preparedData = data;
    // The whole analysis lands on the song (and freezes its identity), then
    // the provisional look is handed off. The cache is written once the
    // analysis is in; exports wait for the hand-off too, so they never render
    // a provisional look.
    let handoff = null;
    const adopted = fullAnalysis
      ? fullAnalysis.then((full) => {
        if (!canUpdatePrepared()) return null;
        upgradeRidgeMusicSession(opened, full,
          running && sim && lastTimelineData === opened && !bulkExportArmed ? sim.heardTimeMs : null,
          `load-${myGen}:final`);
        adoptAudioSessionAnalysis(opened, full);
        if (songprintAtmosphere && running && sim && lastTimelineData === opened && !bulkExportArmed)
          opened.songprintWeatherAdmittedMs = Math.max(0, sim.heardTimeMs ?? audioEngine?.nowMs ?? 0);
        handoff = adoptWholeSongIdentity(opened);
        return opened;
      }).catch((err) => {
        if (!canUpdatePrepared()) return null;
        // The opening stands: the song plays on what it has.
        if (err?.name !== 'AbortError') {
          if (opened.opening) opened.opening.failed = true;
          console.warn('[analysis] whole-song pass failed; keeping the opening', err);
        }
        return null;
      }).finally(() => signal.removeEventListener('abort', cancelAnalysis))
      : null;
    const wholeSong = adopted
      ? adopted.then((result) => Promise.resolve(handoff)
        .catch((err) => console.error('[identity] whole-song hand-off failed', err)).then(() => result))
        .finally(() => { if (fullAnalysisPending === wholeSong) fullAnalysisPending = null; })
      : null;
    fullAnalysisPending = wholeSong;
    // Lyrics no longer hold up the world picker: the lookup is network work
    // with no fixed length, and the picker is where the player spends the
    // next few seconds anyway. It lands on the song's data when it resolves;
    // starting a world waits for it only briefly (confirmWorld).
    //
    // Remember this analysis for next time. Stored after identity resolves so
    // the bundle carries the artist/title it was matched to. Not awaited: the
    // show must not wait on a disk write, and a failed one costs only a
    // re-analysis later. Lyrics are deliberately NOT in the bundle -- they
    // are fetched per play and the preference can change between plays.
    const lyricsReady = lyricsPromise.then((result) => {
      if (!adoptAudioSessionLyrics(data, result, {
        canUpdatePrepared, generation: myGen, lyricsDisabled, sim, activeData: lastTimelineData,
      })) return null;
      const lyricIdentity = result.identity;
      // Cached once the whole song is in (the key may only be known then,
      // too): an opening would be restored next time as if it were the song.
      Promise.resolve(adopted).then(() => {
        if (!canUpdatePrepared() || !cacheKey || data.fromBundle || data.opening) return null;
        // Retry a transient Songprint worker failure the next time the recording opens.
        if (!hasRequestedPrint(data)) return null;
        return putBundle(cacheKey, packBundle(data, {
          fingerprint, name: selectedFiles[0].name || '', identity: lyricIdentity,
        }));
      }).catch((err) => console.warn('[analysis] could not cache bundle', err));
      return null;
    }).catch((err) => console.warn('[lyrics] lookup failed; continuing without', err))
      .finally(() => { lyricsReady.settled = true; });
    if (auditionHeadingEl) auditionHeadingEl.textContent = 'PULLING THE RECORDING APART';
    auditionPanelEl?.classList.add('hidden');
    lyricsRowEl?.classList.add('hidden');

    if (data.freeTime) {
      // A handled mode switch, not a warning -- free-time/kick-reactive
      // jumps are a normal, fully-supported fallback for rubato tracks.
      console.info(`Low tempo confidence (${data.confidence.toFixed(2)}) — switching to free-time, kick-reactive jumps.`);
    }
    if (data.stems && DEV_MODE) {
      console.info('[casting] stems:', data.stems.map((s) => `${s.name} -> ${s.lane || '(world)'}`).join(', '));
    }
    lastSongName = sessionSongName(data, selectedFiles[0].name);
    lastAudioBuffer = audioBuffer;
    loadAudioFiles._preparedData = data;
    onPrepared?.();
    offerWorldsThenStart(data, { playBuffer: audioBuffer, lyricsReady,
      recordingSettings: selectionExportSettings.get(selection), ...playbackOptions,
      localTrack: selection.source === 'library' && musicLibrary.root === libraryRoot ? localTrack : null });
    return true;
  } catch (err) {
    if (isStale() || err?.name === 'AbortError') return;
    console.error('[audio load failed]', err);
    auditionPanelEl?.classList.add('hidden');
    lyricsRowEl?.classList.add('hidden');
    hudEl.classList.add('hidden');
    loaderEl.classList.remove('hidden');
    showErrorBanner('Could not load audio file: ' + (err?.message || err));
    return false;
  }
}

function handleFile(file) {
  if (!file) return;
  handleFiles([file]);
}

/** One file plays as itself. Several files dropped together are stems of one
 *  song (their filenames cast the characters). The built-in sample is a
 *  second door into the same chooser. */
function handleFiles(files, { selection = null, sourceMetadata = null, localTrack = null, onPrepared = null, playbackOptions = null } = {}) {
  selection ||= beginAudioSelection('local');
  if (!audioSelections.isCurrent(selection)) return;
  // Whatever this is, it is the source the player chose most recently, so
  // an in-flight URL fetch must not be allowed to land afterwards and take
  // the playback back. The URL path releases its own operation before
  // calling in here, so this never cancels the load that invoked it.
  cancelUrlLoad();
  let list;
  try {
    list = validateAudioFiles(files, AUDIO_LOAD_LIMITS);
  } catch (err) {
    showErrorBanner(err?.message || 'The selected audio cannot be loaded.');
    return;
  }
  if (!list.length) return;
  pendingWorldStart = null;
  showProgress('Reading file…');
  return loadAudioFiles(list, { selection, sourceMetadata, localTrack, onPrepared, playbackOptions });
}

fileInputEl?.addEventListener('change', (e) => {
  if (e.target.files.length) handleFiles(e.target.files);
  // Same-file re-upload doesn't fire `change` unless we clear the value.
  e.target.value = '';
});

// --- Browsers with no file chooser ---------------------------------------
//
// An `<input type="file">` only opens a chooser if the browser implements
// one. An Android WebView delegates that to its host app via
// `WebChromeClient.onShowFileChooser()`, and an app that never overrides it
// gets no chooser at all -- the click then leaves the hidden input focused
// and Android raises the soft keyboard, which is how this reaches a player:
// "the upload button just opens the keyboard". Fermata's browser is one
// such app. Nothing this page serves can add a chooser there, so instead
// the dead click is detected once, suppressed from then on, and the URL
// loader below is offered in its place. See src/ui/FileChooserProbe.js.
// Earlier releases shared a verdict with directory selection. Probe ordinary
// files once under their own key so a failed folder chooser cannot block them.
const fileChooser = new FileChooserSupport({ storageKey: 'smw:fileChooser:files' });

/** Every route to the picker goes through here, so a browser with no
 *  chooser reveals the alternative instead of raising a keyboard. */
function openFilePicker(input = fileInputEl) {
  return fileChooser.open(input, () => revealUrlLoad(
    `This browser has no file chooser, so "Browse files" cannot open one.${
      fileChooser.looksLikeWebView
        ? ' That is a limit of the app you are browsing in, not of this page.'
        : ''
    } Load a song by address instead.`,
  ));
}

/** How many song rows are built at once; the rest arrive on request. */
const URL_LISTING_BATCH_ROWS = 500;
let urlLoadAbort = null;
let urlLoadListenersBound = false;

/**
 * Shows the URL panel, with `why` explaining an unasked-for appearance.
 *
 * `focus` is deliberately NOT the default. Focusing a text field raises the
 * soft keyboard -- the very thing the player just complained about -- so a
 * panel that appears because the chooser turned out to be missing stays
 * unfocused, and only a panel the player opened on purpose takes focus.
 */
function revealUrlLoad(why = '', { focus = false } = {}) {
  if (!urlLoadEl) return;
  urlLoadEl.classList.remove('hidden');
  if (urlLoadWhyEl) urlLoadWhyEl.textContent = why;
  bindUrlLoad();
  // Scrolling it into view matters on a head unit, where the panel can open
  // below the fold and look as if nothing happened.
  try { urlLoadEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch { /* older WebView */ }
  if (focus) urlLoadInputEl?.focus();
}

function setUrlLoadStatus(text, isError = false) {
  if (!urlLoadStatusEl) return;
  urlLoadStatusEl.textContent = text || '';
  urlLoadStatusEl.classList.toggle('isError', Boolean(isError) && Boolean(text));
}

function setUrlLoadBusy(busy) {
  if (urlLoadBtnEl) urlLoadBtnEl.disabled = busy;
}

function clearUrlLoadListing() {
  if (urlLoadListEl) {
    urlLoadListEl.replaceChildren();
    urlLoadListEl.classList.add('hidden');
  }
  if (urlLoadCrumbEl) {
    urlLoadCrumbEl.textContent = '';
    urlLoadCrumbEl.classList.add('hidden');
  }
}

/** Renders one folder's worth of entries. Everything is built with
 *  createElement/textContent -- the listing comes off a server the player
 *  named, so its names are text to display, never markup to parse. */
function renderUrlListing({ entries = [], folders = [], url = '' }) {
  if (!urlLoadListEl) return;
  urlLoadListEl.replaceChildren();

  if (urlLoadCrumbEl) {
    urlLoadCrumbEl.replaceChildren();
    // Browsing does not touch history, so the browser's Back leaves the
    // page rather than returning to the previous folder. Without an
    // in-page way up, one wrong tap on a car screen means retyping the
    // address by hand.
    const parent = parentListingUrl(url);
    if (parent) {
      const up = document.createElement('button');
      up.type = 'button';
      up.className = 'urlLoadUp';
      up.textContent = '\u2191 Up a folder';
      up.addEventListener('pointerdown', unlockAudio, { passive: true });
      up.addEventListener('click', () => openUrlTarget(parent));
      urlLoadCrumbEl.append(up);
    }
    const path = document.createElement('span');
    path.className = 'urlLoadCrumbPath';
    path.textContent = decodeUrlPathForDisplay(url);
    urlLoadCrumbEl.append(path);
    urlLoadCrumbEl.classList.remove('hidden');
  }

  /** One tappable row. Built with createElement/textContent throughout --
   *  the names come off a server the player named, so they are text to
   *  display, never markup to parse. */
  const appendEntry = (row) => {
    const li = document.createElement('li');
    li.className = 'urlLoadItem';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'urlLoadEntry';
    btn.dataset.kind = row.kind;
    const icon = document.createElement('span');
    icon.className = 'urlLoadEntryIcon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = row.kind === 'folder' ? '\u25b8' : '\u266a';
    const name = document.createElement('span');
    name.className = 'urlLoadEntryName';
    name.textContent = row.name;
    btn.append(icon, name);
    // A folder navigates; a song loads. The AudioContext is unlocked on the
    // pointer-down that starts either, because the fetch that follows is not
    // itself a user activation and bootAudio() would be refused after it.
    btn.addEventListener('pointerdown', unlockAudio, { passive: true });
    btn.addEventListener('click', () => {
      // Also here, not only on pointerdown: Enter/Space on a focused button
      // fires click alone, and that click is the only gesture available.
      unlockAudio();
      if (row.kind === 'folder') openUrlTarget(row.url);
      else loadUrlAudio(row.url, row.name);
    });
    li.append(btn);
    urlLoadListEl.append(li);
  };

  // Folders first -- they are navigation, and the natural order to scan --
  // then songs, all of it through ONE batched list.
  //
  // Batching is not a limit: building thousands of buttons at once is
  // seconds of frozen UI on a head unit, so rows arrive a batch at a time
  // with a "Show more" button after them. Nothing is ever dropped, which
  // matters for both kinds and for different reasons: a hidden song in a
  // FLAT folder has no subfolder to reach it through, and a hidden folder
  // has nothing at all. An artist root with thousands of subfolders costs
  // exactly as much to render as a flat album with thousands of tracks, so
  // both are paced the same way.
  const rows = [
    ...folders.map((folder) => ({ ...folder, kind: 'folder' })),
    ...entries.map((entry) => ({ ...entry, kind: 'file' })),
  ];

  let shownRows = 0;
  const showMoreRow = document.createElement('li');
  showMoreRow.className = 'urlLoadItem urlLoadMoreRow';
  const showMoreBtn = document.createElement('button');
  showMoreBtn.type = 'button';
  showMoreBtn.className = 'urlLoadMore';
  showMoreRow.append(showMoreBtn);

  const showNextBatch = () => {
    showMoreRow.remove();
    const next = rows.slice(shownRows, shownRows + URL_LISTING_BATCH_ROWS);
    for (const row of next) appendEntry(row);
    shownRows += next.length;
    const remaining = rows.length - shownRows;
    if (remaining > 0) {
      showMoreBtn.textContent = `Show ${Math.min(remaining, URL_LISTING_BATCH_ROWS)} more`
        + ` (${remaining} left)`;
      urlLoadListEl.append(showMoreRow);
    }
  };
  showMoreBtn.addEventListener('click', showNextBatch);
  showNextBatch();

  urlLoadListEl.classList.toggle('hidden', entries.length === 0 && folders.length === 0);
}

/** The folder above `url`, or null at the server root. Derived from the
 *  path rather than from a link in the listing, because an HTML index's own
 *  parent link is filtered out as a non-descendant and the JSON listing has
 *  no parent entry at all. */
function parentListingUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const segments = parsed.pathname.split('/').filter(Boolean);
  if (!segments.length) return null; // already at the root
  segments.pop();
  parsed.pathname = segments.length ? `/${segments.join('/')}/` : '/';
  parsed.search = '';
  parsed.hash = '';
  return parsed.href;
}

/** A URL is unreadable on a car screen with its escapes intact. */
function decodeUrlPathForDisplay(url) {
  try {
    const parsed = new URL(url);
    return decodeURIComponent(parsed.pathname) || '/';
  } catch {
    return String(url || '');
  }
}

/** Abandons any URL fetch still in flight. Called whenever a DIFFERENT
 *  source claims playback: otherwise a download started earlier lands
 *  later, calls handleFiles(), claims a newer load generation and replaces
 *  the file the player just dropped or picked. */
function cancelUrlLoad() {
  if (!urlLoadAbort) return;
  urlLoadAbort.abort();
  urlLoadAbort = null;
  setUrlLoadBusy(false);
}

/** Starts a fresh URL operation, superseding any still in flight. */
function beginUrlLoadOperation() {
  const selection = beginAudioSelection('url');
  urlLoadAbort?.abort();
  urlLoadAbort = new AbortController();
  setUrlLoadBusy(true);
  const controller = urlLoadAbort;
  selection.signal.addEventListener('abort', () => controller.abort(), { once: true });
  return { signal: controller.signal, selection };
}

function endUrlLoadOperation(signal) {
  if (urlLoadAbort?.signal === signal) {
    urlLoadAbort = null;
    setUrlLoadBusy(false);
  }
}

/** Opens whatever the address turns out to be: a song, or a folder to browse. */
async function openUrlTarget(raw) {
  const { signal, selection } = beginUrlLoadOperation();
  setUrlLoadStatus('Opening\u2026');
  try {
    const result = await openAudioUrl(raw, { pageUrl: location.href, signal });
    if (signal.aborted || !audioSelections.isCurrent(selection)) return;
    if (result.kind === 'listing') {
      renderUrlListing(result);
      const count = result.entries.length;
      setUrlLoadStatus(count
        ? `${count} song${count === 1 ? '' : 's'} here. Tap one to play it.`
        : 'No songs in this folder \u2014 open a subfolder.');
      if (urlLoadInputEl) urlLoadInputEl.value = result.url;
      return;
    }
    clearUrlLoadListing();
    setUrlLoadStatus('');
    endUrlLoadOperation(signal); // release before handing off, see cancelUrlLoad
    handleFiles([result.file], { selection });
  } catch (err) {
    if (signal.aborted) return;
    setUrlLoadStatus(
      err instanceof UrlAudioError ? err.message : `Could not open that URL: ${err?.message || err}`,
      true,
    );
  } finally {
    endUrlLoadOperation(signal);
  }
}

/** Loads one song picked out of a listing.
 *
 *  The URL is re-validated even though it came from a listing we just
 *  fetched: a listing is free to contain absolute links, and an HTML index
 *  usually does. A server started with MUSIC_HOST set advertises its LAN
 *  address, so a folder on loopback can list songs on http://192.168.x.x --
 *  which the browser blocks as mixed content. Without this check the browse
 *  succeeds and every song click then fails as an unreachable-server/CORS
 *  error, which points at entirely the wrong thing. */
async function loadUrlAudio(url, name = '') {
  // Supersede first, validate second. Returning before beginUrlLoadOperation()
  // left an earlier download running: the rejection message appeared, then
  // the old request finished, cleared it, and started playing a song the
  // player had already moved on from. openUrlTarget() has always claimed
  // the operation up front for the same reason.
  const { signal, selection } = beginUrlLoadOperation();
  const verdict = classifyUrl(url, location.href);
  if (!verdict.ok) {
    setUrlLoadStatus(verdict.message, true);
    endUrlLoadOperation(signal);
    return;
  }
  setUrlLoadStatus(`Fetching ${name || decodeUrlPathForDisplay(url)}\u2026`);
  try {
    const file = await fetchAudioAsFile(verdict.url, { signal, name });
    if (signal.aborted) return;
    setUrlLoadStatus('');
    endUrlLoadOperation(signal); // release before handing off, see cancelUrlLoad
    handleFiles([file], { selection });
  } catch (err) {
    if (signal.aborted) return;
    setUrlLoadStatus(
      err instanceof UrlAudioError ? err.message : `Could not load that song: ${err?.message || err}`,
      true,
    );
  } finally {
    endUrlLoadOperation(signal);
  }
}

function bindUrlLoad() {
  if (urlLoadListenersBound || !urlLoadFormEl) return;
  urlLoadListenersBound = true;
  urlLoadFormEl.addEventListener('submit', (e) => {
    e.preventDefault();
    // Enter, or the mobile keyboard's Go key, fires no pointerdown -- so
    // without this the fetch starts with no unlock and the AudioContext can
    // refuse to resume by the time the bytes arrive, even though tapping
    // Open works. The unlock must happen synchronously inside the gesture.
    unlockAudio();
    openUrlTarget(urlLoadInputEl?.value || '');
  });
  urlLoadFormEl.addEventListener('pointerdown', unlockAudio, { passive: true });
}

// The visible button, which is what a player actually taps. It used to be
// a <label> wrapping #fileInput, and a label natively activates its nested
// input -- so the click reached the input directly, bypassed this function,
// and kept producing the dead click and the phantom keyboard on every tap
// without ever recording a verdict. It is a real <button> now.
browseBtnEl?.addEventListener('click', () => {
  // Enter/Space on a focused button fires click with no pointerdown, so the
  // pointerdown listener below covers touch and mouse only. Without this the
  // chooser opens un-unlocked and the later `change` handler -- which is not
  // a user activation -- can fail with "Audio is blocked."
  unlockAudio();
  openFilePicker();
});
browseBtnEl?.addEventListener('pointerdown', unlockAudio, { passive: true });

urlLoadOpenBtnEl?.addEventListener('click', () => revealUrlLoad('', { focus: true }));

// A browser already known to have no chooser shows the alternative up
// front, rather than making the player tap a dead button to find out again.
if (fileChooser.isAbsent) {
  revealUrlLoad('This browser has no file chooser, so files cannot be browsed'
    + ' from this page. Load a song by address instead.');
}
/** Authored sample (Proof) so a visitor can see Landscape without a file. */
// The sample is deterministic (DemoSong is seeded), so its audio is rendered
// once and every later click replays the same buffer.
let demoSampleBuffer = null;
const demoSongprints = new Map();

async function startDemoSample() {
  const selection = beginAudioSelection('sample');
  cancelUrlLoad(); // the sample is a choice too, and outranks an older fetch
  try {
    await bootAudio();
  } catch (err) {
    showErrorBanner(err?.message || 'Audio is blocked. Click the page, then try again.');
    return;
  }
  if (!audioSelections.isCurrent(selection)) return;
  const song = buildDemoSong();
  const songprintLandscapeEnabled = settings.get('songprintLandscape') === 'on';
  const songprintAtmosphere = settings.get('songprintAtmosphere') === true;
  const songVisualization = settings.get('songVisualization');
  const fable = songVisualization === 'songprint2d';
  if (!demoSampleBuffer) {
    // Rendering ~96 s of PCM holds the main thread for about half a second:
    // say so, and let that paint before the render starts.
    showProgress('Preparing the sample…');
    await nextAnimationFrame();
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (!audioSelections.isCurrent(selection)) return;
    try { demoSampleBuffer = renderDemoSongToAudioBuffer(audioEngine.ctx, song); }
    catch (err) {
      console.error('[sample]', err);
      progressEl.classList.add('hidden');
      showErrorBanner('The sample could not be prepared.');
      return;
    }
  }
  // Rendered to a buffer, so the sample plays exactly like a recording.
  const playBuffer = demoSampleBuffer;
  const phrases = songprintLandscapeEnabled || songprintAtmosphere;
  const printKey = (fable ? 2 : 0) + (phrases ? 1 : 0);
  if (printKey && !demoSongprints.has(printKey)) {
    showProgress('Analysing the sample…');
    try {
      const print = await analyzeSongprintOffThread(playBuffer, { signal: selection.signal, phrases, fable });
      if (print !== undefined && audioSelections.isCurrent(selection)) demoSongprints.set(printKey, print);
    } catch (err) {
      if (err?.name !== 'AbortError') console.warn('[sample] Songprint analysis failed', err);
    }
    if (!audioSelections.isCurrent(selection)) return;
  }
  lastAudioBuffer = playBuffer;
  lastSongName = 'Proof';
  const energyCurves = synthesizeEnergyCurves(song.timeline, song.durationMs);
  const barMs = (60000 / song.bpm) * 4;
  const boundariesMs = song.sections.map((s) => s.bar0 * barMs);
  boundariesMs.push(song.durationMs);
  offerWorldsThenStart({
    title: song.title,
    songprintLandscapeEnabled,
    songprintAtmosphere,
    songVisualization,
    ...(printKey ? { songprint: demoSongprints.get(printKey) ?? null } : {}),
    bpm: song.bpm,
    // Proof's PCM is rendered from this exact bar grid. The sweep can use
    // its authored beat and phase without running a tempo estimator.
    ...(fable ? { confidence: 1, phaseConfidence: 1 } : {}),
    durationMs: song.durationMs,
    timeline: song.timeline,
    barGrid: song.barGrid,
    energyCurves,
    conductor: song.conductor,
    structure: {
      labels: song.sections.map((s) => s.id),
      boundariesMs,
      confidence: 1,
    },
  }, { playBuffer, recordingSettings: selectionExportSettings.get(selection) });
}
demoBtnEl?.addEventListener('click', (e) => {
  e.stopPropagation();
  startDemoSample().catch((err) => {
    console.error('[sample]', err);
    showErrorBanner('The sample could not start.');
  });
});

// Unlock the AudioContext on the gesture that opens the picker, not on
// the later `change` event -- browsers often don't treat file-picker
// confirmation as a user activation, so bootAudio() on change used to
// throw "Audio is blocked" and the drop looked like it did nothing.
function unlockAudio() { bootAudio().catch(() => {}); }
dropzoneEl?.addEventListener('pointerdown', unlockAudio, { passive: true });

// Dropzone-local visual feedback only (pre-game loader screen) — the actual
// file handling lives in the window-level listeners below so a drop lands
// the same way whether it's on the dropzone, mid-song, or anywhere else on
// the page.
['dragenter', 'dragover'].forEach((ev) => dropzoneEl.addEventListener(ev, (e) => {
  e.preventDefault();
  dropzoneEl.classList.add('drag');
}));
['dragleave', 'drop'].forEach((ev) => dropzoneEl.addEventListener(ev, (e) => {
  e.preventDefault();
  dropzoneEl.classList.remove('drag');
}));
dropzoneEl.addEventListener('click', () => openFilePicker());
// #dropzone is role="button" tabindex="0", but browsers don't synthesize a
// click from Enter/Space on a plain div the way they do for a real
// <button> -- without this the game's primary call-to-action isn't
// keyboard-operable at all, and the keypress instead fell through to
// beatTap() (the F/J calibration handler) once the loader is showing.
dropzoneEl.addEventListener('keydown', (e) => {
  if (e.target !== dropzoneEl) return; // nested sample/upload controls own their keys
  if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
  e.preventDefault(); // Space must not also scroll the page
  openFilePicker();
});

// --- Global drag-and-drop: works at ANY time, not just from the initial
// loader screen. Dropping a different audio file mid-song tears down
// the current one (stopTimeline, via startTimeline/
// loadAudioFile) and auto-plays the new one immediately. dragDepth tracks
// nested dragenter/dragleave pairs (they fire on every element the pointer
// crosses) so the overlay doesn't flicker off while still dragging over a
// child element.
let dragDepth = 0;
function isLoaderVisible() { return !loaderEl.classList.contains('hidden'); }
window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragDepth++;
  // The loader's own dropzone already gives drag feedback pre-game; the
  // overlay is only for "you can drop a new file right now" mid-song.
  if (dragOverlayEl && !isLoaderVisible()) dragOverlayEl.classList.add('visible');
});
window.addEventListener('dragover', (e) => e.preventDefault()); // required to allow drop
window.addEventListener('dragleave', (e) => {
  e.preventDefault();
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0 && dragOverlayEl) dragOverlayEl.classList.remove('visible');
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  if (dragOverlayEl) dragOverlayEl.classList.remove('visible');
  const files = e.dataTransfer?.files;
  if (files && files.length) handleFiles(files);
});

// --- Display settings ---
// Reuse the same real controls during playback; closing restores their title home.
const displayDialog = document.getElementById('displaySettingsDialog');
const titleSettings = document.getElementById('titleSettings');
const settingsHome = titleSettings?.parentElement;
document.getElementById('displaySettingsBtn')?.addEventListener('click', () => {
  document.getElementById('displaySettingsBody').append(titleSettings);
  titleSettings.open = true;
  settingsPanel.sync();
  displayDialog.showModal();
});
document.getElementById('displaySettingsClose')?.addEventListener('click', () => displayDialog.close());
displayDialog?.addEventListener('close', () => settingsHome.append(titleSettings));
/** The graphics report's performance block: the governor's record, the
 *  frame rates, the last frame's synchronous waits, and what the Range is
 *  drawing. Read on demand; nothing here runs per frame. */
function performanceSnapshot() {
  if (!perfGovernor) return null;
  const scene = rangePresentation?.scene, snap = rangePresentation?.snapshot?.() ?? null;
  const viewId = snap?.viewId ?? null, prepared = viewId ? scene?.prepared?.get(viewId) : null;
  const stats = prepared?.stats ?? null;
  const manifest = prepared?.manifest;
  return {
    governor: perfGovernor.record, capFps: playbackFps(),
    recordScope: 'scene', scene: sceneIdentitySnapshot(),
    previousScenes: structuredClone(previousScenePerformance), previousScenesOmitted: omittedScenePerformance,
    presentedFps: Number.isFinite(presentedFps.fps) ? Math.round(presentedFps.fps * 10) / 10 : null,
    callbackFps: Number.isFinite(fpsEma) ? Math.round(fpsEma * 10) / 10 : null,
    lastFrame: lastFrameTiming ? { ...lastFrameTiming } : null,
    lastFrameSyncWaitMs: lastSyncWaits(),
    view: viewId == null ? null : { viewId, songRange: viewId.startsWith('song-range-'),
      tiles: manifest?.tiles?.length ?? null, triangles: stats?.drawnTriangles ?? stats?.triangles ?? null, trees: stats?.trees ?? null,
      ...(manifest?.hydrology?.riverFlow === INLAND_RIVER_FLOW ? { inlandRivers: true } : {}) },
    mirror: scene ? !!(scene.mirrors?.A || scene.mirrors?.B) : null, backdrop: scene ? !!scene.backdrop : null,
  };
}

/** Preserve measurements before a seek or full-analysis rebuild replaces
 * the governor. Records stay per scene; a new load starts a new history. */
function retainPerformanceScene() {
  if (performanceHistoryGeneration !== loadGen) {
    performanceHistoryGeneration = loadGen;
    previousScenePerformance = [];
    omittedScenePerformance = 0;
    return;
  }
  if (!perfGovernor || !sim) return;
  const governor = perfGovernor.record;
  if (!(governor.wholeRun.periodMs.count > 0)) return;
  previousScenePerformance.push({ scene: structuredClone(sceneIdentitySnapshot()), endedAtMs: performance.now(), governor });
  // Never evict the original measured startup. Keep the latest seven
  // rebuilds after it, with omitted middle scenes explicitly counted.
  if (previousScenePerformance.length > 8) {
    previousScenePerformance.splice(1, 1);
    omittedScenePerformance++;
  }
}

/** Pin evidence before loading, so even the first prepared frame uses the
 * requested rung. Keep the preference outside the per-scene governor. */
function setFixtureLevel(level) {
  if (level !== null && (!Number.isInteger(level) || level < 0 || level > PERF_MAX_LEVEL)) {
    throw new RangeError(`fixture quality must be an integer 0..${PERF_MAX_LEVEL}, got ${level}`);
  }
  perfGovernor?.setFixtureLevel(level);
  fixturePerfLevel = level;
  if (perfGovernor) fitCanvas();
  return fixturePerfLevel;
}

/** The loaded timeline upgrades in place before its simulation is rebuilt.
 * Read analysis stage from the simulation that actually draws the picture. */
function sceneIdentitySnapshot() {
  if (!sim) return null;
  const landscape = sim.biomes?.rangePresentation, scene = landscape?.scene;
  const active = landscape?.active && landscape.runtimeState === 'ready' && scene && !scene.contextLost;
  const viewId = active ? landscape.viewId ?? null : null;
  const incomingViewId = active ? landscape.incomingViewId ?? null : null;
  return {
    generation: sceneGeneration, sceneEpoch, sceneStartMs, startedAtMs: sceneStartedAtMs,
    analysisStage: sim.analysisOpening ? 'opening' : 'full',
    analyzedMs: sim.analysisOpening?.analyzedMs ?? null,
    songSeed: sim.songSeed, worldId: sim.worldId,
    ridgeStateKey: lastTimelineData?.ridgeMusicSession?.stateKey ?? null,
    sourceTrack: lastTimelineData?.sourceTrack || null,
    viewId, stageKey: viewId ? scene.prepared?.get(viewId)?.view?.songRange?.key ?? null : null,
    incomingViewId, incomingStageKey: incomingViewId ? scene.prepared?.get(incomingViewId)?.view?.songRange?.key ?? null : null,
  };
}

document.getElementById('copyGraphicsReport')?.addEventListener('click', async () => {
  const output = document.getElementById('graphicsReport');
  const status = document.getElementById('graphicsReportStatus');
  const pilot = renderer?.voxelRange;
  const text = JSON.stringify(graphicsReport({
    range: rangePresentation?.snapshot(), voxelRange: pilot?.status, profile: displayPrefs,
    presentation: renderer?.diagnostics || titlePresentation?.diagnostics, canvas,
    gl: pilot?.gl ?? rangePresentation?.scene?.renderer?.getContext(),
    performance: performanceSnapshot(),
  }), null, 2);
  output.hidden = false; output.value = text;
  try {
    await navigator.clipboard.writeText(text);
    status.textContent = 'Copied. Paste this report when reporting a graphics problem.';
  } catch {
    output.focus(); output.select();
    status.textContent = 'Select and copy the report below.';
  }
});

// --- Track visibility wiring ---

/** The governor's work signal: the callback's duration minus the time it
 *  spent waiting for the GPU inside synchronous calls (SyncWaits.js). The
 *  GPU's own time still reaches the governor through the frame period. */
function callbackWorkMs(workMs, syncWaitMs) {
  if (!Number.isFinite(workMs)) return workMs;
  return Number.isFinite(syncWaitMs) ? Math.max(0, workMs - syncWaitMs) : workMs;
}

function frame(tRaf) {
  if (!running) return;
  if (tRaf - cameraStudioStatusAt > 500) { cameraStudioStatusAt = tRaf; syncCameraStudio(); }
  if (paused || playbackPreparing) { lastRenderedWorkMs = null; lastRenderedSyncWaitMs = null; rafHandle = requestAnimationFrame(frame); return; }
  const workStartMs = performance.now();
  const rafDeltaMs = lastRafMs === null ? null : tRaf - lastRafMs;
  const previousWorkMs = lastRenderedWorkMs, previousSyncWaitMs = lastRenderedSyncWaitMs;
  lastRenderedWorkMs = null; lastRenderedSyncWaitMs = null;
  resetSyncWaits();
  if (lastRafMs !== null) {
    noteFrameGap(rafDeltaMs);
    // A hidden page's frame timing says nothing about how expensive the
    // scene is. Chrome stops rAF outright for a hidden tab, but an embedded
    // WebView may instead throttle it to about 1Hz -- and a run of 1000ms
    // "frames" is exactly the shape the severity escalation is built to
    // believe, so it would shed rung after rung while nothing was being
    // drawn at all, and hand the player back a degraded show on return.
    if (!document.hidden) perfGovernor.sample(rafDeltaMs, tRaf, { capFps: playbackFps(), workMs: callbackWorkMs(previousWorkMs, previousSyncWaitMs), syncWaitMs: previousSyncWaitMs });
    // Compared with the rung the stage was sized for, not the previous
    // frame's: a General quality change between frames moves the level
    // too, and the output resolution follows the level.
    if (perfGovernor.level !== fittedPerfLevel) fitCanvas();
    fpsEma = emaFps(fpsEma, rafDeltaMs);
    if (fpsHudVisible && fpsHudEl) {
      fpsHudEl.textContent = `${Math.round(presentedFps.fps)} presented fps  ·  ${Math.round(fpsEma)} callback fps  ·  perf ${perfGovernor.level}/${PERF_MAX_LEVEL}`;
    }
  }
  lastRafMs = tRaf;
  hudIdleTick(tRaf);
  keepAwake.tick(tRaf);
  const nowMs = audioEngine.nowMs;
  // ChoreoClock leg 3: the world is stepped for when this frame will be SEEN,
  // one compositor-plus-scanout hop after it is built, so `simTime` and
  // `lastNowMs` both live in led time. A constant lead shifts the sequence
  // without changing any delta, so the fixed-step accumulator is unaffected.
  const renderNowMs = captureClock.renderNow(nowMs);
  if (sim) sim.visualLeadMs = captureClock.leadMs;

  try {
    const advanced = advanceFixedStepClock({
      nowMs: renderNowMs,
      lastNowMs,
      simTime,
      accumulatorMs: acc,
      stepMs: STEP_MS,
      step: (dtMs, atMs) => sim.step(dtMs, atMs),
    });
    lastNowMs = advanced.lastNowMs;
    simTime = advanced.simTime;
    acc = advanced.accumulatorMs;
  } catch (err) {
    // frame() has no wrapper of its own -- an uncaught throw here would abort
    // BEFORE reaching the requestAnimationFrame() call at the bottom, which
    // freezes the entire game loop forever on the last good paint. The prime
    // step at song start already learned this the hard way (see its own
    // try/catch above); this is the same failure mode on every later frame.
    // Start the next frame from the current audio position; a failed step
    // must not turn into permanent clock drift.
    lastNowMs = renderNowMs;
    simTime = renderNowMs;
    acc = 0;
    if (drawErrors.record(err, tRaf)) {
      console.error(`[sim.step] (occurrence ${drawErrors.worst.count})`, err);
    }
  }

  // Heard history commits even when this callback skips GPU drawing.
  if (!bulkExportArmed) cameraRun?.reach(sim?.heardTimeMs);

  // FPS cap: skip the draw when we're ahead of the target frame period.
  // The sim still steps at full rate so audio sync stays tight; only the
  // GPU-bound draw is throttled.
  if (!playbackCadence.shouldDraw(tRaf, playbackFps())) {
    presentedFps.sample(tRaf, false);
    rafHandle = requestAnimationFrame(frame);
    return;
  }

  if (pendingCaptureOptions && captureClock.captureReady) {
    const presetId = pendingCaptureOptions;
    pendingCaptureOptions = null;
    beginRecorder(presetId);
  }

  const alpha = acc / STEP_MS;
  let presented = false;
  let presentationResult = null;
  try {
    presentationResult = renderer.draw(sim, alpha);
    presented = !!presentationResult?.presented;
    syncCaptionDetails();
    if (!presented) throw new Error(`Presentation failed: ${presentationResult?.reason || 'no completed frame'}`);
  } catch (err) {
    // One bad frame must not kill the whole run (canvas NaN colors used to
    // throw here and leave the world frozen on the last good paint). But it
    // must not be invisible either: this catch hid two effects that threw on
    // every invocation for months, silently dropping the rest of each
    // affected frame with them. Counted always, surfaced in the debug
    // readout, and logged on a log2 cadence so a per-frame throw reports its
    // scale instead of burying the console.
    if (drawErrors.record(err, tRaf)) {
      console.error(`[draw] (occurrence ${drawErrors.worst.count})`, err);
    }
  }
  // One Spectrum, the chrome half: sync the HUD CSS custom properties to
  // the live spectral palette. Cache-gated on the quantized shift so the
  // DOM is only touched when the song's key/form actually moves -- never
  // per-frame style thrash.
  if (sim.biomes && typeof sim.biomes.currentHaloColor === 'function') {
    const tonic = sim.biomes.tonic ?? '?';
    const shiftDeg = sim.biomes._spectralShift ? sim.biomes._spectralShift() : 0;
    const blendTo = sim.biomes.currentBlend ? sim.biomes.currentBlend.to : '';
    const sig = `${tonic}|${Math.round(shiftDeg / 3)}|${blendTo}`;
    if (sig !== lastSpecSig) {
      lastSpecSig = sig;
      const halo = sim.biomes.currentHaloColor();
      const tokens = { baseHue: sim.keyDirector ? ((sim.keyDirector.tonic % 12) + 12) % 12 * 30 : 0, halo };
      const vars = cssVarMap(tokens);
      const root = document.documentElement;
      for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
      // The ambient glow rides a coarser gate. Its signature can only move
      // when this one has, so deriving it here costs nothing and keeps both
      // reading the same palette.
      const glowSig = `${tonic}|${Math.round(shiftDeg / GLOW_SHIFT_STEP_DEG)}|${blendTo}`;
      if (glowSig !== lastGlowSig) {
        lastGlowSig = glowSig;
        root.style.setProperty('--glow-gold', vars['--spec-gold']);
        root.style.setProperty('--glow-cool', vars['--spec-cool']);
        root.style.setProperty('--glow-warm', vars['--spec-warm']);
      }
    }
  }

  applyShowAudio();

  // Tap recalibration: drive the count while an (opt-in, 'C'-key-triggered)
  // pass is running. Never blocks the frame, pauses audio, or swallows input.
  if (recalibration.active) {
    // The exact clock the beat-anchored layer is drawn on -- Renderer and
    // every performer evaluate `sim.timeMs - visualLagMs`, and the ring has
    // to pulse in the same frame as the character move for the same kick or
    // the pass measures the gap between them instead of the display. The
    // display lead is already inside simTime and must NOT be taken off
    // again here: doing so put the ring a lead (52ms) behind the visuals it
    // stands in for, and every eye pass banked that as display latency.
    const visualBeatMs = simTime - (sim.visualLagMs || 0);
    const alive = recalibration.update(simTime, {
      beatPeriodMs: sim.beatAnchor.periodMs,
      confidence: sim.beatAnchor.confidence,
      // Matched against the same collapsed onsets the tap is measured
      // against. Pulsing on the raw list would flash twice for a flammed
      // kick while the match resolved to the first of the pair, so a player
      // timing the second flash would have the ornament's gap filed as
      // display latency.
      beatPulse01: recalibration.phase === PHASE_EYE
        ? beatPulse01(
          syncCalibrator.collapsedOnsets(sim.kickTimes, sim.beatAnchor.periodMs),
          visualBeatMs,
        )
        : 0,
    });
    if (!alive) endRecalibration();
  }

  // Debounced profile write: a burst of tapping is one save, not thirty.
  if (grooveSaveDue && tRaf >= grooveSaveAtMs) {
    grooveSaveDue = false;
    grooveSaveAtMs = tRaf + GROOVE_SAVE_DEBOUNCE_MS;
    setStoredGroove(groove);
  }

  // One composite per rendered frame, after the stage is final --
  // visionLoop samples the same canvas here, which is what says so.
  const capture = presented ? renderer?.getCaptureSource() : null;
  presentedFps.sample(tRaf, !!capture);
  if (capture) songRecorder?.captureFrame(capture, { alreadyPaced: true });
  else if (songRecorder?.recording || pendingCaptureOptions) abortRecording('Presentation failed; the recording was discarded.');
  updateRecordReadout(tRaf);
  if (presented) visionLoop.maybeSample(tRaf, simTime);
  debugOverlay.render();

  // Includes simulation, drawing, capture and HUD work from this callback.
  // WebGL submission can finish before the GPU: callback pressure remains
  // the governor's independent signal for missed deadlines.
  const callbackMs = Math.max(0, performance.now() - workStartMs);
  lastRenderedWorkMs = presented && !document.hidden ? callbackMs : null;
  const frameSyncWaitMs = takeSyncWaits();
  lastRenderedSyncWaitMs = lastRenderedWorkMs === null ? null : Math.min(frameSyncWaitMs, lastRenderedWorkMs);
  if (presented) {
    renderedFrames++;
    lastRenderAtMs = tRaf;
    lastFrameTiming = {
      frameId: renderedFrames, rafAtMs: tRaf, rafDeltaMs, sceneEpoch,
      callbackMs, workMs: callbackWorkMs(lastRenderedWorkMs, lastRenderedSyncWaitMs),
      syncWaitMs: Math.min(frameSyncWaitMs, callbackMs),
      presentationId: presentationResult?.frameId ?? null,
      presentationGeneration: presentationResult?.generation ?? null,
    };
  }

  if (isSongComplete(nowMs)) {
    onSongComplete();
    return;
  }

  rafHandle = requestAnimationFrame(frame);
}

function applyShowAudio() {
  // Full exports keep the complete source; live playback retains authored cuts.
  if (fullSongRecording) return;
  // Last impact notes → freeze/shatter: fade music out so the glass break
  // lands in silence (not over a long empty pad after the real ending).
  if (sim.fracture?.justEnteredFinale && !sim.fracture.audioSilenced) {
    sim.fracture.audioSilenced = true;
    audioEngine?.fadeToSilence?.(0.32);
  }

  // Authored cuts: the drop and the apotheosis duck the mix for a beat,
  // the sound half of the same snap the camera/color already get (CutDirector).
  if (sim.cut?.dropJustCut) audioEngine?.duck?.();
  if (sim.cut?.apotheosisJustCut) audioEngine?.duck?.(0.6, 0.04, 0.3);
  // Disaster cuts get the same sound-half treatment as the authored ones
  // above -- a quake strike and a tsunami wall's arrival both duck the mix.
  if (sim.disasters?.justStruck && sim.disasters.struckKind === 'quake') audioEngine?.duck?.(0.7, 0.08, 0.4);
  if (sim.biomes?.tsunamiJustArrived) audioEngine?.duck?.(0.5, 0.05, 0.35);

}

function isSongComplete(nowMs) {
  const durationMs = conductor.durationMs || 0;
  if (fullSongRecording) return durationMs > 0 && nowMs >= durationMs;
  const musicalEnd = sim.fracture?.finale?.musicalEndMs ?? durationMs;
  return (durationMs > 0 && nowMs > Math.max(durationMs, musicalEnd) + 2500 && !sim.fracture.isDone) || sim.fracture.isDone;
}

function formatClock(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function formatDuration(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

/** Build end-of-run stats: measurable song/run facts, no grade or score. */
function buildRunStats(sim) {
  return [
    { label: 'Duration', value: formatDuration(sim.conductor?.durationMs || 0) },
    { label: 'Tempo', value: sim.bpm ? `${Math.round(sim.bpm)} BPM` : '—' },
    { label: 'Sections', value: String(sim.biomes?.sections?.length || 0) },
    { label: 'Stage', value: `${canvas.width}×${canvas.height}`, wide: true },
  ];
}

function renderResultsGrid(stats) {
  if (!resultsGridEl) return;
  resultsGridEl.innerHTML = stats.map((s) => `
    <div class="statCell${s.wide ? ' statWide' : ''}">
      <span class="statLabel">${s.label}</span>
      <span class="statValue">${s.value}</span>
    </div>`).join('');
}

// Pointer is tracked so star-children can notice the user; never moves camera.
// Map client coords through the CSS rect into logical 1280×720 stage space.
//
// Windowed output excludes the contained picture's bars. Fullscreen cover
// instead fills and crops the stage; invert that same mapping so pointer
// anchors stay aligned with the visible scene, including the screen edges.
function clientToStage(e) {
  const rect = canvas.getBoundingClientRect();
  return clientToStageCoords(e.clientX, e.clientY, rect, STAGE_W, STAGE_H, effectivePresentation().scaling);
}

/** The title screen's living backdrop: a slow, seeded starfield + nebula +
 *  a seeded star field and nebula, drawn to the stage
 *  canvas while no song is running. Runs on its own rAF loop so the very
 *  first frame a visitor sees is already a Midio world, not a flat
 *  gradient. Cheap (a few gradient fills + mesh strokes) and stops the
 *  instant a song starts. */
function titleFrame(tRaf) {
  if (running) return;
  if (!titleCadence.shouldDraw(tRaf, 1000 / fpsCapMs)) { titleRafHandle = requestAnimationFrame(titleFrame); return; }
  // Rebuilt whenever the backing store changes size, not just once: the
  // backdrop bakes its star and nebula positions against the dimensions it
  // was constructed with, so one built for a 1920x1080 buffer draws almost
  // entirely off-frame after a switch to 320x180 -- and the control that
  // makes that switch lives on this very screen.
  titlePresentation ??= new PixelPresentation({ canvas, presentation: { ...presentation, cinematicPixel: false }, residency: sharedResidency() });
  titlePresentation.setFrameContext({ worldKind: null });
  const source = titlePresentation.beginFrame();
  if (!source) { titleRafHandle = requestAnimationFrame(titleFrame); return; }
  if (!titleBackdrop || titleBackdrop.width !== source.width || titleBackdrop.height !== source.height) {
    titleBackdrop = new TitleBackdrop({ seed: 1, width: source.width, height: source.height });
  }
  const ctx = source.getContext('2d');
  ctx.clearRect(0, 0, source.width, source.height);
  titleBackdrop.draw(ctx, tRaf / 1000, { pixelPolicy: pixelRenderPolicy(effectivePresentation()) });
  titlePresentation.finishFrame();
  // 8-bit intensive quantizes the title screen too. The song path runs this
  // from Renderer.draw(); doing it here as well means choosing the mode
  // visibly does something on the screen you choose it from, instead of
  // looking inert until a song starts.
  titleRafHandle = requestAnimationFrame(titleFrame);
}

function startTitleBackdrop() {
  titleCadence.reset();
  if (titleRafHandle == null) titleRafHandle = requestAnimationFrame(titleFrame);
}

function stopTitleBackdrop() {
  if (titleRafHandle != null) {
    cancelAnimationFrame(titleRafHandle);
    titleRafHandle = null;
  }
}

// The legacy stage has no player zoom. Range views do: the scroll wheel and
// a two-finger pinch fly the camera toward the pointer (RangeZoomInput.js).
// The pointer is also tracked so the star-children can notice where the
// user is. Client coords are mapped through the canvas rect into the
// 1280x720 stage space the sim draws in.
const rangeZoomInput = attachRangeZoomInput(canvas, {
  camera: rangeUserCamera,
  enabled: () => !!(running && sim?.userCameraEnabled && !rangePresentation?.tourMode && !rangePresentation?.cameraTourActive),
  toStage: (e) => clientToStage(e),
  stageW: STAGE_W, stageH: STAGE_H,
});
canvas.addEventListener('pointermove', (e) => {
  if (!running || !sim || !sim.setPointer) return;
  const p = clientToStage(e);
  if (!p) return;
  sim.setPointer(p.x, p.y);
});

// The identity's terrain normally loads well inside the first wait. Past it,
// the running show is rebuilt on the whole analysis (keeping the provisional
// look) so it does not play on the opening's 15 s of notes; past the second,
// the identity is committed on the bundled stand-in terrain, the same one a
// start that misses BIOME_WAIT_MS gets, so exports are never held hostage.
const IDENTITY_TERRAIN_WAIT_MS = BIOME_WAIT_MS;
const IDENTITY_TERRAIN_GIVE_UP_MS = 30000;
// A composed range gets most of that second wait; the catalog terrain falls
// back inside it.
const IDENTITY_SONG_RANGE_WAIT_MS = 20000;
const LATE = Symbol('late');

/**
 * The whole-song analysis has landed on a song that started on its opening
 * (OpeningAnalysis.js), and with it the song's identity (WholeSongIdentity.js).
 * Hand the provisional look off to it:
 * - still waiting to start (the terrain race, or confirmWorld's lyrics wait):
 *   start over on the identity (startConfirmedWorld for the lyrics wait);
 * - playing, paused or on the Complete screen: prepare the identity's
 *   terrain while the provisional look plays on, then commit it -- the
 *   tailored world, the seed, the library record -- and, if the song is
 *   playing, rebuild once at the moment the music has reached, on the whole
 *   analysis and the identity together. Nothing carries over from the
 *   provisional scene (chapter plan, camera run, landscape history), so the
 *   rebuilt scene is what the song draws from any start at that moment.
 * Returns the hand-off's promise, settled once it has committed or been
 * superseded.
 */
function adoptWholeSongIdentity(data) {
  const identity = data?.songIdentity;
  if (!identity || data.opening) return null;
  const pending = pendingWorldStart;
  if (pending?.data === data) {
    if (pending.provisional) offerWorldsThenStart(data, withoutRecording(pending.extra));
    return null;
  }
  // confirmWorld has taken the provisional start and waits on lyrics: it
  // starts over on the identity (startConfirmedWorld).
  if (lastTimelineData !== data) return null;
  // The provisional scene is still being prepared and no music has played:
  // start over on the identity rather than reveal a look about to change.
  if (provisionalStillPreparing(data)) {
    const extra = withoutRecording(lastStartExtra);
    delete extra.songSeed;
    delete extra.startAtMs;
    stopTimeline();
    offerWorldsThenStart(data, extra);
    return null;
  }
  if (data.songVisualization === 'songprint2d') {
    commitWholeSongIdentity(data, identity);
    return null;
  }
  data.identityPending = true;
  const token = data.terrainToken = {};
  const current = () => lastTimelineData === data && data.terrainToken === token;
  const { seed, songProfile: profile } = identity;
  const signature = dualSummitsSelection({ durationMs: data.durationMs, sourceSha256: data.sourceSha256 });
  const terrain = prepareSongTerrain(profile, seed, undefined, { songRangeWaitMs: IDENTITY_SONG_RANGE_WAIT_MS, signature, lyricSections: identity.songprint?.timeline && !lyricsDisabled ? terrainLyricSections(data) : null, songprint: data.songprintLandscapeEnabled !== false && identity.songprint?.skyline ? identity.songprint : null })
    .then((t) => withSignatureSource(t, data))
    .catch((err) => {
      console.warn('[identity] terrain for the whole-song identity failed; using the stand-in', err);
      return null;
    });
  if (data.songprintLandscapeEnabled !== false && identity.songprint?.skyline) trackReturningRange(data, token, terrain);
  const after = (ms) => new Promise((resolve) => setTimeout(() => resolve(LATE), ms));
  let committed = false;
  const commit = (t) => {
    if (committed || !current()) return;
    committed = true;
    data.terrain = t;
    delete data.identityPending;
    commitWholeSongIdentity(data, identity);
  };
  // A terrain that arrives after a stand-in commit is kept for the next
  // rebuild (seek, replay, export), as a late start's terrain is.
  terrain.then((t) => { if (committed && current() && t) data.terrain = t; });
  return Promise.race([terrain, after(IDENTITY_TERRAIN_WAIT_MS)]).then((first) => {
    if (first !== LATE) return commit(first);
    if (current()) rebuildOnWholeAnalysis(data);
    return Promise.race([terrain, after(IDENTITY_TERRAIN_GIVE_UP_MS - IDENTITY_TERRAIN_WAIT_MS)])
      .then((t) => commit(t === LATE ? null : t));
  });
}
function provisionalStillPreparing(data) {
  return !!(running && playbackPreparing && sim && Number.isFinite(data.provisionalSeed)
    && sim.songSeed === data.provisionalSeed && sceneStartMs === 0 && !(audioEngine?.nowMs > 0));
}

function withoutRecording(extra = {}) {
  const out = { ...extra };
  delete out.recordingSettings;
  return out;
}

/** The running show, rebuilt on the whole analysis at the heard moment with
 *  its look (seed, world, terrain) unchanged. */
function rebuildOnWholeAnalysis(data) {
  if (!running || !sim || !audioEngine || bulkExportArmed || lastTimelineData !== data) return;
  const wasPaused = paused;
  delete data.chapterState;
  startTimeline(data, {
    ...lastStartExtra, songSeed: sim.songSeed, startAtMs: Math.max(0, audioEngine.nowMs),
    keepAudio: true, keepUserCamera: true, keepPerfLevel: true, cameraRunIntent: 'adopt', preservePause: wasPaused,
    fitDiagnostic: sim.fitDiagnostic, chapterState: null,
  });
  if (!running || !sim) return;
  if (wasPaused) { paused = true; updatePauseButtonUI(); }
  renderer.draw(sim, 1, { preparing: playbackPreparing });
}

function commitWholeSongIdentity(data, { seed, songProfile: profile, songprint }) {
  const features = profile.watch;
  if (lastStartExtra?.localTrack) noteLibrarySongWorld(lastStartExtra.localTrack, profile, seed, data.songprintLandscapeEnabled === false ? null : songprint);
  lastFitDiagnostic = recordFitDiagnostic(features, profile);
  // The tailored world reads the analysis it was built on, so it is tailored
  // again on the whole song. A stock world the listener chose stays.
  const custom = getCustomWorld();
  if (lastBaseWorldId && custom && data.worldId === custom.id) {
    try {
      const { world } = buildWorldVariant(lastBaseWorldId, features, { ...data, profile });
      setCustomWorld(world);
      data.worldId = world.id;
      lastWorldId = world.id;
    } catch (err) {
      console.warn('[identity] could not tailor the world to the whole song; keeping the provisional one', err);
    }
  }
  delete data.chapterState;
  delete data.cameraSchedule;
  // A seed the listener chose since the provisional start (a replay with a
  // new or typed seed) is theirs; only the provisional seed is replaced.
  const userSeed = sim && Number.isFinite(data.provisionalSeed) && sim.songSeed !== data.provisionalSeed ? sim.songSeed : null;
  const runSeed = userSeed ?? seed;
  if (!running || !sim || !audioEngine || bulkExportArmed) {
    if (userSeed == null) {
      lastSongSeed = seed;
      if (!running && completeSeedEl) completeSeedEl.textContent = formatSeed(seed);
    }
    return;
  }
  const wasPaused = paused;
  if (songprint?.skyline && data.songprintLandscapeEnabled !== false) data.songprintAdmittedMs = Math.max(0, sim.heardTimeMs ?? audioEngine.nowMs);
  startTimeline(data, {
    ...lastStartExtra,
    songSeed: runSeed,
    startAtMs: Math.max(0, audioEngine.nowMs),
    keepAudio: true,
    keepUserCamera: true,
    cameraRunIntent: 'fresh',
    keepPerfLevel: true,
    preservePause: wasPaused,
    fitDiagnostic: lastFitDiagnostic,
    chapterState: null,
  });
  if (!running || !sim) return;
  if (wasPaused) { paused = true; updatePauseButtonUI(); }
  renderer.draw(sim, 1, { preparing: playbackPreparing });
}

/** Seek is a fresh playback scene at the destination. Use the same complete
 * teardown/construction lifecycle as replay so no effect pool, timestamp,
 * subscription or renderer history can survive from the discarded future. */
function seekSong(ms) {
  if (videoExportSession.busy || bulkExportArmed) return;
  if (songRecorder?.recording || songRecorder?.finalizing || pendingCaptureOptions) {
    showErrorBanner('Finish or cancel the recording before seeking.');
    return;
  }
  if (!running || !sim || !audioEngine || !lastTimelineData || !Number.isFinite(ms)) return;
  const dur = Math.max(1, sim.conductor?.durationMs || audioEngine.nowMs + 1);
  const t = Math.max(0, Math.min(ms, dur - 1));
  const wasPaused = paused;
  const seed = sim.songSeed;
  const buffer = lastAudioBuffer;
  const selectedSection = renderer?.composer?.selectedSection;
  const hudInFrame = !!renderer?.hudInFrame;
  const showSectionLabels = !!sim.showSectionLabels;
  startTimeline(lastTimelineData, { songSeed: seed, startAtMs: t, keepUserCamera: true, keepPerfLevel: true, cameraRunIntent: 'preserve',
    playBuffer: buffer || undefined, preservePause: wasPaused, fitDiagnostic: sim.fitDiagnostic });
  if (!running || !sim) return;
  renderer.hudInFrame = hudInFrame;
  sim.showSectionLabels = showSectionLabels;
  if (wasPaused) {
    paused = true;
    audioEngine.ctx.suspend();
    updatePauseButtonUI();
  }
  renderer.draw(sim, 1, { preparing: playbackPreparing });
  const composer = renderer.composer;
  if (composer && selectedSection != null) composer.selectedSection = selectedSection;
}

/** The player's own sense of "where's the beat" (BeatAnchor.js): stamped on
 *  the clock the EAR is on (visualNow), same discipline as every other
 *  beat-anchored cue in the sim. */
function beatTap(role = null, atMs = null) {
  if (!running || !sim || paused || playbackPreparing || !audioEngine) return;
  // A deferred touch tap (see the canvas handler) keeps its own moment.
  const tapMs = atMs ?? visualNow(audioEngine.nowMs, effectiveOutputLatencyMs());
  const eyePhase = recalibration.active && recalibration.phase === PHASE_EYE;
  // An eye-phase tap is aimed at a ring on the screen, not at the groove.
  // Feeding it to the anchor would teach BeatAnchor the display delay:
  // six consistent taps drag anchorMs toward it, and that anchor goes on
  // steering jumps and the ensemble long after the pass ends -- and, on a
  // roled tap, into the persisted groove fingerprint. It measures the
  // screen and nothing else.
  if (!eyePhase) sim.onBeatTap(tapMs, role);
  // During a Sync pass the same tap also sets the Bluetooth delay. Only
  // during one: taps are the beat anchor's the rest of the time, and having
  // an ordinary tap silently move an audio setting would be a surprise
  // nobody asked for.
  //
  // In the ear phase, only the low hand. Taps are measured against the
  // chart's KICKS, so a tap the player has explicitly marked as the high
  // part (J, or a right-click) is aimed at something else -- measuring it
  // here would file a backbeat's distance from the nearest kick as a
  // Bluetooth delay. It still reaches the beat anchor above, which wants
  // both hands.
  //
  // The eye phase has no such distinction: there is one ring, and both
  // hands are aimed at it. Filtering there would leave a player using the
  // documented right-hand input stuck at zero eye taps until the pass ran
  // out, with the trim then built from ear samples alone.
  if (recalibration.active && (eyePhase || role !== ROLE_HIGH)) applySyncTap(tapMs);
  // Persist on a roled tap only. Unroled catch-all taps move the anchor but
  // teach the templates nothing, and writing storage on every stray keypress
  // would be a lot of churn for no new information. An eye-phase tap never
  // reached the anchor at all, so it has nothing to persist either.
  if (role && !eyePhase) grooveSaveDue = true;
}

/** Open the eight-measure tap-recalibration count. Never pauses the song --
 *  taps keep flowing through the canvas handler into BeatAnchor as usual.
 *  Opt-in only (the 'C' key) -- there is no automatic prompt. */
function startRecalibration() {
  if (!running || !sim || paused || playbackPreparing || recalibration.active) return;
  recalibration.start(simTime, sim.beatAnchor.periodMs, sim.beatAnchor.confidence);
  // Start from the trim already in force rather than from zero: it is a
  // correction the player has already made, and the pass refines it.
  syncCalibrator.reset(btLatencyTrimMs);
  recalibration.setPhase(PHASE_EAR);
  recalibration.syncNote = 'Tap the kick when you hear it — the screen comes next.';
  sim.recalibrating = true;
  sim.syncMonitor.onCalibrated();
}

/**
 * One tap of a Sync pass: measure it against the chart's kicks and move the
 * Bluetooth delay to match, live.
 *
 * The taps are canon. If someone tapping along with what they hear lands
 * consistently after the song's kicks, the sound is reaching them late by
 * that much, and no amount of reasoning about typical Bluetooth round-trips
 * or the human tendency to anticipate a beat outranks what they just did.
 */
function applySyncTap(tapMs) {
  // A positive trim only works up to visualNow's own clamp; past it the
  // number rises and the picture does not, which for a loop that measures
  // its own residual is a runaway rather than a plateau.
  const result = syncCalibrator.tap(tapMs, sim.kickTimes, sim.beatAnchor.periodMs, {
    maxPositiveTrimMs: positiveTrimCeilingMs(audioEngine.outputLatencyMs),
  });
  // A tap with no kick near it measured nothing; the last good reading
  // stands rather than being diluted by a tap aimed at a rest.
  if (!result) return;
  recalibration.syncNote = syncStatusText(result);

  // Enough taps by ear: switch to measuring the screen. The player is not
  // asked to press anything -- the pass moves itself on, because stopping
  // to find a button is exactly the interruption this is meant to avoid.
  if (result.phase === PHASE_EAR && result.phaseComplete) {
    syncCalibrator.beginPhase(PHASE_EYE);
    // Re-base the pass deadline. The eight measures are a budget for ONE
    // half; a sparse chart can spend six of them on the ear taps alone, and
    // the eye half would then close after two -- persisting a trim built on
    // a two-sample median while the UI was still asking for six.
    recalibration.setPhase(PHASE_EYE, simTime);
  }

  if (!result.changed) return;
  btLatencyTrimMs = setSettingValue('btLatency', result.trimMs);
  // The chip is the thing that just changed; show it rather than making
  // the player hunt for confirmation that the tapping did anything.
  wakeHud();
}

function endRecalibration() {
  if (!recalibration.active) return;
  const text = recalibration.resultText(sim ? sim.beatAnchor.confidence : 0);
  recalibration.stop();
  if (sim) sim.recalibrating = false;
  console.info('[recalibrate]', text, syncResultText(syncCalibrator));
}

// HUD auto-fade: both button clusters fade out after a few
// seconds with no interaction, and comes back awake on the next one. While
// asleep, a tap on the canvas is spent entirely on waking the HUD back up --
// it never also acts as a gameplay tap or a seek/section click, exactly the
// same "tap to unlock" beat a phone screen uses. Buttons themselves can't be
// hit while faded at all (CSS pointer-events:none on .hud-faded), so only
// the canvas path needs an explicit gate.
const HUD_FADE_MS = 3000;
let hudAwake = true;
let hudSleepAtMs = 0;
function wakeHud() {
  hudSleepAtMs = performance.now() + HUD_FADE_MS;
  if (hudAwake) return;
  hudAwake = true;
  hudRightEl?.classList.remove('hud-faded');
  hudLeftEl?.classList.remove('hud-faded');
}
function hudIdleTick(nowRafMs) {
  // A recording holds the HUD open. The stop control is in there, and a
  // faded HUD sits under the canvas -- so letting it fade would mean the
  // only way to end a recording is to tap the stage first, and that tap is
  // deliberately absorbed by the wake-up handler (see car-mode.md). The
  // player would press twice and wonder why the first did nothing. The
  // live elapsed/size readout wants to stay on screen anyway.
  if (songRecorder?.recording) { hudSleepAtMs = nowRafMs + HUD_FADE_MS; return; }
  // A Sync pass holds it open too: the Sync button is how the pass ends,
  // and hunting for a control that has faded under the canvas is the
  // interruption the whole overlay is built to avoid.
  if (recalibration.active) { hudSleepAtMs = nowRafMs + HUD_FADE_MS; return; }
  // So does a snapshot: its button shows it is busy until all five are saved.
  if (snapshotBusy) { hudSleepAtMs = nowRafMs + HUD_FADE_MS; return; }
  // An open editor is being used, whatever the idle timer thinks. Fading
  // the Bluetooth chip out from under a half-typed value is the exact
  // complaint that kept this cluster pinned open in the first place; the
  // answer is to hold it while the popover is up, not to never fade it.
  if (btLatencyPopoverEl && !btLatencyPopoverEl.classList.contains('hidden')) {
    hudSleepAtMs = nowRafMs + HUD_FADE_MS;
    return;
  }
  // Full names and credits need time to read; keyboard focus must keep
  // the summary reachable even before the reader opens it.
  if (rangeCaptionDetailsEl && !rangeCaptionDetailsEl.hidden
    && (rangeCaptionDetailsEl.open || rangeCaptionDetailsEl.contains(document.activeElement))) {
    wakeHud();
    hudSleepAtMs = nowRafMs + HUD_FADE_MS;
    return;
  }
  if (hudAwake && nowRafMs >= hudSleepAtMs) {
    hudAwake = false;
    hudRightEl?.classList.add('hud-faded');
    hudLeftEl?.classList.add('hud-faded');
  }
}
hudRightEl?.addEventListener('pointerdown', wakeHud);
hudLeftEl?.addEventListener('pointerdown', wakeHud);
hudRightEl?.addEventListener('focusin', wakeHud);
hudLeftEl?.addEventListener('focusin', wakeHud);
rangeCaptionDetailsEl?.addEventListener('toggle', wakeHud);

// Mountain seekbar: click to seek; click a section to open its debug detail.
// Anywhere else on the canvas -- not a button, not the seekbar -- resyncs
// the player's beat anchor instead.
// Right-click is the high hand, so the browser's own menu has to stay out of
// the way -- otherwise every high tap on the canvas pops it open.
canvas.addEventListener('contextmenu', (e) => { if (running && sim) e.preventDefault(); });

// Over a Range view a touch may be the first finger of a pinch, so its
// tap waits this long for a second finger before it counts (the beat tap
// keeps the moment the finger landed).
const PINCH_TAP_WAIT_MS = 140;
let pendingTouchTap = null;
function cancelPendingTouchTap() {
  if (pendingTouchTap) { clearTimeout(pendingTouchTap.timer); pendingTouchTap = null; }
}
/** A new finger after the last one lifted is its own tap: the waiting one
 *  counts now rather than being dropped. */
function flushPendingTouchTap() {
  const t = pendingTouchTap;
  if (!t) return;
  cancelPendingTouchTap();
  t.fire();
}

canvas.addEventListener('pointerdown', (e) => {
  if (!running || !sim) return;
  // Every canvas tap prevents default -- previously only the seekbar-hit
  // branch below did, so a plain tap-to-beat-tap (the common case, and the
  // only input touch has at all) left double-tap-to-zoom and the ~300ms
  // synthetic-click delay in play on mobile.
  e.preventDefault();
  // A second finger makes it a pinch: neither finger is a tap.
  if (rangeZoomInput.pinching(e)) { cancelPendingTouchTap(); return; }
  if (e.pointerType === 'touch' && rangeZoomInput.live()) {
    flushPendingTouchTap();
    const p = clientToStage(e), button = e.button;
    const atMs = audioEngine ? visualNow(audioEngine.nowMs, effectiveOutputLatencyMs()) : null;
    const fire = () => canvasTap(p, button, atMs);
    pendingTouchTap = { fire, timer: setTimeout(() => { pendingTouchTap = null; fire(); }, PINCH_TAP_WAIT_MS) };
    return;
  }
  canvasTap(clientToStage(e), e.button);
});

function canvasTap(p, button, atMs = null) {
  if (!running || !sim) return;
  if (!hudAwake) { wakeHud(); return; }
  wakeHud();
  if (!p) return;
  const hit = hitTestComposerStrip(renderer, p.x, p.y, { width: STAGE_W, height: STAGE_H });
  const composer = renderer?.composer;
  // Mouse buttons mirror the keys: left pairs with F (low), right with J
  // (high). Anything else (middle, back/forward) stays an unroled tap rather
  // than being silently filed as one of the two hands.
  if (!hit) { beatTap(button === 2 ? ROLE_HIGH : button === 0 ? ROLE_LOW : null, atMs); return; }
  if (hit.type === 'detail') return; // keep overlay open
  if (hit.type === 'strip') {
    // Toggle section detail when re-clicking the same section; always seek.
    if (hit.sectionIndex >= 0) {
      if (composer.selectedSection === hit.sectionIndex) {
        composer.selectedSection = -1;
      } else {
        composer.selectedSection = hit.sectionIndex;
      }
    }
    seekSong(hit.tMs);
  }
}

// The keys a player unfamiliar with the autoplay premise reaches for
// expecting direct control -- see the keydown handler below.
const INERT_KEYS = new Set([
  ' ', 'Spacebar', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'w', 'W', 'a', 'A', 's', 'S', 'd', 'D',
]);

// Inputs that are controls rather than places to type.
const NON_TEXT_INPUT_TYPES = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'color', 'image']);
// The keys such a control uses natively (Space/Enter are handled below).
const CONTROL_NAV_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);

function isTextEntry(el) {
  if (!el) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  return el.tagName === 'INPUT' && !NON_TEXT_INPUT_TYPES.has(String(el.type).toLowerCase());
}

window.addEventListener('keydown', (e) => {
  if (e.defaultPrevented) return;
  if (document.getElementById('videoExportDialog')?.open) return;
  // A modal chooser owns keyboard input; every key retains native
  // dialog/button behavior, including Escape.
  if (document.getElementById('plexLibraryPanel')?.open) return;
  if (document.getElementById('libraryPanel')?.open) return;
  // Typing belongs to the field. Every shortcut below -- P, T, F/J, C and
  // the inert WASD/arrows -- otherwise ate letters and caret keys, so
  // "https://" in the URL loader toggled the FPS HUD and the track list.
  // A slider or checkbox (the HUD's #rangeSeek keeps focus after a drag)
  // takes only its own navigation keys; every shortcut still works there.
  if (isTextEntry(e.target)) return;
  if (e.target?.matches?.('input') && CONTROL_NAV_KEYS.has(e.key)) return;
  // Native controls must receive their Enter/Space default actions before
  // the gameplay handler's inert-key guard can suppress them.
  if ((e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar')
    && e.target?.closest?.('button, input, select, textarea, a')) return;
  if (running) wakeHud();
  // The bounded density stepper owns these keys even at an endpoint, so
  // a held key cannot wrap around or fall through to beat recalibration.
  const detailDelta = detailKeyDelta(e);
  if (detailDelta) {
    e.preventDefault();
    stepPixelDetail(detailDelta);
    return;
  }
  if (e.key === 'Escape') {
    if (filmstripModalEl && !filmstripModalEl.classList.contains('hidden')) closeFilmstripModal();
    // Close section detail overlay on the seekbar.
    const composer = renderer?.composer;
    if (composer && composer.selectedSection >= 0) {
      composer.selectedSection = -1;
    }
    return;
  }
  // F3 — toggle how the engine labeled song sections on the mountain seekbar.
  // Selection / detail overlay is independent (click a section; Esc to close).
  if (e.key === 'F3') {
    e.preventDefault();
    if (!sim) return;
    sim.showSectionLabels = !sim.showSectionLabels;
    if (renderer) renderer.hudInFrame = !!sim.showSectionLabels;
    if (paramBus) paramBus.showSectionLabels = sim.showSectionLabels;
    return;
  }
  // F4 — hold scanned ridges still so the geographic profile can be checked.
  if (e.key === 'F4') {
    e.preventDefault();
    if (!sim?.biomes) return;
    sim.biomes.terrainPreview = !sim.biomes.terrainPreview;
    return;
  }
  // Tap recalibration. Must return before the catch-all beat-tap branch at
  // the bottom, or opening the overlay would also register a stray tap and
  // start the anchor's session on a timestamp the player didn't mean.
  if (e.key === 'c' || e.key === 'C') {
    if (recalibration.active) endRecalibration(); else startRecalibration();
    return;
  }
  // The two calibration hands. Always live -- there is no mode to enter and
  // nothing to open first; the overlay (C) is guidance, not a gate. Both feed
  // the beat anchor exactly as any tap always has, and additionally tell the
  // groove fingerprint WHICH drum the player was answering, which is the part
  // an anonymous timestamp could never carry.
  if (e.key === 'f' || e.key === 'F') { beatTap(ROLE_LOW); return; }
  if (e.key === 'j' || e.key === 'J') { beatTap(ROLE_HIGH); return; }

  if (e.key === 'p' || e.key === 'P') {
    // The Show frame rate setting; saved like the menu's checkbox.
    settings.set('fps', !fpsHudVisible, { origin: 'app' });
    return;
  }
  // `` ` `` (the full telemetry overlay) and V
  // (silently toggles the Ollama vision loop -- changes engine behavior
  // with zero visible indication) are the two that read as "the controls
  // are broken" if hit by accident, so those are dev-gated.
  if (DEV_MODE && debugOverlay) {
    if (e.key === '`') { debugOverlay.toggle(); return; }
    if (e.key === 'v' || e.key === 'V') { debugOverlay.toggleVision(); return; }
  }
  // Reserved regardless of whether the debug overlay happens to be up yet.
  if (e.key === '`' || e.key === 'v' || e.key === 'V' || e.key === 't' || e.key === 'T') return;

  // Midio plays himself -- these are the keys a first-time player reaches
  // for expecting to control him directly (no jump key exists). Letting
  // them fall through to the catch-all beat-tap below used to mean mashing
  // Space/arrows/WASD didn't just do nothing, it actively nudged the beat
  // anchor and degraded sync -- the exact behavior that reads as "the
  // controls are broken." Inert here, and preventDefault so Space/arrows
  // don't also scroll the page.
  if (INERT_KEYS.has(e.key)) { e.preventDefault(); return; }

  // Almost any other key resyncs the player's beat anchor (BeatAnchor.js) --
  // ignore held-key auto-repeat, modifier chords, and stray keys on a
  // focused control (typing into a field already returned at the top).
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target?.matches?.('input')) return;
  beatTap();
});

/** Reflects the current trim in the chip. Takes effect on the very next
 *  frame either way -- effectiveOutputLatencyMs() reads the live
 *  `btLatencyTrimMs` variable, so nothing needs to be re-armed on the
 *  running sim; the choreography clock just starts reading a different
 *  number. A negative trim shows its own sign (Number.toString already
 *  includes the "-"); only the positive case gets an explicit "+", since a
 *  bare number there would otherwise read as ambiguous about which way the
 *  correction goes. */
function updateBtLatencyBtnUI() {
  if (!btLatencyBtnEl) return;
  btLatencyBtnEl.setAttribute('aria-pressed', btLatencyTrimMs !== 0 ? 'true' : 'false');
  btLatencyBtnEl.textContent = btLatencyTrimMs > 0 ? `BT +${btLatencyTrimMs}ms`
    : btLatencyTrimMs < 0 ? `BT ${btLatencyTrimMs}ms`
      : 'BT: off';
}

function closeBtLatencyPopover() {
  btLatencyPopoverEl?.classList.add('hidden');
  btLatencyBtnEl?.setAttribute('aria-expanded', 'false');
  document.removeEventListener('pointerdown', onBtLatencyOutsideClick, true);
}
/** Closes on a tap/click outside the control -- the button itself is
 *  excluded so its own click handler (which toggles) fires normally
 *  instead of racing a close-then-reopen. */
function onBtLatencyOutsideClick(e) {
  if (btLatencyPopoverEl?.contains(e.target) || btLatencyBtnEl?.contains(e.target)) return;
  closeBtLatencyPopover();
}
function openBtLatencyPopover() {
  if (!btLatencyPopoverEl || !btLatencyInputEl) return;
  btLatencyInputEl.value = String(btLatencyTrimMs !== 0 ? btLatencyTrimMs : BT_LATENCY_TRIM_MS);
  btLatencyPopoverEl.classList.remove('hidden');
  btLatencyBtnEl?.setAttribute('aria-expanded', 'true');
  btLatencyInputEl.focus();
  btLatencyInputEl.select();
  // Capture phase: outside-click has to see the event before anything
  // inside the popover (like Apply's own click) could stop it, or a tap on
  // Set/Off would close-then-reopen instead of applying.
  document.addEventListener('pointerdown', onBtLatencyOutsideClick, true);
}

/** Reads, clamps (setBtLatencyTrimMs does the clamping and persists), and
 *  applies the typed value -- takes effect next frame, same as the toggle
 *  this replaced. A negative value's half of the correction (the audio
 *  delay) is separately pushed straight to the running AudioEngine, since
 *  that side isn't read live from `btLatencyTrimMs` the way visuals are. */
function applyBtLatencyTrim() {
  if (!btLatencyInputEl) return;
  btLatencyTrimMs = setSettingValue('btLatency', btLatencyInputEl.value);
  adoptManualTrim();
  closeBtLatencyPopover();
}
function turnOffBtLatencyTrim() {
  btLatencyTrimMs = setSettingValue('btLatency', 0);
  adoptManualTrim();
  closeBtLatencyPopover();
}

/**
 * A trim typed in by hand replaces whatever the calibrator was converging
 * on.
 *
 * The chip stays reachable during a Sync pass, and a tap taken afterwards
 * is stamped through the NEW trim while the calibrator would still be
 * adding its old one -- so the next tap would overwrite the manual value
 * with one displaced by the difference. Resetting rather than patching the
 * number is the honest move: taps collected under the old trim are no
 * longer evidence about this one.
 */
function adoptManualTrim() {
  syncCalibrator.reset(btLatencyTrimMs);
  if (recalibration.active) {
    // reset() puts the calibrator back on the ear phase, so the overlay has
    // to go back with it. Left on the eye phase it would still be telling
    // the player to tap the flashing ring while every one of those taps was
    // stored as an ear sample -- measuring the screen, filing it as the
    // sound, and overwriting the value the player just typed by hand.
    recalibration.setPhase(PHASE_EAR, simTime);
    recalibration.syncNote = `Bluetooth delay: ${Math.abs(btLatencyTrimMs)}ms, set by hand — tap to refine it.`;
  }
}

btLatencyBtnEl?.addEventListener('click', () => {
  if (btLatencyPopoverEl?.classList.contains('hidden')) openBtLatencyPopover();
  else closeBtLatencyPopover();
});
btLatencyApplyBtnEl?.addEventListener('click', () => applyBtLatencyTrim());
btLatencyOffBtnEl?.addEventListener('click', () => turnOffBtLatencyTrim());
btLatencyInputEl?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); applyBtLatencyTrim(); }
  else if (e.key === 'Escape') { e.preventDefault(); closeBtLatencyPopover(); }
});
updateBtLatencyBtnUI();

function onSongComplete() {
  running = false;
  syncCameraStudio();
  hudEl.classList.add('hidden');
  // Silence audio under the complete panel (otherwise the buffer keeps going).
  audioEngine?.pause();

  lastSongSeed = sim.songSeed;
  if (completeSongNameEl) {
    const name = sessionSongName(lastTimelineData, lastSongName).replace(/\.[a-z0-9]+$/i, '');
    completeSongNameEl.textContent = name;
  }
  if (completeSeedEl) completeSeedEl.textContent = formatSeed(sim.songSeed);
  renderResultsGrid(buildRunStats(sim));
  completedReelFrames = sim.highlightReel?.frames || [];
  renderFilmstrip(completedReelFrames);
  completePanelEl.classList.remove('hidden');
  // A full-song export ends where the song does. Awaiting it here would
  // hold up the panel, so it saves itself and writes its own line.
  const recordingReady = songRecorder?.recording ? finishRecording() : recordingFinalization;
  if (!videoExportSession.busy) queueContinuousPlayback(recordingReady);
}

/** A completed live show may advance; exports and borrowed stages never do. */
function queueContinuousPlayback(ready = null) {
  if (!playbackPrefs.continuous || bulkExportArmed || reelSaver.busy || snapshotBusy) return;
  if (!musicLibrary.tracks.length) {
    continuousPlayback.cancel('Continuous play stopped: add songs to your music library.');
    return;
  }
  const worldId = DEFAULT_WORLD_ID;
  continuousPlayback.schedule({ ready, start: ticket => startNextLibraryTrack(ticket, worldId) });
}

async function startNextLibraryTrack(ticket, worldId) {
  const attempted = new Set(), root = musicLibrary.root;
  while (continuousPlayback.isCurrent(ticket) && attempted.size < 3) {
    if (musicLibrary.root !== root) return { message: 'Continuous play stopped: the music folder changed.' };
    if (!musicLibrary.playable || (musicLibrary.handle && !await ensureReadPermission(musicLibrary.handle))) {
      return { message: 'Continuous play stopped: click a library song to allow folder access.' };
    }
    if (!continuousPlayback.isCurrent(ticket)) return null;
    if (musicLibrary.root !== root) return { message: 'Continuous play stopped: the music folder changed.' };
    const track = playbackSequence.next(musicLibrary.tracks, {
      shuffle: playbackPrefs.shuffle, previousId: lastLibraryTrackId, excludedIds: attempted,
    });
    if (!track) break;
    attempted.add(track.key);
    try {
      const result = await playLibraryTrack(track, { automaticTicket: ticket, continuationWorldId: worldId });
      if (!continuousPlayback.isCurrent(ticket)) return null;
      if (result?.status === 'ready') return null;
      if (result?.status === 'failed') return { message: 'Continuous play stopped: the next world could not start. Choose a song to retry.' };
    } catch (error) {
      if (!continuousPlayback.isCurrent(ticket)) return null;
      console.warn('[continuous play] skipped recording', error);
    }
  }
  return { message: 'Continuous play stopped: no playable song was found after up to three tries.' };
}

/** Restart the last-loaded song. Pass songSeed to pin the world; omit for
 *  the song-derived default. Explicit completion-screen seeds still override it. */
function replaySong({ songSeed } = {}) {
  // A 4K reel save is drawing on the stage; its buttons say so (disabled).
  if (reelSaver.busy || videoExportSession.busy) return;
  continuousPlayback.cancel();
  if (!lastTimelineData) { window.location.reload(); return; }
  // Capture buffer before rebuild — startTimeline stops the AudioContext source
  // via stopTimeline, but must not lose the decoded song for the restart.
  const buffer = lastAudioBuffer;
  delete lastTimelineData.songprintAdmittedMs;
  delete lastTimelineData.songprintWeatherAdmittedMs;
  delete lastTimelineData.rangeApproachHistory;
  if (lastTimelineData.completeRange) lastTimelineData.terrain = lastTimelineData.completeRange;
  // Arm the master-bus recorder after the landscape is ready and before
  // the replacement source starts, preserving the first audio onset.
  startTimeline(lastTimelineData, {
    songSeed: songSeed !== undefined ? songSeed : null,
    playBuffer: buffer || undefined,
  });
  if (buffer) lastAudioBuffer = buffer;
  // Completion seed readout stays in sync with the run that just started.
  if (sim?.songSeed != null) {
    lastSongSeed = sim.songSeed;
    if (completeSeedEl) completeSeedEl.textContent = formatSeed(sim.songSeed);
  }
}

/** A reel frame's caption: its color regime, the cast palette when it has
 *  one, and where in the song it peaked. */
function filmstripCaption(frame) {
  const at = Number.isFinite(frame.eventAtMs) ? frame.eventAtMs : frame.atMs;
  const s = Math.max(0, Math.round((at || 0) / 1000));
  const time = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return `${frame.label}${frame.detail ? ` · ${frame.detail}` : ''} · ${time}`;
}

/** The Reel: the COMPLETE panel's highlight filmstrip -- the peak of each
 *  major color regime the song passed through (HighlightReel.js), in song
 *  order. Click a frame to enlarge it; the modal saves that moment as a 4K
 *  PNG (or offers the 320x180 thumbnail), and "Save all in 4K" saves every
 *  frame. */
function renderFilmstrip(frames) {
  if (!filmstripEl) return;
  filmstripActionsEl?.classList.toggle('hidden', !frames.length);
  if (!frames.length) {
    filmstripEl.innerHTML = '';
    filmstripEl.classList.add('hidden');
    return;
  }
  filmstripEl.classList.remove('hidden');
  filmstripEl.innerHTML = frames.map((f, i) =>
    `<button type="button" class="filmstripFrame" data-index="${i}" title="${escapeHtml(filmstripCaption(f))}">`
    + `<img src="${f.dataUrl}" alt="${escapeHtml(f.label)}" />`
    + `<span class="filmstripLabel">${escapeHtml(f.label)}</span></button>`,
  ).join('');
  syncReelSaveControls();
}

function openFilmstripModal(index) {
  const frame = completedReelFrames[index];
  if (!filmstripModalEl || !frame) return;
  continuousPlayback.cancel();
  openReelIndex = index;
  filmstripModalTitleEl.textContent = filmstripCaption(frame);
  filmstripModalImgEl.src = frame.dataUrl;
  filmstripModalImgEl.alt = frame.label;
  const slug = frame.label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  filmstripModalDownloadEl.href = frame.dataUrl;
  filmstripModalDownloadEl.download = `super-midio-world-${slug}-${Math.round(frame.atMs)}ms.jpg`;
  if (filmstripModalSaveEl) filmstripModalSaveEl.textContent = `Save ${sizeLabel(REEL_TARGET_SIZE)} PNG`;
  filmstripModalEl.classList.remove('hidden');
  syncReelSaveControls();
}

function closeFilmstripModal() {
  filmstripModalEl?.classList.add('hidden');
}

/** While a 4K save holds the stage, the COMPLETE panel's buttons wait:
 *  each would start a song on top of the rebuild drawing the frames. */
function syncReelSaveControls(status) {
  const busy = reelSaver.busy;
  const loading = continuousPlayback.snapshot.phase === 'loading';
  for (const el of [filmstripModalSaveEl, filmstripSaveAllEl]) {
    if (!el) continue;
    el.disabled = busy || loading;
    el.setAttribute('aria-busy', busy ? 'true' : 'false');
  }
  for (const el of [replaySameSeedBtnEl, replayNewSeedBtnEl, completeNewSeedStartBtnEl, completeRandomSongBtnEl]) {
    if (el) el.disabled = busy || loading;
  }
  if (playAgainBtnEl) playAgainBtnEl.disabled = busy;
  for (const button of filmstripEl?.querySelectorAll('button') || []) button.disabled = busy || loading;
  if (status !== undefined) {
    for (const el of [filmstripStatusEl, filmstripModalStatusEl]) if (el) el.textContent = status;
  }
}

/** Offer the save's PNGs as links (one click, one real download each).
 *  The previous save's links and their blob URLs go. */
function showReelFiles(files) {
  for (const f of reelFiles) URL.revokeObjectURL(f.url);
  reelFiles = files.map((f) => ({ ...f, url: URL.createObjectURL(f.blob) }));
  const html = reelFiles.map((f) => `<a class="ghostbtn chipbtn" href="${f.url}" download="${escapeHtml(f.name)}" `
    + `title="${escapeHtml(f.name)}">${escapeHtml(f.caption)}</a>`).join('');
  for (const el of [filmstripFilesEl, filmstripModalFilesEl]) {
    if (!el) continue;
    el.innerHTML = html;
    el.classList.toggle('hidden', !reelFiles.length);
  }
}

const yieldToPage = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Rebuild the song through the bulk export clock at `size`, for one run
 *  and look of the plan (planReelRenders). The rebuild is the one a bulk
 *  export makes: the run's seed and world, the frame's display preferences
 *  (Fit scaling, so every grid fills the frame), the quality floor the
 *  player had chosen, no listener zoom. A stage that comes up at another
 *  size throws ReelSizeError (a smaller size may work); anything else, such
 *  as the world failing to build, is thrown as it is. */
function beginReelRender(data, group, size, restore) {
  data.worldId = group.worldId;
  if (group.worldId === restore.worldId && restore.hadChapter) data.chapterState = restore.chapterState;
  else delete data.chapterState;
  lastSongSeed = group.songSeed;
  try {
    beginBulkExport({ width: size.w, height: size.h, presentation: { ...group.displayPrefs, scaling: 'fit' },
      qualityLevel: group.qualityLevel, cameraSchedule: group.cameraSchedule, cameraTourMode: group.cameraTourMode,
      cameraStudio: group.cameraStudioSettings || normalizeCameraStudioSettings() });
  } catch (err) {
    throw classifyArmError(err, { armed: !!sim && bulkExportArmed, stage: { w: canvas.width, h: canvas.height }, size });
  }
  // The rebuild is drawn here, frame by frame; playback controls and the
  // keyboard stay inert, and the COMPLETE panel stays up over the stage.
  running = false;
  syncKeepAwake();
  hudEl.classList.add('hidden');
  rangeNavigationEl?.classList.add('hidden');
  completePanelEl.classList.remove('hidden');
  renderFilmstrip(completedReelFrames);
  return sim;
}

/** Step the armed export sim forward to `atMs` and draw it. The stepping is
 *  stepExportClock's, in chunks with a yield to the page between them; the
 *  last few frames before the instant are drawn as well, so the renderer's
 *  frame history holds what led into it. */
async function drawReelMoment(atMs, size, check) {
  const step = (dt, at) => sim.step(dt, at);
  let result = null;
  for (const t of warmupTimes(atMs, { fromMs: simTime })) {
    for (const target of stepTargets(simTime, t)) {
      simTime = stepExportClock({ simTime, targetMs: target, stepMs: STEP_MS, step }).simTime;
      await yieldToPage();
      check();
    }
    result = renderer.draw(sim, 0);
  }
  // Range v2 prepares a section's view as the song reaches it; a frame drawn
  // before its view was ready is drawn again once it is (bulk export does
  // the same).
  if (rangePresentation && await rangePresentation.settle()) {
    check();
    result = renderer.draw(sim, 0);
  }
  if (!result?.presented || !renderer.getCaptureSource()) {
    throw new ReelSizeError(`the frame did not finish drawing (${result?.reason || 'no completed frame'})`);
  }
  if (canvas.width !== size.w || canvas.height !== size.h) {
    throw new ReelSizeError(`the stage is ${canvas.width}×${canvas.height}, not ${sizeLabel(size)}`);
  }
}

/** Put the COMPLETE panel back as it was: the rebuild torn down, the
 *  player's world, seed, pause and audio state restored, the display back
 *  on the player's own presentation, the title loader as it was (a world
 *  that failed to build shows it). */
function endReelRender(data, restore) {
  bulkExportArmed = false;
  bulkExportSize = null;
  bulkPresentation = null;
  stopTimeline({ preservePause: true });
  data.worldId = restore.worldId;
  restoreTourTerrainState(restore.terrainTourState);
  if (restore.hadChapter) data.chapterState = restore.chapterState;
  else delete data.chapterState;
  cameraRun = restore.cameraRun; activeCameraSchedule = restore.activeCameraSchedule;
  if (restore.hadCameraSchedule) data.cameraSchedule = restore.cameraSchedule;
  else delete data.cameraSchedule;
  if (restore.hadRangeNarrative) data.rangeNarrative = restore.rangeNarrative;
  else delete data.rangeNarrative;
  lastStartExtra = restore.lastStartExtra;
  lastSongSeed = restore.lastSongSeed;
  if (rangePresentation && currentCameraTourMode() !== restore.cameraTourMode) {
    rangePresentation.setTourMode(restore.cameraTourMode === 'off' ? null : restore.cameraTourMode);
  }
  paused = restore.paused;
  if (audioEngine?.master && Number.isFinite(restore.gain)) audioEngine.master.gain.value = restore.gain;
  if (restore.ctxRunning) audioEngine?.ctx?.resume();
  updatePauseButtonUI();
  fitCanvas();
  progressEl.classList.add('hidden');
  loaderEl.classList.toggle('hidden', restore.loaderHidden);
  hudEl.classList.add('hidden');
  rangeNavigationEl?.classList.add('hidden');
  completePanelEl.classList.remove('hidden');
  renderFilmstrip(completedReelFrames);
}

/**
 * Draw reel frames again at 4K: each at its heard time, at 3840×2160, as a
 * lossless PNG. `indices` picks frames; null takes them all. Only from the
 * COMPLETE panel, after the song: the song is rebuilt through the bulk
 * export clock (the live sim cannot go back), so nothing is playing to
 * hitch. The loop (sizes, retries, cancel, busy guard) is
 * ReelExport.createReelSaver's; this is the page's part of it. The PNGs are
 * offered as links to click, not downloaded on their own (showReelFiles).
 */
async function saveReelFrames(indices = null) {
  continuousPlayback.cancel();
  if (reelSaver.busy) return;
  if (running || snapshotBusy || bulkExportArmed || songRecorder?.recording || songRecorder?.finalizing
    || pendingCaptureOptions || !lastTimelineData) {
    showErrorBanner('Highlights are saved in 4K from the Complete screen, once the song and any recording have finished.');
    return;
  }
  if (identityProvisional(lastTimelineData)) {
    showErrorBanner('Still analysing the whole song. Try the 4K save again in a few seconds.');
    return;
  }
  const plan = planReelRenders(completedReelFrames, { indices, analysis: 'full' });
  if (!plan.groups.length) {
    showErrorBanner(describeReelSave({ unavailable: plan.unavailable }).message || 'There is no highlight to save.');
    return;
  }
  const data = lastTimelineData, gen = loadGen;
  const songName = sessionSongName(data, lastSongName);
  const restore = {
    terrainTourState: captureTourTerrainState(data.terrain),
    worldId: data.worldId, hadChapter: Object.hasOwn(data, 'chapterState'), chapterState: data.chapterState,
    cameraRun, activeCameraSchedule, cameraTourMode: currentCameraTourMode(), hadCameraSchedule: Object.hasOwn(data, 'cameraSchedule'), cameraSchedule: data.cameraSchedule,
    hadRangeNarrative: Object.hasOwn(data, 'rangeNarrative'), rangeNarrative: data.rangeNarrative,
    lastStartExtra, lastSongSeed, paused, loaderHidden: loaderEl.classList.contains('hidden'),
    ctxRunning: audioEngine?.ctx?.state === 'running', gain: audioEngine?.master?.gain.value,
  };
  const total = plan.groups.reduce((n, g) => n + g.items.length, 0);
  const files = [];
  let ownSim = null;
  // Anything else that takes the page (a new song, the title, a replay)
  // wins; the save stops without touching it.
  const superseded = () => loadGen !== gen || lastTimelineData !== data || cameraRun !== restore.cameraRun || (!!ownSim && sim !== ownSim);
  const check = () => { if (superseded()) throw new ReelSaveCancelled(); };
  showReelFiles([]);
  const run = reelSaver.run({
    plan,
    available: (group) => resolveWorldId(group.worldId) === group.worldId,
    begin: async (group, size) => {
      ownSim = null;
      ownSim = beginReelRender(data, group, size, restore);
      if (rangePresentation) await rangePresentation.whenReady();
    },
    draw: (item, size) => drawReelMoment(item.atMs, size, check),
    encode: async () => {
      const width = canvas.width, height = canvas.height;
      try {
        return { blob: await canvasToPng(canvas), width, height };
      } catch (err) {
        throw new ReelSizeError(err?.message || 'the frame could not be encoded');
      }
    },
    save: (item, file) => {
      const name = reelFileName({ songName, frame: item.frame, width: file.width, height: file.height });
      files.push({ blob: file.blob, name, caption: `${filmstripCaption(item.frame)} · ${file.width}×${file.height}${item.approximate.length ? ' (approx.)' : ''}`, index: item.index });
    },
    check,
    end: () => endReelRender(data, restore),
    cancel: () => {
      // Leave whatever took the page alone; only an export this save armed
      // and nobody replaced is put down.
      if (ownSim && sim === ownSim) stopTimeline({ preservePause: true });
      if (!sim || sim === ownSim) { bulkExportArmed = false; bulkExportSize = null; bulkPresentation = null; fitCanvas(); }
    },
    onProgress: ({ saved }) => syncReelSaveControls(`Drawn ${saved} of ${total}…`),
  });
  // run() marked the saver busy before its first await.
  syncReelSaveControls(`Drawing ${total === 1 ? 'the frame' : `${total} frames`} at ${sizeLabel(REEL_TARGET_SIZE)}…`);
  let result;
  try {
    result = await run;
  } catch (err) {
    // Only end()/cancel() can throw out of run(); the page may be half restored.
    console.error('[reel 4K]', err);
    showErrorBanner(`The 4K save could not put the page back: ${err?.message || err}`);
    syncReelSaveControls('');
    return;
  }
  if (result.status === 'cancelled') { syncReelSaveControls(''); return; }
  if (result.error) console.error('[reel 4K]', result.error);
  for (const f of result.failures) console.warn(`[reel 4K] ${sizeLabel(f.size)}`, f.reason);
  files.sort((a, b) => a.index - b.index);
  showReelFiles(files);
  if (!result.report.ok) showErrorBanner(result.report.message);
  syncReelSaveControls(files.length
    ? `${files.length === 1 ? 'One PNG is' : `${files.length} PNGs are`} ready; click ${files.length === 1 ? 'it' : 'each'} to save.`
    : 'Nothing was drawn.');
}

if (filmstripEl) {
  filmstripEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.filmstripFrame');
    if (!btn) return;
    openFilmstripModal(Number(btn.dataset.index));
  });
}
filmstripModalSaveEl?.addEventListener('click', () => { if (openReelIndex >= 0) saveReelFrames([openReelIndex]); });
filmstripSaveAllEl?.addEventListener('click', () => saveReelFrames(null));
if (filmstripModalCloseEl) filmstripModalCloseEl.addEventListener('click', closeFilmstripModal);
if (filmstripModalEl) {
  filmstripModalEl.addEventListener('click', (e) => { if (e.target === filmstripModalEl) closeFilmstripModal(); });
}

playAgainBtnEl?.addEventListener('click', () => backToTitle());

// Replay seed: exactly the run that just played, nothing else in the mix.
replaySameSeedBtnEl?.addEventListener('click', () => {
  replaySong({ songSeed: lastSongSeed });
});

// New seed: prompt for one inline on the card, then replay with it.
replayNewSeedBtnEl?.addEventListener('click', () => {
  continuousPlayback.cancel();
  if (!completeNewSeedRowEl || !completeNewSeedInputEl) { replaySong({ songSeed: randomizeSeed() }); return; }
  completeNewSeedInputEl.value = formatSeed((Math.random() * 0x100000000) >>> 0);
  completeNewSeedRowEl.classList.remove('hidden');
  completeNewSeedInputEl.focus();
  completeNewSeedInputEl.select();
});

completeNewSeedCancelBtnEl?.addEventListener('click', () => {
  completeNewSeedRowEl?.classList.add('hidden');
});

completeNewSeedStartBtnEl?.addEventListener('click', () => {
  const parsed = parseSeed(completeNewSeedInputEl?.value);
  const s = parsed != null ? parsed : (Math.random() * 0x100000000) >>> 0;
  completeNewSeedRowEl?.classList.add('hidden');
  replaySong({ songSeed: s });
});

completeNewSeedInputEl?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); completeNewSeedStartBtnEl?.click(); }
  else if (e.key === 'Escape') { e.preventDefault(); completeNewSeedCancelBtnEl?.click(); }
});

copySeedBtnEl?.addEventListener('click', async () => {
  const text = completeSeedEl?.textContent?.trim() || formatSeed(lastSongSeed || 0);
  try {
    await navigator.clipboard.writeText(text);
    copySeedBtnEl.textContent = 'Copied';
    setTimeout(() => { copySeedBtnEl.textContent = 'Copy'; }, 1200);
  } catch {
    // The seed remains visible in the completion panel for manual copying.
  }
});

// ===================================================================
// MUSIC LIBRARY
//
// A folder chosen once, remembered, and browsable. Nothing is uploaded and
// nothing is copied: the File System Access API hands back a handle to a
// folder the player already has, and that handle is what gets stored.
//
// The library is an addition, not a replacement -- dropping a file on the
// page still works exactly as it did, and every path below degrades to
// "there is no library" rather than to an error, because a browser with no
// IndexedDB and no directory picker must still be able to play a song.
// ===================================================================

const libraryPanelEl = document.getElementById('libraryPanel');
const libraryHomeEl = document.getElementById('libraryHome');
const libraryRecentEl = document.getElementById('libraryRecent');
const libraryHomeNoteEl = document.getElementById('libraryHomeNote');
const libraryOpenBtnEl = document.getElementById('libraryOpenBtn');
const libraryFolderBtnEl = document.getElementById('libraryFolderBtn');
const libraryFolderFallbackEl = document.getElementById('libraryFolderFallback');
const libraryFolderInputEl = document.getElementById('libraryFolderInput');
const libraryFolderHintEl = document.querySelector('.libraryFolderHint');

const musicLibrary = new MusicLibrary();
// Directory and ordinary file choosers may differ on Android. A failed
// folder probe must not disable the working Browse files control.
const folderChooser = new FileChooserSupport({ storage: null });
const fallbackUsesFiles = folderPickerMode({ userAgent: navigator.userAgent }) === 'files';
if (fallbackUsesFiles && libraryFolderInputEl) {
  libraryFolderInputEl.removeAttribute('webkitdirectory');
  libraryFolderInputEl.removeAttribute('directory');
  libraryFolderInputEl.accept = '.mp3,.wav,.flac,.ogg,.m4a,.aac,audio/*';
}
const randomSongBtn = document.getElementById('randomSongBtn');
let lastLibraryTrackId = null;
async function playRandomLibrarySong() {
  if (randomSongBtn?.disabled || completeRandomSongBtnEl?.disabled || reelSaver.busy) return;
  continuousPlayback.cancel();
  if (!musicLibrary.tracks.length) { chooseMusicFolder(); return; }
  const previous = lastLibraryTrackId || recentlyPlayed(musicLibrary.tracks, 1)[0]?.key;
  const track = randomTrack(musicLibrary.tracks, previous);
  const continuationWorldId = completePanelEl.classList.contains('hidden') ? null : DEFAULT_WORLD_ID;
  for (const button of [randomSongBtn, completeRandomSongBtnEl]) if (button) button.disabled = true;
  try { await playLibraryTrack(track, { continuationWorldId }); }
  catch (error) { showErrorBanner('Could not open that song: ' + (error?.message || error)); }
  finally { for (const button of [randomSongBtn, completeRandomSongBtnEl]) if (button) button.disabled = reelSaver.busy; }
}
randomSongBtn?.addEventListener('click', playRandomLibrarySong);
completeRandomSongBtnEl?.addEventListener('click', playRandomLibrarySong);
/** Set when a load came from the library, so the decode can report the
 *  track's real duration back. Cleared as soon as it is consumed. */
let autoTagAbort = null;

const libraryPanel = libraryPanelEl
  ? new LibraryPanel({
    root: libraryPanelEl,
    onPlay: (track) => playLibraryTrack(track),
    onPickFolder: () => chooseMusicFolder(),
    onRescan: () => rescanLibrary(),
    onAutoTag: () => runAutoTag(),
    onForget: () => forgetLibrary(),
    onClose: () => closeLibrary(),
  })
  : null;

/** Only the browsers that can actually honour a control are shown it: one
 *  that can keep a directory handle gets the picker, one that cannot gets
 *  the `webkitdirectory` input and, later, the caveat that goes with it. */
function syncFolderControls() {
  const canPersist = musicLibrary.persistable;
  libraryFolderBtnEl?.classList.toggle('hidden', !canPersist);
  libraryFolderFallbackEl?.classList.toggle('hidden', canPersist);
}

function renderLibraryHome() {
  if (!libraryHomeEl) return;
  const tracks = musicLibrary.tracks;
  const hasLibrary = tracks.length > 0;
  libraryHomeEl.classList.toggle('hidden', !hasLibrary);
  // With a library on screen, dropping a file is the secondary way in, so
  // the dropzone stops being the loudest thing on the page.
  dropzoneEl?.classList.toggle('isSecondary', hasLibrary);
  // Once there IS a folder, the row below stops being an invitation and
  // becomes a way to swap it -- so it says that instead of re-pitching the
  // privacy line to someone who already accepted it.
  const useFiles = !musicLibrary.persistable && fallbackUsesFiles;
  const folderLabel = useFiles
    ? (hasLibrary ? 'Choose music files again' : 'Select music files')
    : (hasLibrary ? 'Change folder' : 'Use a music folder');
  if (libraryFolderBtnEl) libraryFolderBtnEl.textContent = folderLabel;
  if (libraryFolderFallbackEl) libraryFolderFallbackEl.textContent = folderLabel;
  if (libraryFolderHintEl) {
    libraryFolderHintEl.textContent = useFiles
      ? 'Select multiple songs in your music folder. They stay on this device; select them again after reloading.'
      : (hasLibrary
        ? `Reading from ${musicLibrary.root?.name || 'your folder'}.`
        : (musicLibrary.persistable
          ? 'Choose it once and it stays. Your files never leave the device — the folder is read straight off your disk.'
          : 'Choose a folder from this device. Select it again after reloading to play its songs.'));
  }
  if (!hasLibrary) return;

  if (libraryOpenBtnEl) {
    libraryOpenBtnEl.textContent = `Browse all ${tracks.length.toLocaleString()}`;
  }

  // Never played anything yet? Then "jump back in" is a lie, and the right
  // offer is a handful of the library to start from.
  const recent = recentlyPlayed(tracks, 5);
  const offered = recent.length ? recent : tracks.slice(0, 5);
  const heading = libraryHomeEl.querySelector('.libraryHomeTitle');
  if (heading) heading.textContent = recent.length ? 'Jump back in' : 'From your library';

  libraryRecentEl.textContent = '';
  for (const track of offered) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'recentChip';
    chip.title = track.path;
    const title = document.createElement('span');
    title.className = 'recentChipTitle';
    title.textContent = displayTitle(track);
    const artist = document.createElement('span');
    artist.className = 'recentChipArtist';
    artist.textContent = displayArtist(track);
    const description = describeSongWorld(track.songWorld);
    const world = document.createElement('span');
    world.className = 'recentChipWorld';
    world.textContent = description.label;
    world.title = description.title;
    chip.append(title, artist, world);
    chip.addEventListener('click', () => playLibraryTrack(track));
    libraryRecentEl.appendChild(chip);
  }

  if (libraryHomeNoteEl) {
    // A library that cannot be read right now has to say so here, not fail
    // silently when something is clicked.
    const needsFolder = !musicLibrary.playable;
    libraryHomeNoteEl.classList.toggle('hidden', !needsFolder);
    libraryHomeNoteEl.textContent = needsFolder
      ? 'Pick the folder again to play from it — this browser can’t reopen it on its own.'
      : '';
  }
}

musicLibrary.subscribe(() => {
  renderLibraryHome();
  if (!libraryPanel) return;
  libraryPanel.setRoot({
    name: musicLibrary.root?.name || '',
    // Playable and durable are different promises: a webkitdirectory File
    // list (or a handle whose IndexedDB write failed) works now but cannot
    // be reopened after reload.
    persistable: !!musicLibrary.root?.persistable,
    trackCount: musicLibrary.tracks.length,
  });
  libraryPanel.setTracks(musicLibrary.tracks);
  libraryPanel.setScanning(musicLibrary.scanning, musicLibrary.scannedCount);
});

function openLibrary() {
  if (!libraryPanelEl) return;
  unlockAudio();
  libraryPanelEl.classList.remove('hidden');
  if (!libraryPanelEl.open) libraryPanelEl.showModal();
  libraryPanel?.focusSearch();
}

/**
 * Hide the library.
 *
 * `cancelScan` separates the two reasons the panel closes. Dismissing it --
 * the close button, Escape -- abandons a scan in flight, because closing it
 * over a large drive should stop reading the drive and not merely stop
 * showing it. Closing it to PLAY something is not that: the whole point of
 * streaming results is that you can start the first song you recognise, and
 * having that silently end the import would leave the rest of the folder
 * unscanned until someone thought to rescan it by hand.
 */
function closeLibrary({ cancelScan = true } = {}) {
  if (libraryPanelEl?.open) libraryPanelEl.close();
  libraryPanelEl?.classList.add('hidden');
  if (cancelScan) musicLibrary.cancel();
  autoTagAbort?.abort?.();
  autoTagAbort = null;
}

/** Turn a stored track back into the drop that the whole load path already
 *  understands, so a library play and a dropped file are the same thing
 *  from here on. */
async function playLibraryTrack(track, { automaticTicket = null, continuationWorldId = null } = {}) {
  if (!track) return;
  if (automaticTicket && !continuousPlayback.isCurrent(automaticTicket)) return;
  if (!automaticTicket) unlockAudio();
  const selection = beginAudioSelection('library', automaticTicket);
  const root = musicLibrary.root;
  const cancelAutomatic = () => audioSelections.cancel(selection);
  automaticTicket?.signal.addEventListener('abort', cancelAutomatic, { once: true });
  let automaticStarted;
  const started = automaticTicket ? new Promise(resolve => { automaticStarted = resolve; }) : null;
  const aborted = () => automaticStarted?.({ status: 'cancelled' });
  automaticTicket?.signal.addEventListener('abort', aborted, { once: true });
  try {
    // A remembered library with no live handle: one click gets it back rather
    // than making the player hunt for the folder button.
    if (!automaticTicket && !musicLibrary.playable && musicLibrary.root?.handle) {
      if (!await musicLibrary.grantAccess()) {
        showErrorBanner('Allow access to your music folder to play from the library.');
        return;
      }
    }
    if (!audioSelections.isCurrent(selection) || musicLibrary.root !== root) return;
    const file = await musicLibrary.openFile(track);
    if (!audioSelections.isCurrent(selection) || musicLibrary.root !== root) return;
    if (!file) {
      if (automaticTicket) return false;
      showErrorBanner(musicLibrary.playable
        ? `“${displayTitle(track)}” isn’t where the library remembers it. Rescan the folder to catch up.`
        : 'Pick your music folder again to play from the library.');
      return;
    }
    // The scan keeps running: playing the first track you recognise is the
    // reason the rows stream in at all.
    closeLibrary({ cancelScan: false });
    const loaded = await handleFiles([file], { selection, localTrack: track,
      playbackOptions: continuationWorldId ? { automaticTicket, continuationWorldId, onAutomaticStart: automaticStarted } : null });
    if (loaded !== true || !audioSelections.isCurrent(selection)) return false;
    const result = automaticTicket ? await started : true;
    if (audioSelections.isCurrent(selection) && (!automaticTicket || result?.status === 'ready')) lastLibraryTrackId = track.key;
    return result;
  } finally {
    automaticTicket?.signal.removeEventListener('abort', cancelAutomatic);
    automaticTicket?.signal.removeEventListener('abort', aborted);
  }
}

async function chooseMusicFolder() {
  if (!musicLibrary.persistable) {
    if (!fallbackUsesFiles && libraryFolderInputEl) {
      libraryFolderInputEl.setAttribute('webkitdirectory', '');
      libraryFolderInputEl.setAttribute('directory', '');
      libraryFolderInputEl.removeAttribute('accept');
    }
    // Folder chooser support can differ from ordinary file selection.
    if (fallbackUsesFiles) openFilePicker(libraryFolderInputEl);
    else folderChooser.open(libraryFolderInputEl, () => {
      showErrorBanner('This browser could not open a folder chooser. Select music files instead.');
    });
    return;
  }
  try {
    await musicLibrary.pickFolder({
      // The picker has closed and the walk is about to start: open the
      // library NOW. It used to open only once the scan finished, which on
      // a real music folder is minutes of a screen that looks like the
      // button did nothing.
      // The status line is the panel's own: see LibraryPanel.setScanning,
      // which has the folder name and the running total together.
      onRootChosen: () => openLibrary(),
    });
  } catch (err) {
    console.warn('[library] folder scan failed', err);
    showErrorBanner('Could not read that folder: ' + (err?.message || err));
  } finally {
    libraryPanel?.render();
    syncFolderControls();
  }
  // Audio is booted after the picker, never before it: constructing the
  // engine takes time the browser counts against the gesture that opened
  // the picker.
  unlockAudio();
}

async function rescanLibrary() {
  libraryPanel?.setBusy(true, 'Rescanning…');
  try {
    if (!musicLibrary.playable && !await musicLibrary.grantAccess()) {
      showErrorBanner('Allow access to your music folder to rescan it.');
      return;
    }
    await musicLibrary.rescan();
  } finally {
    libraryPanel?.setBusy(false);
    libraryPanel?.render();
  }
}

async function forgetLibrary() {
  await musicLibrary.forget();
  libraryPanel?.render();
  closeLibrary();
}

async function runAutoTag() {
  const pending = untaggedTracks(musicLibrary.tracks).length;
  if (!pending) {
    libraryPanel?.setStatus('Every track already has a title and artist.');
    return;
  }
  autoTagAbort?.abort?.();
  autoTagAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;
  libraryPanel?.setBusy(true, `Looking up ${pending.toLocaleString()} tracks…`);
  try {
    const tagged = await musicLibrary.autoTag({
      signal: autoTagAbort?.signal || null,
      // One per second is MusicBrainz's published rate for anonymous
      // clients, so a big folder is minutes of work. Saying how far along
      // it is turns that from a hang into progress.
      onProgress: (done, total, found) => libraryPanel?.setStatus(
        `Looking up tags… ${done.toLocaleString()} of ${total.toLocaleString()} (${found.toLocaleString()} found)`,
      ),
    });
    libraryPanel?.setBusy(false);
    libraryPanel?.setStatus(tagged
      ? `Tagged ${tagged.toLocaleString()} of ${pending.toLocaleString()} tracks.`
      : 'No matches found for those tracks.');
  } catch (err) {
    console.warn('[library] auto-tag failed', err);
    libraryPanel?.setBusy(false);
    libraryPanel?.setStatus('Tag lookup failed — check your connection and try again.');
  } finally {
    autoTagAbort = null;
  }
}

libraryOpenBtnEl?.addEventListener('click', openLibrary);
libraryFolderBtnEl?.addEventListener('click', chooseMusicFolder);
// Was a <label> wrapping #libraryFolderInput; same bypass, same fix.
libraryFolderFallbackEl?.addEventListener('click', chooseMusicFolder);
libraryFolderInputEl?.addEventListener('change', async (e) => {
  // Copy BEFORE clearing: `e.target.files` is a live FileList view of the
  // input, so resetting the value empties the list the scan is about to
  // read. Clearing is still required, or re-picking the same folder never
  // fires `change` again.
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length) return;
  unlockAudio();
  libraryPanel?.setBusy(true, 'Reading folder…');
  try {
    await musicLibrary.adoptFileList(files, { onRootChosen: () => openLibrary() });
  } catch (err) {
    console.warn('[library] file selection failed', err);
    showErrorBanner('Could not read those music files: ' + (err?.message || err));
  } finally {
    libraryPanel?.setBusy(false);
    libraryPanel?.render();
  }
});

// A modal <dialog> handles Escape itself. All this has to do is make sure
// the dismissal runs the same teardown a click on the close button does --
// otherwise Escape would leave a scan reading a ten-thousand-track drive.
libraryPanelEl?.addEventListener('cancel', (e) => {
  e.preventDefault();
  closeLibrary();
});

// Some Android browsers expose a folder chooser that their file manager
// cannot actually complete. Keep an ordinary multi-select route alongside it.
if (/Android/i.test(navigator.userAgent) && !musicLibrary.persistable && !fallbackUsesFiles && libraryFolderInputEl) {
  const selectFilesBtn = document.createElement('button');
  selectFilesBtn.type = 'button';
  selectFilesBtn.className = 'ghostbtn libraryFolderBtn';
  selectFilesBtn.textContent = 'Select music files instead';
  selectFilesBtn.addEventListener('click', () => {
    libraryFolderInputEl.removeAttribute('webkitdirectory');
    libraryFolderInputEl.removeAttribute('directory');
    libraryFolderInputEl.accept = '.mp3,.wav,.flac,.ogg,.m4a,.aac,audio/*';
    openFilePicker(libraryFolderInputEl);
  });
  libraryFolderFallbackEl?.after(selectFilesBtn);
}
syncFolderControls();
renderLibraryHome();
musicLibrary.init().catch((err) => console.warn('[library] could not be loaded', err));

// ===================================================================
// VIDEO EXPORT
//
// Recording the show to a file. The interesting problem is not capture --
// MediaRecorder does that -- it is sync, and why a recording has it when a
// mirrored or projected screen does not: here the picture and the sound are
// two tracks stamped from one clock, so a show choreographed to the beat
// stays on it. On a car head unit fed by a projection dongle they arrive by
// different paths with independent latency, which is what the Bluetooth
// trim in the HUD exists to fight. A file does not need the trim.
//
// The other thing this owns is honesty about the format. See VideoExport.js:
// `MediaRecorder.isTypeSupported('video/mp4')` can answer yes and then hand
// back VP9 in an MP4 wrapper, which a head unit refuses. What the player is
// told comes from the bytes of the finished file, not the extension.
// ===================================================================

// Frame-by-frame export is separate from the retired real-time recorder below.
// It uses the same immutable performance and fixed clock as offline rendering.
const videoDialog = document.getElementById('videoExportDialog');
const videoStatus = document.getElementById('videoExportStatus');
const videoProgress = document.getElementById('videoExportProgress');
const videoStart = document.getElementById('videoExportStart');
const videoCancel = document.getElementById('videoExportCancel');
const videoResolution = document.getElementById('videoExportResolution');
const videoFps = document.getElementById('videoExportFps');
const videoDownload = document.getElementById('videoExportDownload');
let videoDownloadUrl = null;
syncVideoOutputSettings();

function videoOutputSettings() {
  return resolveMp4ExportSettings({ resolutionId: settings.get('mp4Resolution'), fps: settings.get('mp4Fps') });
}
function syncVideoOutputSettings() {
  const output = videoOutputSettings();
  videoResolution.value = output.resolutionId;
  videoFps.value = String(output.fps);
  const durationMs = lastAudioBuffer ? lastAudioBuffer.length / lastAudioBuffer.sampleRate * 1000 : 0;
  document.getElementById('videoExportSummary').textContent = `${output.width} × ${output.height} · ${output.fps} fps`
    + (durationMs ? ` · ${formatDuration(durationMs)} · about ${formatBytes(estimateMp4ExportBytes(output, durationMs))}` : ' · Load a song first');
  videoStart.disabled = videoExportSession.busy || !lastAudioBuffer || !lastTimelineData;
}
function syncVideoExportState(state) {
  document.getElementById('videoExportFields').disabled = state.busy;
  videoStart.disabled = state.busy || !lastAudioBuffer || !lastTimelineData;
  videoCancel.hidden = !state.busy;
  document.getElementById('videoExportClose').textContent = state.busy ? 'Cancel export' : 'Close';
  videoProgress.hidden = !state.busy;
  videoProgress.value = state.progress || 0;
  const messages = { preparing: 'Preparing the complete song and checking H.264/AAC support…',
    encoding: `Rendering frame ${state.frame || 0} of ${state.totalFrames || '…'} · ${Math.floor((state.progress || 0) * 100)}%`,
    finalizing: 'Finishing the MP4…', restoring: 'Restoring playback…',
    cancelled: 'Export cancelled. Playback restored.', complete: 'MP4 ready.', error: state.error };
  videoStatus.textContent = messages[state.phase] || '';
  syncCameraStudio();
}
function openVideoExport() {
  continuousPlayback.cancel();
  if (displayDialog?.open) displayDialog.close();
  syncVideoOutputSettings();
  if (!videoExportSession.busy) videoStatus.textContent = lastAudioBuffer
    ? 'Your current scene, camera, seed and detail settings will be used for the whole song.'
    : 'Load a song with audio, then open Export video again.';
  if (!videoDialog.open) videoDialog.showModal();
}
for (const id of ['videoExportBtn', 'completeVideoExportBtn']) {
  document.getElementById(id)?.addEventListener('click', openVideoExport);
}
videoResolution.addEventListener('change', () => {
  settings.set('mp4Resolution', videoResolution.value);
  syncVideoOutputSettings();
});
videoFps.addEventListener('change', () => {
  settings.set('mp4Fps', Number(videoFps.value));
  syncVideoOutputSettings();
});
videoDialog.addEventListener('keydown', event => event.stopPropagation());
videoDialog.addEventListener('cancel', event => {
  if (videoExportSession.busy) { event.preventDefault(); videoExportSession.cancel(); }
});
document.getElementById('videoExportClose').addEventListener('click', () => {
  if (videoExportSession.busy) videoExportSession.cancel(); else videoDialog.close();
});
videoCancel.addEventListener('click', () => videoExportSession.cancel());
videoStart.addEventListener('click', () => { renderSongMp4(); });

async function renderSongMp4() {
  if (videoExportSession.busy || reelSaver.busy || snapshotBusy || bulkExportArmed) return;
  if (!lastAudioBuffer || !lastTimelineData) { videoStatus.textContent = 'Load a song with audio before exporting.'; return; }
  const data = lastTimelineData, audioBuffer = lastAudioBuffer, generation = loadGen;
  const settings = videoOutputSettings();
  const studio = normalizeCameraStudioSettings(cameraStudioSettings);
  const display = { ...displayPrefs }, qualityLevel = renderQualityLevel(generalQuality);
  const filename = mp4ExportFileName({ songName: sessionSongName(data, lastSongName), settings });
  // Invoke the picker during the click's user activation. The writable itself
  // is opened after codec/analysis readiness, and aborted on unsuccessful work.
  let fileChoice;
  try {
    fileChoice = typeof window.showSaveFilePicker === 'function' ? window.showSaveFilePicker({
      suggestedName: filename, types: [{ description: 'MP4 video', accept: { 'video/mp4': ['.mp4'] } }],
    }) : Promise.resolve(null);
    fileChoice.catch(() => {});
  } catch (error) { videoStatus.textContent = error.message; return; }
  continuousPlayback.cancel();
  videoDownload.hidden = true;
  let restore = null, ownSim = null, touched = false, writable = null, encoderOwnsFile = false;
  const isCurrent = () => loadGen === generation && lastTimelineData === data && (!ownSim || sim === ownSim || !sim);
  const check = signal => { if (signal.aborted || !isCurrent()) throw new DOMException('Video export cancelled.', 'AbortError'); };
  try {
    const result = await videoExportSession.run({ isCurrent,
      prepare: async signal => {
        const handle = await waitForExport(fileChoice, signal);
        check(signal);
        if (!handle && estimateMp4ExportBytes(settings, audioBuffer.duration * 1000) > MAX_MP4_BUFFER_BYTES)
          throw Error('This export exceeds the 512 MiB encoded-output limit. Choose a smaller resolution or use a browser that can save directly to a file.');
        await waitForExport(checkMp4ExportSupport({ settings, audioBuffer }), signal);
        if (fullAnalysisPending) await waitForExport(fullAnalysisPending, signal);
        check(signal);
        if (identityProvisional(data)) throw Error('The whole-song analysis is not ready. Try again after analysis finishes.');
        if (data.returningRangePending) {
          // Playback can admit a slow stage throughout the song. The export
          // can use its recorded catalog itinerary if the download stalls.
          let timeout;
          try {
            await waitForExport(Promise.race([data.returningRangeReady, new Promise(resolve => {
              timeout = setTimeout(resolve, IDENTITY_TERRAIN_GIVE_UP_MS);
            })]), signal);
          } finally { clearTimeout(timeout); }
        }
        if (data.terrain?.whenAll) await waitForExport(data.terrain.whenAll, signal);
        check(signal);
        restore = { terrainTourState: captureTourTerrainState(data.terrain), worldId: data.worldId,
          hadChapter: Object.hasOwn(data, 'chapterState'), chapterState: data.chapterState,
          cameraRun, activeCameraSchedule, cameraTourMode: currentCameraTourMode(),
          hadCameraSchedule: Object.hasOwn(data, 'cameraSchedule'), cameraSchedule: data.cameraSchedule,
          hadRangeNarrative: Object.hasOwn(data, 'rangeNarrative'), rangeNarrative: data.rangeNarrative,
          lastStartExtra, lastSongSeed, paused, running, atMs: Math.max(0, audioEngine.nowMs),
          loaderHidden: loaderEl.classList.contains('hidden'), ctxRunning: audioEngine.ctx.state === 'running',
          gain: audioEngine.master.gain.value, studio, hudInFrame: renderer?.hudInFrame,
        };
        if (handle) writable = await handle.createWritable();
        check(signal);
        touched = true;
        beginBulkExport({ width: settings.width, height: settings.height, presentation: display, qualityLevel,
          cameraSchedule: restore.cameraRun?.scheduleFor(cameraScheduleKey()) || null,
          cameraTourMode: restore.cameraTourMode, cameraStudio: studio });
        ownSim = sim;
        running = false; syncKeepAwake(); syncCameraStudio();
        hudEl.classList.add('hidden'); rangeNavigationEl?.classList.add('hidden');
        if (rangePresentation) await waitForExport(rangePresentation.whenReady({ timeoutMs: 120000 }), signal);
        check(signal);
        return { settings, writable };
      },
      encode: async (context, { signal, onProgress }) => {
        encoderOwnsFile = true;
        return exportMp4({ canvas, audioBuffer, ...context, signal, onProgress,
          renderFrame: async timeMs => {
            check(signal);
            let frame = renderExportFrame(timeMs);
            if (rangePresentation && await waitForExport(rangePresentation.settle({ timeoutMs: 120000 }), signal)) {
              check(signal); frame = renderExportFrame(timeMs);
            }
            check(signal); return frame;
          },
        });
      },
      restore: async () => {
        if (!touched || !restore) return;
        endReelRender(data, restore);
        if (restore.running) {
          startTimeline(data, { ...restore.lastStartExtra, songSeed: restore.lastSongSeed, playBuffer: audioBuffer,
            startAtMs: Math.min(restore.atMs, audioBuffer.duration * 1000 - 1), preservePause: restore.paused,
            cameraRunIntent: 'preserve', keepUserCamera: true, cameraStudioSettings: restore.studio });
          ownSim = sim;
          renderer.hudInFrame = restore.hudInFrame;
          await renderReadyPromise;
          if (loadGen !== generation || lastTimelineData !== data || sim !== ownSim) return;
          if (restore.paused) { paused = true; await audioEngine.ctx.suspend(); updatePauseButtonUI(); }
          if (Number.isFinite(restore.gain)) audioEngine.master.gain.value = restore.gain;
        }
        syncCameraStudio();
      },
      discard: async () => {
        // A newer load may fail before it builds a replacement simulation.
        // Release the old export's stage in that case, without rebuilding its
        // song or touching a renderer that a newer selection already owns.
        if (!touched || (sim && sim !== ownSim)) return;
        bulkExportArmed = false; bulkExportSize = null; bulkPresentation = null;
        stopTimeline({ preservePause: true });
        paused = false;
        if (audioEngine?.ctx?.state === 'suspended') await audioEngine.ctx.resume();
        updatePauseButtonUI(); fitCanvas(); syncCameraStudio();
      },
    });
    if (!result) return;
    if (result.blob) {
      if (videoDownloadUrl) URL.revokeObjectURL(videoDownloadUrl);
      videoDownloadUrl = URL.createObjectURL(result.blob);
      videoDownload.href = videoDownloadUrl; videoDownload.download = filename;
      videoDownload.hidden = false; videoDownload.click();
    }
    videoStatus.textContent = `${result.blob ? 'MP4 ready to save' : 'MP4 saved'} · ${result.width} × ${result.height} · ${result.fps} fps · ${result.frames.toLocaleString()} frames with music · ${formatBytes(result.bytes)}`;
  } catch (error) { videoStatus.textContent = `Export failed: ${error.message || error}`; }
  finally {
    if (writable && !encoderOwnsFile) { try { await writable.abort(); } catch { /* The file was never committed. */ } }
  }
}

const recordBtnEl = document.getElementById('recordBtn');
const recordStatusEl = document.getElementById('recordStatus');
const cancelExportBtn = document.getElementById('cancelExportBtn');
// Video recording is no longer offered. Keep legacy playback hooks inert while
// the capture pipeline remains available to offline tooling.
const exportSetup = { snapshot: () => null, setBusy: () => {}, setDuration: () => {},
  render: () => {}, candidate: null, toggle: { checked: false } };
const exportNoteEl = document.getElementById('exportNote');


let songRecorder = null;
let recordingFinalization = null;
let fullSongRecording = false;
/** Mid-song capture waits until the live presentation lead has been paid
 * down without rewinding simulation time. */
let pendingCaptureOptions = null;
/** The last object URL handed out, revoked when the next one replaces it. */
let lastExportUrl = null;

/** Keep recorder timestamps aligned with a transport held for real terrain.
 * A replacement preparation inherits the hold; it never resumes the old
 * session while new world construction is still in progress. */
function holdRecordingForTerrain() {
  if (!songRecorder?.recording) { terrainRecordingHold = null; return; }
  if (terrainRecordingHold?.recorder === songRecorder) { terrainRecordingHold.ready = false; return; }
  const resume = songRecorder.holdForPreparation();
  terrainRecordingHold = resume ? { recorder: songRecorder, resume, ready: false } : null;
  // If the platform refuses a pause, save the recording at its current
  // endpoint instead of silently adding the terrain wait to the file.
  if (!resume && !songRecorder.paused) finishRecording();
}

function resumeRecordingAfterTerrain() {
  const held = terrainRecordingHold;
  if (!held?.ready || paused) return;
  terrainRecordingHold = null;
  if (songRecorder === held.recorder) held.resume();
}

/** The recorder needs the audio graph, so it cannot exist before bootAudio.
 *  Built once and reused: the master-bus tap is connected per recording and
 *  released again when each one ends. */
function ensureRecorder() {
  if (songRecorder || !audioEngine?.ctx) return songRecorder;
  songRecorder = new SongRecorder({
    stage: canvas,
    audioContext: audioEngine.ctx,
    audioSource: audioEngine.master,
    onAutoStop: (message) => { showErrorBanner(`${message || 'Recording stopped.'} A partial video will be saved.`); finishRecording(); },
  });
  return songRecorder;
}

function beginRecorder(options) {
  const recorder = ensureRecorder();
  if (!recorder) { showErrorBanner('Start a song before recording.'); return false; }
  if (!recorder.start({ ...(typeof options === 'string' ? { presetId: options } : { settings: options }),
    initialFrame: renderer?.getCaptureSource(), deferFirstFrame: true })) {
    showErrorBanner(recorder.error || 'This browser cannot record video.');
    captureClock.release(audioEngine?.nowMs || 0);
    syncRecordUI();
    return false;
  }
  recordReadoutAtMs = 0;
  syncRecordUI();
  return true;
}

function startRecording(options = exportSetup.settings) {
  const recorder = ensureRecorder();
  if (!recorder?.candidate) {
    showErrorBanner('This browser cannot record video.');
    return false;
  }
  if (captureClock.captureReady) return beginRecorder(options);
  pendingCaptureOptions = options;
  captureClock.arm(audioEngine?.nowMs || 0);
  syncRecordUI();
  return true;
}

/** Stop, save, and say what it turned out to be. Fire-and-forget: nothing
 *  on screen waits for a file to finish writing. */
function finishRecording() {
  const recorder = songRecorder;
  if (pendingCaptureOptions) {
    pendingCaptureOptions = null;
    captureClock.release(audioEngine?.nowMs || 0);
    syncRecordUI();
    return;
  }
  if (!recorder?.recording) return;
  fullSongRecording = false;
  captureClock.release(audioEngine?.nowMs || 0);
  // Finalization may finish after another song has been selected.
  const recordingData = lastTimelineData;
  const recordingName = sessionSongName(recordingData, lastSongName);
  recordingFinalization = recorder.stop({ drain: true }).then((result) => {
    syncRecordUI();
    if (!result) {
      setExportNote(recorder.stopReason === 'error' && recorder.error
        ? `Recording failed before anything was saved: ${recorder.error}`
        : 'Nothing was captured — the recording was too short to save.', 'isWarning');
      return;
    }
    const fileName = exportFileName({
      songName: recordingName,
      presetId: result.preset?.id,
      ext: result.candidate?.ext || 'mp4',
    });
    downloadBlob(result.blob, fileName);
    const notice = document.getElementById('exportSaved');
    const cadence = result.capture ? ` · ${Math.round(result.capture.averageFps)}/${result.capture.requestedFps} fps drawn` : '';
    const early = describeEarlyStop(result);
    notice.textContent = early
      ? `${early.title} · ${early.detail} · ${describeResult(result)}`
      : `Video saved · ${describeResult(result)}${cadence}`;
    notice.hidden = false;
    setTimeout(() => { notice.hidden = true; }, 12000);
    setExportNote(
      early ? `${early.title}: ${fileName} — ${early.detail} ${describeResult(result)}` : `Saved ${fileName} — ${describeResult(result)}`,
      early?.tone || (result.codec && result.codec !== 'H.264' ? 'isWarning' : 'isResult'),
    );
  }).catch((err) => {
    console.error('[export] failed', err);
    showErrorBanner('Could not save the recording: ' + (err?.message || err));
    syncRecordUI();
  });
  syncRecordUI();
  return recordingFinalization;
}

function abortRecording(message) {
  fullSongRecording = false;
  const active = songRecorder?.recording || pendingCaptureOptions;
  pendingCaptureOptions = null;
  songRecorder?.cancel();
  if (!active) return;
  captureClock.release(audioEngine?.nowMs || 0);
  setExportNote(message, 'isWarning');
  syncRecordUI();
}

function downloadBlob(blob, fileName) {
  try {
    if (lastExportUrl) URL.revokeObjectURL(lastExportUrl);
    lastExportUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = lastExportUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } catch (err) {
    console.error('[export] could not offer the download', err);
    showErrorBanner('The video was recorded but could not be saved automatically.');
  }
}

function setExportNote(text, className = '') {
  if (!exportNoteEl) return;
  exportNoteEl.textContent = text;
  exportNoteEl.classList.toggle('isResult', className === 'isResult');
  exportNoteEl.classList.toggle('isWarning', className === 'isWarning');
}

function syncRecordUI() {
  const arming = !!pendingCaptureOptions;
  const active = !!songRecorder?.recording;
  const finalizing = !!songRecorder?.finalizing;
  const busy = active || arming || finalizing;
  recordBtnEl?.setAttribute('aria-pressed', String(active || arming));
  recordBtnEl?.setAttribute('title', active
    ? 'Stop recording and save the video'
    : arming ? 'Cancel recording before capture begins'
    : 'Record the show to a video file from this moment. Press again to stop and save.');
  recordStatusEl?.classList.toggle('hidden', !active && !arming);
  if (arming && recordStatusEl) recordStatusEl.textContent = 'Aligning capture…';
  if (recordBtnEl) recordBtnEl.disabled = finalizing;
  exportSetup.setBusy(busy);
  cancelExportBtn?.classList.toggle('hidden', !active && !arming);
  for (const control of [rangeSeekEl, document.getElementById('rangeRestart')]) if (control) control.disabled = busy;
}

/** Elapsed time and file size while recording.
 *
 *  Called from the render loop but throttled to twice a second: the readout
 *  is seconds and megabytes, so writing it sixty times a second would be
 *  fifty-nine layout invalidations nobody can read, during the one part of
 *  the app that is already spending every frame it has. */
const RECORD_READOUT_MS = 500;
let recordReadoutAtMs = 0;

function updateRecordReadout(tRaf = 0) {
  if (!recordStatusEl || !songRecorder?.recording) return;
  if (tRaf < recordReadoutAtMs) return;
  recordReadoutAtMs = tRaf + RECORD_READOUT_MS;
  // Size only once there is one. Chromium's MP4 muxer can hold everything
  // until the recording stops rather than emitting per timeslice, and a
  // readout sitting on "0 B" thirty seconds in reads as broken when it is
  // merely early.
  const stats = songRecorder.captureStats;
  const elapsed = `${formatElapsed(songRecorder.elapsedMs)} · ${Math.round(stats.averageFps)}/${stats.requestedFps} fps drawn`;
  recordStatusEl.textContent = songRecorder.bytes > 0
    ? `${elapsed} · ${formatBytes(songRecorder.bytes)}`
    : elapsed;
}

recordBtnEl?.addEventListener('click', () => {
  if (songRecorder?.recording || pendingCaptureOptions) finishRecording();
  else if (!songRecorder?.finalizing) startRecording();
});
cancelExportBtn?.addEventListener('click', () => {
  abortRecording('Export cancelled.');
  backToTitle();
});

syncRecordUI();

// The title has a presentation owner before there is a song simulation.
if (!window.__SMW) window.__SMW = {
  setFixtureLevel,
  get settings() { return settings.describe(); },
  get fixtureLevel() { return fixturePerfLevel; },
  get frameRates() { return { presented: presentedFps.fps, callback: fpsEma, renderedFrames, lastRenderAtMs }; },
  get lastFrameTiming() { return lastFrameTiming ? { ...lastFrameTiming } : null; },
  get sceneIdentity() { return sceneIdentitySnapshot(); },
  get playbackState() { return { running, paused, preparing: playbackPreparing, status: renderPlayback.status }; },
  get presentationDiagnostics() { return titlePresentation?.diagnostics; },
  get displayPrefs() { return { ...displayPrefs }; },
  get rangeRenderer() { return rangePresentation?.mode || rangeMode.mode; },
  get rangeState() { return rangeStateSnapshot(); },
  get rangeTourStatus() { return currentTourControlState(); },
  get continuousPlaybackState() { return { ...continuousPlayback.snapshot, ...playbackPrefs,
    currentTrackId: lastLibraryTrackId, trackCount: musicLibrary.tracks.length }; },
};

// Public Plex endpoint configuration loads independently of local startup.
let plexSource = null;
let plexPanel = null;
let plexSelection = null;
let plexRetry = null;
async function selectPlexTrack(ratingKey) {
  const selection = beginAudioSelection('plex');
  plexSelection = selection;
  plexRetry = null;
  plexPanel.setLoading('Downloading recording…');
  selection.signal.addEventListener('abort', () => {
    if (plexSelection === selection) { plexPanel.setLoading('Load cancelled.', false); plexSelection = null; plexRetry = null; }
  }, { once: true });
  try {
    const result = await plexSource.loadTrack(ratingKey, {
      signal: selection.signal,
      onProgress: ({ receivedBytes, totalBytes }) => {
        if (!audioSelections.isCurrent(selection)) return;
        const amount = totalBytes ? `${Math.round(receivedBytes / totalBytes * 100)}%` : `${(receivedBytes / 1048576).toFixed(1)} MiB`;
        plexPanel.setLoading(`Downloading recording… ${amount}`);
      },
    });
    if (!audioSelections.isCurrent(selection)) return;
    plexPanel.setLoading('Preparing recording…');
    const loaded = await handleFiles([result.file], { selection, sourceMetadata: result.sourceMetadata, onPrepared: () => plexPanel.close() });
    if (loaded === false && audioSelections.isCurrent(selection)) throw new Error('This browser could not decode or prepare the recording. Choose another track, or try again.');
    if (audioSelections.isCurrent(selection)) plexPanel.setLoading('', false);
  } catch (error) {
    if (!audioSelections.isCurrent(selection)) return;
    plexPanel.setLoading(error.message || 'Could not load this recording.', false);
    plexRetry = { selection, ratingKey };
    plexPanel.retry.hidden = false;
    plexPanel.lastAction = () => {
      if (plexRetry?.selection === selection && audioSelections.isCurrent(selection)) selectPlexTrack(ratingKey);
    };
  }
}
async function initializePlex() {
  try {
    const response = await fetch(new URL('./config/plex.json', import.meta.url), { credentials: 'omit', signal: AbortSignal.timeout(5000) });
    if (!response.ok) return;
    const config = await response.json();
    if (config.version !== 1 || !config.apiBase || Object.keys(config).some(key => !['version', 'apiBase'].includes(key))) return;
    plexSource = new PlexSource({ apiBase: config.apiBase });
    plexPanel = new PlexLibraryPanel({
      root: document.getElementById('plexLibraryPanel'), source: plexSource,
      onUnlockAudio: unlockAudio, onSelectTrack: selectPlexTrack,
      onCancelLoad: () => {
        if (!plexSelection || !audioSelections.isCurrent(plexSelection)) return;
        audioSelections.cancel(plexSelection);
        if (!running) backToTitle();
      },
    });
    for (const id of ['plexOpenBtn', 'plexMusicBtn', 'plexAuditionBtn']) {
      const button = document.getElementById(id);
      button.classList.remove('hidden');
      button.addEventListener('click', () => plexPanel.open(button));
    }
  } catch { /* Optional service configuration never blocks normal audio. */ }
}
initializePlex();
