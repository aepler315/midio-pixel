// Exercise the real file picker, decoding and analysis in player regressions.
// The test-only score is 96 seconds long so seek checks can jump to 60 s.
import { buildDemoSong } from '../../test/fixtures/DemoSong.js';
import { renderDemoSongWav } from '../../test/fixtures/DemoSongRender.js';

let wav;
export async function loadPlaybackFixture(page) {
  wav ??= Buffer.from(renderDemoSongWav(buildDemoSong()));
  const [picker] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('#browseBtn').click(),
  ]);
  await picker.setFiles({ name: 'Playback fixture.wav', mimeType: 'audio/wav', buffer: wav });
}
