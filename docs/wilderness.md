# A recording's wilderness

![A copper inversion below snowy ridges. A violet glint traces the nearer crest.](wilderness/inversion.png)

At 34.19 seconds the forest is partly submerged in warm cloud. The sun and a single bright crest remain visible above the bank. At 70.19 seconds the same flight has climbed high enough to see a tributary enter from the right and an island divide the channel.

![Forested floodplain seen from above the river, looking across a confluence.](wilderness/tributary.png)

These are unretouched Detailed frames at 1280 by 720 from the 90-second verification WAV, using the ordinary generated route, seed 1486740884 and view `song-range-ca5501ba65611a34`. The same recording supplies the separate controlled lake tests. The last image below uses another local recording at 84.47 seconds, seed 734568548. The frames were captured in Chromium 159 on an RTX 3060 during development. No listener audio is included.

## What survived the historic builds

| Recording | Source checked | Direction carried forward |
|---|---|---|
| #240 through #243, 17:09 to 17:25 | Earlier celestial, canopy and cloud work in the history leading to #13 and #18 | Separate the near ridge, far range, stars and slow curtains of light. Keep the disc and the thinnest stars on the pixel grid. |
| #244, 17:26 to 17:29 | [PR #13](https://github.com/aepler315/midio-pixel/pull/13), head `99ad7ca`, merge `fd32564`, `codex/terrain-window-performance-20261019` | Retain window planning and priority for visible terrain. Small turquoise and amber marks belong on rock, trees and water. |
| #245, 17:30 to 17:33 | [PR #18](https://github.com/aepler315/midio-pixel/pull/18), `audit/astra-sol-consolidated-2026-10-20`, head `fb63a5b`, merge `1a92545` | At 17:33 the rose sun sits above a V of separated ridges. The warm bank catches light below them. Keep a foreground silhouette visible as the weather advances. |
| #246, 17:34 to 17:37 | `audit/astra-sol-independent-2026-10-20`, `b469304` on `cace368` | The basin fills from below. Let the inversion erase part of the valley and uncover higher slopes at a different pace. |
| #251, 17:54 to 17:58 | The named `backup/ccw-skyline-20261102` ref was unavailable. Related commits `e0615c2`, `e7ef479` and `708737b` show terrain surveys, filtered lighting and rail grounding. | Recreated the short violet wake on one actual divide from the footage. Its exact source revision is unconfirmed. Preserve the later removal of the cast in `3213006`. |

The two audit heads have **no source differences** from `8f7c10f` under `src/`. Their different frames show different moments of inherited rendering. The relevant earlier changes include separate sky composition in `e546764`, pixel crowns in `b70285e`, projected clouds in `b00124a` and cloud variety in `65b2278`. The current renderer brings the formerly separate sky onto the same grid as the terrain. The [Midio-5 history](https://github.com/aepler315/Midio-5) near `4a68968`, `5c64013`, `3849986` and `b3c0af0` also shows the older height-based mist and drifting noise in `RangeAtmosphere.js`.

## How the flight is built

1. **Identify the recording.** `WholeSongIdentity` uses the acoustic recording key, including after a cache hit. A quantized timing seed covers inputs without a usable key. The measured musical outline, key and phrase changes steer the land and its landmarks. Similar takes may share relief. Changing grid or display scale keeps the same path.
2. **Build the watershed.** `InlandRegion` routes water downhill after erosion. `ChannelMigration` trims folded meanders and joins tributaries at the receiving bend. `InlandLakes` deepens a gentle reach around a single water surface, avoiding confluences and other channels. `Riverbed` supplies the wet width, deposits, islands, falls and rapids. The geographic sampler and the rendered river consume the same stations. The region combines measured mountain pieces in a fictional drainage. Lakes, gorges, volcanic features and coastal views depend on the selected land.
3. **Survey the route.** `InlandFlight` checks the floor along the route, anticipates steeper terrain, and times a climb or turn toward a visible feature. It returns to the valley between longer reveals. Short tracks cover a shorter valley. An incoming measured scene starts at the current musical position. Catalog views retain their own rails, visible opening relief and diagonal approach.
4. **Place effects in metres.** `TerrainMusicLight` surveys 17 points along a visible divide and a hollow. The crest and valley lights share the land, forest and reflection passes. A strong arrival can leave a short wake. The radial gust has its own visibility allowance for moving crowns. `MistFlow` follows low passages and slope exposure. `RangeAtmosphere` integrates the lit banks along the eye ray, and `CloudSea` advances the inversion on heard time. A revised analysis preserves the active passage.
5. **Limit cost.** The stage worker transfers shared tile buffers once and queues only the latest waiting job. Cooperative generation covers blocked workers. The renderer keeps budgeted terrain windows, forest culling, pooled sky surfaces, quality recovery and the painted fallback. The tighter mobile budgets still apply. A very slow preparation can start on a catalog landscape.

![Looking down a river beneath a copper sky, with a low layer of mist ahead.](wilderness/dusk.png)

## Verification and limits

The generated scenes above complement the fixed Teton lake corpus. The [technical references](../test/fixtures/verification/baseline/report.json) use Chromium 158.0.8127.36 and SwiftShader, unchanged controls and a WAV with SHA-256 `c0160a5c95669def70cfe43feeca1c06b81117cf01f2b4e43d59f1ef59e02297`. All eight changed relative to the prior hybrid presentation. Review caught a sky-only opening, corrected before the reference set was accepted. Repeated captures after the forest bounds change matched the reviewed pixels exactly. The dusk foreground is deliberately dark. Check shadow detail and stepped cloud shapes on the actual display.

On a Windows i9-14900KF and RTX 3060 using Chromium with ANGLE D3D11, the local playback probe recorded the following development measurements. The desktop run used `0af5ce9`, before the final conservative forest culling adjustment. The mobile run used an earlier development snapshot with an Android user agent. Timings start when the audio clock advances. Cold preparation is separate.

| Profile | Playback | Delivered FPS | p95 interval | Intervals over 100 ms | Peak tracked graphics / budget | Cold preparation |
|---|---:|---:|---:|---:|---:|---:|
| Desktop 1280 by 720, Chromium 159 | 176 s | 59.71 | 16.7 ms | 3 | 228.5 / 512 MiB | 22.3 s |
| Mobile settings 1024 by 600, Chromium 156 on the same GPU | 83 s | 30.00 | 33.4 ms | 0 | 148.9 / 320 MiB | 19.4 s |

Neither run recorded an overcommit or a failed presentation. During desktop playback live tracked memory stayed between 173.0 and 174.5 MiB. Sampled JavaScript heap peaked at 263 MiB and ended at 163 MiB. Under concurrent load an earlier desktop preparation took 52.8 seconds and playback averaged 58.57 FPS. These are finite runs. The JOYING JY-UTS18N12 still needs a physical thermal, sustained playback, and Android file-picker test. The graphics ledger tracks admitted allocations and does not measure all process or driver memory.

To repeat with Node 24 and Chromium installed, use fresh output directories under `.smoke/`. Set `PLAYWRIGHT_CHROMIUM_PATH` to an appropriate browser for the GPU probe. The [verification guide](verification.md) covers reference browser selection.

```sh
node --test test/inlandRegion.test.mjs test/inlandFlight.test.mjs test/forestCulling.test.mjs test/terrainMusicLight.test.mjs test/stageBuilder.test.mjs
node tools/songprint-landscape-smoke.mjs
node tools/head-unit-smoke.mjs
node tools/verification/capture.mjs --out .smoke/wilderness-lake
node tools/verification/compare.mjs --baseline test/fixtures/verification/baseline --candidate .smoke/wilderness-lake --out .smoke/wilderness-diff
node tools/gen-pilot-wav.mjs .smoke/three-minutes.wav 180
node tools/verification/wilderness-playback.mjs .smoke/three-minutes.wav .smoke/desktop-run.json 176 desktop
node tools/verification/wilderness-playback.mjs .smoke/wilderness-lake/fixture.wav .smoke/mobile-run.json 83 mobile
```

The generated WAV is a test input only. The player has no generated soundtrack. Run `npm start`, choose local files or a music folder and replay a recording to check the route. For the on-device run, monitor the first load, a seek, a track change, fullscreen return, and a long playlist with the device probe. Record thermal and memory behavior alongside delivered frames.
