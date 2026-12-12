// Front-screen and playback regression. Run against a local server with a
// separate headless browser; evidence stays in the ignored smoke directory.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const url = process.argv[2] || 'http://127.0.0.1:8091';
const out = path.resolve(process.argv[3] || '.smoke/start-screen');
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH, headless: true,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const errors = [], checks = [];
page.on('pageerror', e => errors.push(e.message));
const check = (name, actual) => { assert.ok(actual, name); checks.push(name); console.log('PASS', name); };
page.on('console', m => { if (m.type() === 'error') console.warn(m.text()); });
const pick = async (selector, files) => {
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.locator(selector).click()]);
  check(selector + ' opens a multi-select picker', picker.isMultiple());
  await picker.setFiles(files);
};
const playing = () => page.waitForFunction(() => {
  const s = window.__SMW;
  return s?.sim && s.sim !== window.__previousSim && s.audioEngine?.playing
    && s.playbackState.running && s.renderReadiness?.status === 'ready' && s.audioEngine.nowMs > 500;
}, null, { timeout: 90_000 });
const stop = async () => {
  await page.evaluate(() => { window.__previousSim = window.__SMW.sim; });
  await page.locator('#stage').click({ position: { x: 35, y: 250 } });
  await page.locator('#stopBtn').click();
  await page.locator('#loader').waitFor({ state: 'visible' });
};
const screenshot = name => page.screenshot({ path: path.join(out, name + '.png') });
try {
  const target = new URL(url);
  target.searchParams.set('rangeRenderer', 'legacy');
  target.searchParams.set('lyrics', '0');
  // Some Android/embedded browsers advertise persistent folder access but
  // reject it on a real tap. Verify the directory fallback and normal files.
  await page.addInitScript(() => {
    window.showDirectoryPicker = async () => { throw new DOMException('Blocked by host', 'SecurityError'); };
  });
  await page.goto(target.href);
  check('video and generated sample controls are absent', await page.locator('#exportSetup, #videoExportBtn, #videoExportDialog, #recordBtn, #demoBtn').count() === 0);
  check('no empty-library controls', !await page.locator('#randomSongBtn').isVisible());
  await screenshot('start');
  await page.locator('#titleSettings').evaluate(el => { el.open = true; });
  await page.locator('#display-pixelGrid').selectOption('classic');
  await page.reload();
  check('chosen pixel grid persists', await page.locator('#display-pixelGrid').inputValue() === 'classic');

  const folder = path.join(out, 'music');
  await fs.mkdir(folder, { recursive: true });
  const firstFile = path.join(folder, 'first.wav'), secondFile = path.join(folder, 'second.wav');
  for (const [file, bpm] of [[firstFile, '120'], [secondFile, '90']]) {
    execFileSync(process.execPath, ['tools/gen-test-wav.mjs', file, bpm, '30']);
  }
  await fs.writeFile(path.join(folder, 'notes.txt'), 'ignore this non-audio file');
  await page.locator('#libraryFolderBtn').click();
  check('denied directory handles fall back to a one-time import', await page.locator('#libraryFolderFallback').isVisible());
  await page.locator('#errorBannerClose').click();
  await pick('#libraryFolderFallback', folder);
  await page.waitForFunction(() => document.querySelectorAll('#libraryRecent .recentChip').length === 2);
  check('folder import filters non-audio files', await page.locator('#libraryPanel .libraryRow').count() === 2);
  await screenshot('folder');
  await page.getByRole('button', { name: 'Close library', exact: true }).click();
  await screenshot('returning');
  const playRandom = async () => {
    await page.locator('#randomSongBtn').click();
    await playing();
    return page.evaluate(() => window.__SMW.continuousPlaybackState.currentTrackId);
  };
  const first = await playRandom();
  await screenshot('playing');
  await stop();
  const second = await playRandom();
  check('random song avoids repeating the last library track', !!first && !!second && first !== second);
  await stop();

  await pick('#pickPlaylistBtn', [firstFile, secondFile]);
  await page.waitForFunction(() => document.querySelectorAll('#libraryPanel[open] .libraryRow').length === 2);
  await page.getByRole('button', { name: 'Close library', exact: true }).click();
  await page.locator('#shufflePlayback').uncheck();
  await page.locator('#continuousPlayback').check();
  await page.locator('#libraryRecent .recentChip').first().click();
  await playing();
  const current = await page.evaluate(() => {
    const s = window.__SMW;
    s.seek(s.durationMs - 1200);
    return s.continuousPlaybackState.currentTrackId;
  });
  await page.waitForFunction(key => {
    const s = window.__SMW;
    return s?.continuousPlaybackState?.currentTrackId !== key && s?.audioEngine?.playing && s.audioEngine.nowMs > 800;
  }, current, { timeout: 90_000 });
  check('make playlist advances to the next song', await page.evaluate(() => window.__SMW.continuousPlaybackState.trackCount === 2));
  await stop();
  await pick('#browseBtn', firstFile);
  await playing();
  check('ordinary file playback still works after changing folders and playlists', await page.evaluate(() => window.__SMW.audioEngine.nowMs > 0));
  await stop();
  await page.setViewportSize({ width: 390, height: 844 });
  await screenshot('mobile-start');
  check('mobile layout has no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#loader').scrollWidth <= innerWidth));
  check('no uncaught page errors', errors.length === 0);
} catch (error) {
  await screenshot('failure');
  console.error(await page.evaluate(() => ({ state: window.__SMW?.playbackState, warning: document.querySelector('#errorBannerText')?.innerText,
    playlist: window.__SMW?.continuousPlaybackState, audio: window.__SMW?.audioEngine?.nowMs })));
  throw error;
} finally {
  await fs.writeFile(path.join(out, 'report.json'), JSON.stringify({ checks, errors }, null, 2));
  await browser.close();
}
