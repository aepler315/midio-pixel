# Midio Pixel

**Pixel Valley** is the default. Play a local recording to scroll past a mountain lake in 2D pixel art. The firs move past faster than the snow line. When a passage returns, watch for the same lit summit farther across the screen.

**Browse files** opens a song or synchronized stems. **Use a music folder** and **Make playlist** play separate tracks. The player uses the recording's own sound. Press **F** for fullscreen, **Space** to pause, or tap to wake the controls.

Choose a view for the next song in **Settings → Appearance → Song visualization**. Pixel Valley draws measured mountain profiles on the pixel grid. Bass opens the reflection on the water, attacks light the snow and stereo width separates two colors of reflected light. **Landscape (3D)** retains the camera tours. **Songprint 2D** follows the print in moving ink.

### Landscape (3D)

![Warm mist rising through a forested valley in Midio Pixel](docs/wilderness/inversion.png)

- **One pixel grid.** Classic is 320×180 and Detailed is 640×360. Three intermediate sizes and automatic detail growth are available. The sky, water, particles, weather, light and type share the final grid. Free motion samples fixed patches of terrain in world metres so nearby rock has broad marks and distant summits keep their contours. Presentation uses nearest-neighbour scaling.
- **A watershed for each recording.** The acoustic fingerprint seeds the scene. Songprint recurrence and phrase timing shape the terrain, select measured mountain pieces and set the flight path. Drainage cuts connected valleys. In some regions the route reaches an alpine lake, a rock narrows or a volcanic rim. Generated regions rearrange measured relief and are fictional places.
- **Weather that follows the ground.** Bands of mist gather along riverbeds and climb sheltered slopes, occasionally filling a valley to the summits. Look for small amber and turquoise lights tracing the land, changes in wind and cloud shadow, and a short violet trail at a musical arrival.
- **A moving viewpoint.** The route samples terrain ahead of playback, checks clearance over both mobile and desktop geometry, and times passes and high views to musical events. Short recordings get shorter routes. Recordings without a reliable skyline or timeline can use a catalog landscape.

See [the reference sequences and verification notes](docs/wilderness.md) for the implementation history and repeatable checks. [MIDIO_PIXEL.md](MIDIO_PIXEL.md) records the original split from [Midio-5](https://github.com/aepler315/Midio-5).

The root app uses plain JavaScript modules and Web Audio, with Canvas 2D
composition and **Range v2** WebGL2 scenery. If that scenery cannot load or
WebGL2 is unavailable, painted Range scenery keeps playback running. There
is no frontend build step for this app.

Engineering entry points: [architecture](docs/architecture.md), [visual contract](docs/visual-contract.md), [performance budget](docs/performance-budget.md), [verification commands and CI](docs/verification.md), and [agent workflow](docs/agent-workflow.md).

## Run locally

Use Node.js 24.x (the supported root toolchain, also used in CI) and npm:

```sh
npm ci
npm start
```

Root development and validation use Node.js 24.x; the locked installation enforces that version through `engine-strict`. Toolchain experiments may revise the package contract intentionally and should report their actual environment. Ridgeview has its separate package contract in
[`ridgeview/package.json`](ridgeview/package.json).

Open [localhost:8080](http://localhost:8080). The server binds to
`127.0.0.1` by default. Set `HOST=0.0.0.0` only when you intentionally need
LAN access, or set `PORT` to change the port.

1. Drop an audio file anywhere on the page, choose **Browse files**, or
   pick a music folder once and play from your library (see below).
   The picker accepts MP3, WAV, FLAC, OGG, M4A, AAC, and other audio formats
   your browser can decode.
2. Wait while the recording is pulled apart: frequency bands, onsets,
   tempo, pitch, and section structure become one song profile.
3. Playback starts once the first landscape is ready. A cold load can take
   several seconds. Slow or unsupported devices can begin on a catalog view.
4. Watch. Playback is automatic with no score or failure condition.
   Optional taps help calibrate the groove.

Several files selected or dropped together are treated as **stems of one
song**, summed for playback and analysis. Use descriptive names such as
`bass.wav`, `piano.wav`, `lead.wav`, and `vocals.wav` to help assign
musical parts. They should share a common start time. This is not a playlist.

Selecting or dropping a new recording stops current playback while it loads.
URL and library downloads keep playing the current song until the download
hands off to the loader. **Stop** returns to the upload screen.

The player accepts local recordings, folders, playlists and URL loads.
MIDI files and SoundFonts are unsupported. Song-search
controls are not exposed. The local Soulseek/free-music bridge remains for
internal or legacy use; Docker and a Soulseek account are not required for
playback. Every song plays its own audio.

### Returning summits and recurring weather

**Returning summits** and **Recurring weather** start enabled. The recording's
harmonic outline and dynamics help choose surveyed mountain shapes. When its
timing supports a measured flight, the camera follows a connected watershed.
It eases through a summit encounter with the crown just above the centre of
the frame while nearby slopes keep moving. When a musical figure returns,
light can spread from a crest onto the shoulders below as the valley mist thins.

Both controls are in **Settings → Landscape** and apply to the next song.
You can change either independently. On a slow first load, a catalog landscape
can open while the song's inland range prepares.

## Your music library

An optional **Plex library** entry can browse approved music sections and
load original recordings through a dedicated private adapter. It is disabled
by default. See [Plex setup and deployment](docs/plex-integration.md) for the
private environment inputs, public endpoint configuration, limits, and
verification steps. The adapter reads the library used by Plexamp; playback
runs in Midio's normal audio and visualizer path.

**Use a music folder** can retain a durable folder handle where the browser supports it. The library reads files from your device. If the browser rejects the folder handle, the next tap opens a directory input where available. Android browsers with limited directory support offer **Select music files** for the current visit. Use **Make playlist** to choose tracks directly.

The library sorts by title, artist, album, folder, date added, last played,
play count or length; filters as you type (`artist:radiohead`,
`folder:"kid a"`, or just words, which also match the path); and switches
between one flat list and the folders as they are on disk. **Auto-tag**
fills in titles and artists for tracks that only have a filename, using the
free MusicBrainz API at the one request per second it asks for.

Browsers with persistent directory handles can reopen the folder after permission is granted. Other browsers need it selected again. Without persistent storage, the library remains playable for the current visit. Identically named files selected from different folders retain separate track identities.

See [docs/library.md](docs/library.md) for the details.

Some in-app browsers have no file chooser at all. A `WebView` does not
implement one itself -- it asks the host app via
`WebChromeClient.onShowFileChooser()` -- so in an app that never overrides
that callback (Fermata's browser, for one) tapping **Browse files** opens
the soft keyboard and nothing else, because the click leaves the hidden
input focused. Nothing a page serves can add a chooser there. So the dead
click is detected once, suppressed from then on, and a **Load from a URL**
field is offered instead: point it at a song to play it, or at a folder to
browse what is in it. `tools/music-server.mjs` serves a music folder for
that purpose. See
[docs/chooserless-webviews.md](docs/chooserless-webviews.md).

## Offline rendering

The browser no longer offers video recording. For offline, developer-driven
batch rendering with ffmpeg, use `node tools/bulk-export.mjs --help`.

## Controls and preferences

| Control | Effect |
| --- | --- |
| Pause / Resume | Freeze or continue the performance and audio together |
| Stop | Stop playback and return to the upload screen |
| Fullscreen button | Fill the Landscape viewport at physical output dimensions; restore the saved scaling preference on exit |
| **Use a music folder** / **Select music files** | Choose a persistent folder or session files, according to browser support |
| Snapshot button | Save one current-level, live-sized PNG on Android; save the five detail levels at full HD on desktop |
| **Browse library** | Open the library: search, sort, folder view, auto-tag. `Esc` closes it |
| **Timed lyric grounding: on/off** | Enable or skip lyric lookup; remembered between sessions |
| Pixel detail | Choose a fixed grid, or enable Build pixel detail for automatic growth |
| Frame rate | Defaults to 30 FPS on mobile and 60 on desktop |
| **BT** chip | The Bluetooth delay, set by **Sync** or typed in by hand. Fades with the rest of the HUD; held open while its editor is |
| **Sync** button or `C` | Tap along with what you hear; the Bluetooth delay follows your taps, live ([docs](docs/sync-calibration.md)) |
| F / Space | Toggle fullscreen / pause playback |
| `P` | Toggle the FPS display |
| `F3` | Toggle section labels on the mountain seekbar |

On a car head unit, the first tap after a long idle gap is spent entirely on
waking the display and restoring fullscreen, never on a control; a screen
wake lock is held while a song plays. See [car mode](docs/car-mode.md).

The show can contain flashing lights, camera shake, and sudden cuts.
Playback controls fade after inactivity; tap the canvas to bring them back.

Lyric grounding looks up available lyrics through LRCLIB to inform section
timing and visual interpretation. It does not display the lyrics as
karaoke text. Turn it off to skip those requests; the recording's own
analysis still drives the show.

## How a song becomes a performance

The audio adapter decodes a recording and filters it into seven frequency
bands, then estimates onsets, tempo, melody and bass pitches, sustain,
harmony, and section boundaries. These become a unified `NoteEvent`
timeline, continuous energy curves, and one shared **song profile**.
Worlds do not invent their own summaries of the mix. Pulse confidence and
free-time are kept separate from BPM, so a missing beat never becomes a
fake tempo.

Here, “stem separation” in the implementation means frequency-band
filtering. It is not learned instrument isolation. Pitch and role estimates
from a mixed recording are approximate; the timeline uses MIDI note numbers
but does not imply MIDI-level transcription accuracy.

The **Conductor** dispatches that timeline against the audio clock.
Ahead-of-time subscriptions let a performer prepare a move whose peak
lands on a note's onset. The visual clock compensates for reported audio
output latency, with the optional Bluetooth trim above. Simulation runs at
a fixed 120 Hz and rendering interpolates between steps.

Melody, bass, pad and percussion estimates drive landscape motion and
color. With uploaded stems, filenames and each stem's activity help assign
these musical roles. Landscape draws no performers or decorative actors.

The world registry holds one world, Landscape. Trio, the seven other
landscape styles and the earlier Cathode have been removed; their old
playback IDs resolve to Landscape.

- **Landscape** — real mountains that breathe with the mix: The Range on real terrain, drawn by Range v2. The **Settings → Camera → Camera tours → Teton highway tour** choice (or `?rangeTour=tetons`) enables a song-timed flight through real Teton terrain. Use `?rangeTour=off` to override the saved preference. [Validation and review evidence](docs/teton-tour-validation.md) record findings at their tested revisions. Further tour development is open to experimentation.

Each song adapts Landscape's palette, terrain, and musical response, and a
dense mix is filtered rather than amplified. There is no recommendation and
no public score; a private post-adaptation fit appears only in the debug
overlay.

Analysis bundles are cached in IndexedDB so repeat plays can reuse the
expensive analysis. Missing or unreadable cache entries fall back to fresh
analysis. Older bundles without a song profile still play; the profile is
rebuilt from the unpacked analysis. The performance governor reduces
optional effects under sustained frame pressure; the low-resolution
presets provide additional controls.

## Rendering and developer tools

Canvas 2D composes the scene; Range v2 supplies WebGL2 terrain by default.
A current browser with Web Audio and audio-format decoding is required.
WebGL2 enables the v2 scenery, while unsupported devices keep the painted
Range fallback. **Settings → Performance → Landscape renderer** (or
`?rangeRenderer=legacy`) selects that fallback explicitly. The experimental
**WebGL post-effects overlay** (`?renderer=webgl`) is separate; it is not the
switch for Range v2.

Player preferences are in the **Settings** panel (title screen, or the
Settings button during playback); URL parameters remain optional overrides for
links, tests and benchmarks. See [settings](docs/settings.md) and the
generated [URL parameter reference](docs/url-parameters.md).

Turn on **Settings → Experiments → Developer keys and overlay** (or add
`?dev=1`) to enable developer shortcuts. During playback, the backtick
key opens the debug overlay, and `V` toggles the optional vision tuning
loop. That loop is off by default and needs a configured local or remote
provider. Its provider/model/endpoint settings live in the debug overlay;
external providers can require a user-supplied API key. Playback does not
require this feature.

## Scenic views, cameras and experiments

Landscape selects geographic views from its scene catalog. Authored rails, per-scene rail pacing and the Teton highway tour provide different camera paths. The ordinary rail pace defaults to 4× with 1×–4× choices; finite authored routes can cap the effective pace. Automatic Landscape punch zoom is disabled; manual zoom remains available. See [the camera guide](docs/landscape-camera.md).

The catalog distinguishes runtime-eligible views from candidates through its existing metadata and identity checks. Those states describe what the current loader can select. New locations, routes, shot libraries, camera techniques and eligibility policies may be developed under the current task; historical view counts, expansion waves and quality holds are not development caps.

Developer paths include [compiled terrain](docs/compiled-terrain-experiment.md), and [terrain shading](docs/terrain-shading-study.md). Their query switches and current limitations are documented with each implementation. A trial's rejected result or initial scope can inform another trial without prohibiting it.

Older [scenic-tour records](docs/scenic-tours.md), [scouting audit](docs/camera-scouting-audit-2026-10-22.md) and [rebuild review](docs/scenic-rebuild-review-2026-10-22.md) retain source identities, observations and unfinished questions at those revisions. Consult current code for delivered behavior and the [development policy](docs/experimental-development.md) for current workflow.

## Version archive

`npm run archive` opens a timeline of every version on the checked-out
branch, back to the first commit, and runs whichever one you pick. Tagged
releases get a jump button, and "PRs and releases only" thins the list to
one entry per pull request. Nothing is checked out: each version
is served straight from git at its own address
(`http://<sha>.localhost:8090/`), so versions keep separate saved settings
and libraries.

Inside a version, the bar at the top moves between neighbours: `Alt+,`
older, `Alt+.` newer, `Alt+L` back to the timeline, `Alt+H` hide the bar.
The query string carries across, so a song loaded by URL follows you.

To browse a different branch (for instance the published `main` when your
checkout is behind), or to use another port:
`node tools/archive-serve.mjs 8090 origin/main --open`.

## Repository layout

```text
index.html   Recording and folder entry, playback controls
src/
  main.js    Loading, playback lifecycle, and app coordination
  core/      NoteEvent timeline, Conductor, ParamBus
  audio/     Filtering, onset/tempo/pitch analysis, song profile, caching, playback
  lyrics/    Song identity, lyric lookup, alignment, and section interpretation
  sim/       Fixed-step music simulation, calibration, effects
  world/     World registry, adaptation, private fit, palettes, terrain, scenery
  eval/      Private world-quality corpus (no audio, no public scores)
  render/    Canvas compositor, pixel presentation, optional overlay, governor
  vision/    Optional vision tuning loop and provider adapters
  ui/        Controls, accessibility, overlays, styles
test/        Main app's Node tests and fixtures
tools/       Local server, fixture generators, browser smoke checks, legacy tools
```

GitHub Pages builds `main` directly: a merge to `main` is live within a few
minutes (an open tab needs a reload; modules can stay cached for ten minutes).
Because the repository is public, serving all of `main` exposes nothing new.
The staged export to `gh-pages` (`npm run publish:site`) is legacy and not
served. Pages does not run the Node bridge.

## Development and validation

Start from the current task, make a useful change and test the behavior it affects. Focused tests and lint support code iteration; docs-only changes normally need consistency, link and whitespace checks. `npm run validate` remains available for comprehensive integration and release checks. Baseline captures, full visual/device signoff, a particular GPU and an entirely green suite are not prerequisites for experimental work or a local review commit. Record what ran, known baseline failures and unavailable checks accurately.

Use [bounded Landscape review](docs/landscape-review.md) or [matched visual comparisons](docs/visual-evaluation-loop.md) when they answer the experiment's question. Concrete visual or music-response findings should name their recording, timestamp and rendering environment. Old captures and unit tests establish only their measured results.

## Testing

The main app suite:

```sh
npm ci
npm test
```

`npm test` runs the Node tests under `test/` (`test/*.js` and `test/*.mjs`). To discover any nested packages instead:

```sh
npm run test:all
```

To score section boundaries and repeat labels against a held-out annotated
corpus, see [audio-analysis evaluation](docs/analysis-evaluation.md).

To review whether worlds actually look good — same quiet / transition / peak
in every world, scores hidden — see
[world quality evaluation](docs/world-quality-evaluation.md).

Terrain bake regression tests pin decoded bytes and the semantic manifest. Only
`payload.sha256` and `payload.byteLength` vary with compression; tests still
verify the actual emitted compressed and decoded artifact lengths and hashes.
A second canonical-header gzip encoding must preserve decoded bytes and every
other manifest field. Exact compressed bytes are not a default release contract;
requiring them would need a pinned compressor/build image and a separate release
lane. The root Playwright dependency supports browser validation.

### Current browser smoke check

Install Chromium once and start the app:

```sh
npx playwright install chromium
npm start
```

In another terminal:

```sh
npm run test:smoke
# Optional server URL and artifact directory:
npm run test:smoke -- http://localhost:8080 .smoke/local
```

The check generates a deterministic 24-second PCM WAV and opens a fresh
browser context. It turns off optional lyric lookup, selects 720p, and
uploads through **Browse files**, preserving the browser gesture needed to
unlock audio. It exercises the real decoder, OfflineAudioContext filtering,
analysis, and playback starting straight in a song-tailored Landscape. This
smoke pins the legacy Range renderer (`?rangeRenderer=legacy`).

Assertions require a populated timeline, the decoded recording as the
playing buffer, no world picker, advancing audio and simulation clocks, a
populated and changing canvas, controls that wake on a canvas tap, working
pause/resume, a replacement upload that stops the old song before the new
one plays, working stop, and no browser errors or visible error banner.
Failure exits nonzero.

Artifacts are written to `.smoke/`: `fixture.wav`, `playback.png`,
`report.json`, and a Playwright `trace.zip`; failures also attempt to
capture `failure.png`. Open a trace with
`npx playwright show-trace .smoke/trace.zip`. Set
`PLAYWRIGHT_CHROMIUM_PATH` only when using a custom Chromium executable.

An existing recording can use the same checks (choose one at least
15 seconds long):

```sh
node tools/smoke.mjs http://localhost:8080 .smoke/custom path/to/recording.wav
```

Car mode (wake lock, wake-up-tap absorption) has its own check against a
running server:

```sh
npm run test:car
```

For the current staged routes, build the site and run a separate check:

```sh
npm run stage:site
npm run test:routes -- --site-root _site --out .smoke/current-routes
# Optional real recording (long enough for preparation and playback):
npm run test:routes -- --site-root _site --out .smoke/current-routes-song --audio path/to/song.wav
```

This freezes the staged public `index.html` and `src/` bytes and serves them on
an isolated loopback port. Three fresh headless contexts exercise clean default
Landscape v2, Tetons selected through its control, and Tetons restored after a
clean reload in the same context. It records the
checkout SHA, public source digest, audio hash, browser version, actual route,
decoded audio clocks and matching completed presentation/capture IDs. A changed
canvas alone cannot pass. The generated 120-second fixture leaves room for
software-GPU startup; only the short observed playback window is checked. This is
integration coverage; it does not establish real-song quality or device speed.
Invalid WebGL/shader/program warnings and unexpected context loss fail the run
with their original severity and phase retained. Every route must pass; a known
failure remains a failed acceptance result. Existing output directories are
rejected to preserve earlier evidence.

The automatic Agent engineering verification workflow runs PR checks and retains evidence. Existing manual Test and extended workflows remain available; see [verification](docs/verification.md).
The other `tools/*-smoke.mjs` scripts are specialized diagnostics, not the
maintained upload regression suite.

## Additional references

- [Worlds](docs/worlds.md) — Landscape: the registry, song adaptation and
  the private fit.
- [VFX suite](docs/vfx-suite.md) — visual-system design notes.
- [Car mode](docs/car-mode.md) — keeping a head-unit display awake and in
  fullscreen, and why a page cannot fake a tap.
- [Browsers with no file chooser](docs/chooserless-webviews.md) — why the
  upload button opens the keyboard in some in-app browsers, why that is not
  fixable from the page, and the URL route offered instead.
- [Soulseek bridge notes](docs/soulseek.md) — retained backend tooling;
  the current upload page does not expose its search/connect controls.

Display settings choose the pixel detail and Fit/Integer scaling; quality is Auto or Economy. Open **Display** during playback to change them. [Pixel presentation](docs/pixel-presentation.md) explains migration and exports; [landscape peaks](docs/landscape-peaks.md) explains climax storms.

## Minimum performance target

The JOYING JY-UTS18N12 Android head unit is the minimum intended performance
target. Validate sustained playback and scene transitions in fullscreen on
the unit. Lower-spec devices are best effort. Android uses mobile terrain
detail and adaptive quality, including on wide head-unit displays.

See the [device run checklist](docs/range-v2-device-runs.md).
