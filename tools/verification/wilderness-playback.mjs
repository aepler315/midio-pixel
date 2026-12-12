// Live, local-only playback probe. Count delivered frames separately from
// rAF callbacks, retain transition stalls, and inspect every active budget.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { snapshotSource, serveSnapshot } from '../lib/visual-evaluation-server.mjs';

const [audioPath, reportPath, secondsArg = '80', preset = 'desktop'] = process.argv.slice(2);
const seconds = Number(secondsArg);
assert.ok(audioPath && reportPath && Number.isFinite(seconds) && seconds > 0 && ['desktop', 'mobile'].includes(preset),
  'node tools/verification/wilderness-playback.mjs song.wav report.json [seconds] [desktop|mobile]');
const mobile = preset === 'mobile';
const source = await snapshotSource(process.cwd());
const server = await serveSnapshot(source);
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
    headless: true, args: ['--mute-audio', '--enable-gpu', '--enable-precise-memory-info',
      '--autoplay-policy=no-user-gesture-required', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])] });
  const page = await browser.newPage({ viewport: mobile ? { width: 1024, height: 600 } : { width: 1280, height: 720 },
    ...(mobile ? { hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36' } : {}) });
  const errors = [], warnings = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text());
    if (m.type() === 'warning' && warnings.length < 20) warnings.push(m.text());
  });
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    return u.origin === server.url || ['blob:', 'data:'].includes(u.protocol) ? route.continue() : route.abort();
  });
  await page.goto(server.url);
  await page.locator('#titleSettings').evaluate(el => { el.open = true; });
  const lyrics = page.locator('#lyricGroundingBtn');
  if (await lyrics.getAttribute('aria-pressed') === 'true') await lyrics.click();
  await page.locator('#titleSettings').evaluate(el => { el.open = false; });
  const started = Date.now();
  await page.locator('#fileInput').setInputFiles(audioPath);
  await page.waitForFunction(() => window.__SMW?.audioEngine?.nowMs > 0, null, { timeout: 120000 });
  const startupMs = Date.now() - started;
  const recording = await page.evaluate(async seconds => {
    const { FrameDeliveryAggregator } = await import('/src/render/FrameDelivery.js');
    const all = new FrameDeliveryAggregator(), warm = new FrameDeliveryAggregator(), inland = new FrameDeliveryAggregator();
    const start = performance.now(), samples = [];
    let last = -Infinity, viewId, viewStart, glName;
    await new Promise(resolve => {
      function tick(wallMs) {
        const smw = window.__SMW, scene = smw.sim?.biomes?.rangePresentation;
        const shown = smw.presentationDiagnostics?.frame || {};
        const sample = { wallMs, generation: smw.generation, frameId: shown.generation + '-' + shown.frameId,
          presented: !!shown.presented, attempted: shown.reason !== 'not-rendered', paused: smw.paused,
          hidden: document.hidden, capFps: smw.fpsCap };
        const elapsed = wallMs - start;
        if (viewId !== scene?.viewId) { viewId = scene?.viewId; viewStart = wallMs; }
        all.push(sample);
        if (elapsed >= 10000) warm.push(sample);
        if (viewId?.startsWith('song-range-') && wallMs - viewStart > 3000) inland.push({ ...sample, segment: viewStart });
        if (elapsed - last >= 3000) {
          last = elapsed;
          const state = smw.rangeState, budget = state.residency, diag = smw.presentationDiagnostics;
          const gl = scene?.scene?.renderer?.getContext();
          if (gl && !glName) glName = gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL || gl.RENDERER);
          samples.push({ elapsed, heardMs: smw.sim?.heardTimeMs, seed: smw.songSeed, viewId, active: state.active, reason: state.reason,
            heap: performance.memory?.usedJSHeapSize, resident: budget?.liveBytes, peak: budget?.peakBytes,
            budget: budget?.budgetBytes, overcommits: budget?.overcommits, grid: diag?.effectiveGrid?.width,
            level: smw.perfLevel, fps: smw.frameRates.presented, eye: scene?.scene?.camera?.position?.toArray() });
        }
        if (elapsed < seconds * 1000 && smw.playbackState.running) requestAnimationFrame(tick);
        else resolve();
      }
      requestAnimationFrame(tick);
    });
    return { glName, all: all.summary(), after10s: warm.summary(), settledStage: inland.summary(), samples,
      final: window.__SMW.performanceSnapshot?.() };
  }, seconds);
  const report = { preset, startupMs, browser: browser.version(), source: source.digest, ...recording, errors, warnings };
  await writeFile(reportPath, JSON.stringify(report, null, 2), { flag: 'wx' });
  console.log({ startupMs, device: recording.glName, all: recording.all.delivered, after10s: recording.after10s.delivered,
    settledStage: recording.settledStage.delivered, errors, views: [...new Set(recording.samples.map(s => s.viewId))] });
  assert.deepEqual(errors, []);
  assert.ok(recording.all.deliveredFrames > 1);
  assert.ok(recording.samples.some(s => s.active), 'No active terrain');
  assert.ok(recording.samples.every(s => !s.overcommits && !(s.resident > s.budget)), 'Graphics budget exceeded');
} finally {
  await browser?.close();
  await server.close();
}
