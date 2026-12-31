# Architecture

Verified against main `58454dd`, 2026-11-13. This describes active paths;
[decision 0001](decisions/0001-agent-verification.md) records reconnaissance and
historical conflicts. The repository is a native browser ES-module app, not a
framework bundle. Node tools prepare assets, serve and stage the application.

### Pixel Valley

The default song view, `pixel2d`, follows the flat playback path. It skips
3D terrain loading and camera preparation. `src/world/PixelValley.js` matches
the normalized Songprint to the catalog’s 16-bin survey outlines. A strong
pair close enough to share the frame gets a single position along the scroll.
Weaker or widely separated pairs leave the normal spacing alone. The same
crest receives light at both times. These are stylized profiles of surveyed
landforms in a fictional arrangement.

`src/render/PixelValley.js` paints clouds, rock, groups of firs, reflected
light and a near bank in a single integer raster. The renderer samples the
recording’s envelopes and stereo field at heard time. The player’s existing
grid controls, nearest-neighbor presentation and video export apply. A late
analysis uses a 2.8-second dissolve from the provisional seed. The second
raster is optional and released after the transition. A denied main raster
falls back to the legacy painter.

### Landscape (3D)

```mermaid
flowchart TD
  A["Upload / library audio"] --> B["AudioEngine and analysis workers"]
  B --> C["Song world, heard clock and Simulation"]
  D["Offline DEM / guides"] --> E["Verified terrain and massif packages"]
  E --> F["RangePresentation admission and fallback"]
  C --> G["LandscapeScore and RangeFrame"]
  G --> F
  F --> H["RangeScene: terrain, forest, water"]
  G --> I["Sky, mist, lighting and camera"]
  I --> H
  H --> J["PresentingRenderer / Cinematic compositor"]
  J --> K["Output canvas and capture"]
  L["PerfGovernor and GraphicsResidency"] --> F
  L --> J
```

`src/main.js` owns upload, analysis adoption, boot and the requestAnimationFrame
loop. `AudioEngine`, `EnergyCurves`, onset/key/section analysis and worker modules
under `src/audio/` and `src/core/` produce musical evidence. Simulation and
BiomeManager advance the heard clock and world state. `Harmony.js` reads one
triad per bar and the key from the semitone spectrogram: the key holds across
a chord loop and changes only where a modulation persists, so the key timeline
the palette and mood read moves at real key changes. Where a kick lands on
every beat, the bar line is placed on the beat the chords change on. Section
cuts are found on passage-level harmony with texture and level, and repeats
are matched under one held transposition. `npm run bench:analysis` scores all
of this against synthetic songs with known answers ([evaluation](analysis-evaluation.md)). Opening analysis can be
replaced by whole-song results: history and committed-time handoff keep already
heard construction/weather/camera from jumping. Export APIs sample a fixed clock;
these are useful for screenshots and cannot measure delivered live FPS.

**Terrain lighting** follows the stereo mix and short changes in timbre.
`StereoField.js` estimates left and right RMS and correlation from up to 256
sample pairs per 100 ms window after every decode, including cache hits.
Signed balance nudges the lights along their surveyed paths. Independent
left and right content broadens the light. A signal copied to the other
channel, even at a different gain or with inverted polarity, stays focused.
The two smoothed tracks take about 94 KiB for a 20-minute stereo recording.

`RidgeMotionHistory.js` follows a slower baseline in each of the seven
existing bands. A short rise above that baseline focuses the amber light
below 250 Hz or the turquoise light at higher frequencies. Only the strongest
rise in each register contributes. A sustained sound settles back to the
usual radius. This also works in mono.

**Counterform handoffs** use the same heard-time history to steer one pool
of light between the amber valley, a split light across a central shoulder
and the turquoise crest. The shoulder's two colors open along a surveyed spur
with stereo width and upper-band attacks. Terrain and trees share its position
and power. The separate electrical wake still requires an arrival or summit cue.

The lead follows stereo width (58%), the centroid of the seven normalized
bands smoothed over 450 ms (26%) and inverse bass pressure (16%). A mono
recording uses the latter two terms with their weights renormalized. Smooth
crossfades at 0.32–0.48 and 0.52–0.68 produce three nonnegative shares that
sum to one. A missing path yields its share to the surveyed paths. The
master fades at passage boundaries and on silence. This conserves assigned
light power. Actual pixel brightness depends on slope, crop, weather and
occlusion. One extra scalar in the existing history checkpoints keeps the
centroid consistent through seeks, export and the transition to full analysis.

**Returning summits** is enabled by default under **Settings → Landscape**.
After the opening pass, a worker measures the full recording’s pitch-class motion.
It emits a versioned 16-height outline and timed points for recurring 12-second
passages. Pitch intervals give a transposed riff similar coordinates. Each
recording retains its own heard clock, dynamics and lighting. The analysis
cache keeps the full descriptor per recording, and the library retains its outline.

The scene planner compares this outline with surveyed terrain silhouettes, using
a precomputed table regenerated by `node tools/build-songprint-skylines.mjs`.
Recordings with a measured timeline place two to five intact surveyed massif
blocks beside the heard-time flight. Their selection uses the measured summit
profiles, the recording's harmonic outline, dynamics and harmonic tension.
A returning timed lyric family or acoustic phrase can
place the same massif at a later point on the route. The existing Timed lyric
grounding setting controls lyric lookup. Trusted verses and choruses anchor
summit encounters; later lyric admissions steer the camera without rebuilding
the land. A timed English line naming a river or peak can draw the view
toward the corresponding feature. The landscape stores timing and family
identifiers, never lyric text. The flight crosses the generated watershed,
whose tributaries drain to one boundary outlet independently of the camera.

The closest eligible view selects the biome. The song's outline guides the
choice of measured massifs within that biome, and Returning summits keeps the
principal and companion massifs. The Songprint stage extends to 89.6 km on each
side. In `InlandRegion.js`, continuous outline coefficients orient the watershed,
and the outline and timed music measurements shape the flanking ranges,
relief, channel-head area and runoff. The underlying rock varies across
continuous strata. Stream-power incision on a 233 m lattice cuts a single
drainage network to the outlet. Soil moves downhill between neighbouring
cells and feeds the channel network. The resulting shoulders, hollows and
low divides fill the ground between the surveyed rock masses.

`ChannelMigration.js` moves bends over their floodplain with downstream
carry of bend flow. Valley walls, the room available on each side, and river
junctions constrain that motion. `Riverbed.js` routes bankfull discharge and
two sizes of sediment from headwaters through tributary junctions. Water
depth and velocity determine boundary shear. Transport capacity and the
available bed material govern scour, deposited bars and emergent islands.
Where a steep reach crosses resistant rock, existing elevation loss can
concentrate into a ledge with a plunge pool. Confluences keep a shared water
level. This is a generation-time, reach-scale model with representative runoff
and sediment sizes. The song selects the watershed once per stage. Playback
samples that terrain and animates aeration at turbulent reaches.

Inland tiles store hillside shading and drainage at 80 m spacing across the
travelled area. The mesh draws 40 m samples along flown valleys (80 m on
mobile), 80 m on core hillsides and coarser ground outward. For each
generated reach a sparse texture records signed distance to the exposed
shore, substrate and aeration. Bars and islands cut through the water mask.
Physical terrain sampling distinguishes the submerged bed from the drawn
water surface. Waterfall lips retain native mesh samples across desktop and
mobile tile boundaries. The terrain material and tree placement share the
exposed beach width, from narrow rock toes to wider sandy margins.
Adjacent texture pages share edge samples. The coarse flow
marker (254) and the earlier single-channel atlas remain readable. Assembly
yields between slices and retains the catalog view during loading.
Material bands are carried from each pack's surveyed elevation span onto the
region's floor and crests. Woods grow in stands that the shader's mean canopy
and the placed instances share. Instances fill the stands within about a
kilometre of the flown rivers, up to a stable cap per budget.

With Music-timed tours enabled, the inland camera follows the region's
drainage. The opening runs low up the trunk valley, about 100 m above the
river. Middle stages alternate between valley runs and pass climbs that drop
into the next valley, and the music sends its quieter stage up for the wide
view. The close rises to face the returning summits. Arrivals at stage
boundaries fall on musical transitions, smoothed energy paces travel between
them, and the field of view stays fixed. At a timed summit encounter the
planner checks the sightline against desktop and mobile terrain triangles.
When an intervening ridge obscures the crown, it can ease the flight toward
a nearby lookout and return to the valley after the cue. The camera eases its
forward travel during the encounter and holds the crest in the upper half of
the frame. The eye keeps its planned clearance above the drawn valley floor.
The point it looks at follows the same interpolated tile rise as the terrain
shader. The original bounded orbit remains
available as a fallback if a composed flight cannot be admitted.
Listener zoom, Camera Studio, authored rails and
explicit tours have their own controls. Late
analysis blends in at its admission time, and a fresh replay or full export
can use the complete descriptor from the start. Related arrangements can
select different homes near a catalog boundary, and unrelated songs can
share a peak.

**Recurring weather** starts enabled and can run independently.
Its analysis retains groups of directly matched, non-overlapping phrases.
The score selects a sparse set of returns from one family. The recording's
dynamics scale the clearing of existing valley mist and a small gust in the
scene's wind direction. A soft patch of direct light starts on the summit and
expands down its shoulders, following the local relief. The rock, trees and
reflected terrain sample the same patch in world metres. Night and overcast
reduce its intensity. Precipitation keeps its ordinary eligibility and
onset. A strong return near the end of an eligible storm can shorten the
existing rain fade. Playback, seeking and export sample these gestures on the
heard clock.

Camera Studio supplies immutable optional settings through Simulation/RangeFrame;
its heard-time routes share terrain/forest coverage and sky projection. The
frame-by-frame browser MP4 exporter reuses the fixed clock and encodes source
audio with WebCodecs and a pinned local muxer. See [Camera Studio](camera-studio.md)
and [video export](video-export.md).

Configuration flows through one settings registry (`src/config/settingsRegistry.js`)
and store (`src/config/appSettings.js`): URL overrides, saved preferences and
defaults resolve once per page, the Settings panel is generated from the
definitions, and `main.js` applies each change at its lifecycle boundary. See
[settings](settings.md) and the generated [URL parameters](url-parameters.md).

`LandscapeScore` compiles growth, weather and camera-related cues, including
one `CinematicPulse` that both `RangeCamera` and `LandRise` sample at heard
time; `RangeFrame` snapshots shared music, atmosphere, geometry/camera controls
and viewport state. CPU geometry, GLSL displacement, depth, ownership and
reflection passes must agree on growth and geographic coordinates. `LandRise`
uses one source-space floor, with catalog scalar growth, composed stage slot
growth and an explicit Dual Summits signature path. `LandRiseCamera`,
`RangeCamera`, rails, scene travel and optional tours resolve composition and
clearance. Seek sampling must remain deterministic rather than relying on
accumulated frames.

`RangePresentation` lazily loads the Range backend, owns asynchronous preparation,
view/scene transitions and generation cancellation, and supplies legacy fallback
when a current scene cannot be admitted. `RangeAssets` verifies pinned package
bytes before decoding. `TerrainMesh` constructs typed arrays on a shared sample
lattice; `TerrainChunks` culls without changing source geometry. `RangeScene`
uses the vendored Three.js subset for WebGL terrain, forest, water, depth, probes
and reflections. `StageAssembly` builds deliberate artworks from measured massif
pieces; those arrangements do not preserve original inter-mountain coordinates.

The player sets the native pipeline in main.js. PresentingRenderer and
PixelPresentation composite all layers on a single grid. BiomeManager draws
the projected sky directly on that grid before terrain and water. RangeScene
can measure partial coverage at a finer resolution on desktop. Captures
retain the grid and the final display scales it with nearest neighbours.
RangeAtmosphere and ForestGL share ray integration over a terrain-relative
mist field. TerrainMusicLight traces local crests and drainage for both materials.

StageBuilder serializes inland work, transfers the decoded typed arrays and
terminates the one-shot worker. StageAssembly keeps two stages. If a browser
blocks that worker, cooperative generation still runs. A measured recording
gets up to 20 seconds for assembly before the catalog fallback can start.
Shader linking polls KHR_parallel_shader_compile where available. See the
[wilderness guide](wilderness.md) for visual and performance checks.

`PerfGovernor` is the single adaptive quality authority (levels 0–6);
`RangeQuality` specifies its scene consumers. `GraphicsResidency` accounts for
owned GPU/CPU graphics resources, pending allocations, pinning and generation
release. The ledger is not the browser's total memory. Display resolution,
terrain grid detail, GPU pass shedding and admission are separate controls.

Geographic authoring has multiple pipelines: profile modules from guided DEMs
([terrain pipeline](terrain-pipeline.md)), v2 terrain packages and tours under
`src/assets/range/v2/`, and massif/composition catalogs under `src/world/terrain/`.
Offline `tools/build-*`, terrain baking/fetch tools and provenance manifests
record source, resolution and hashes; playback does not fetch raw DEM tiles.
`tools/stage-site.mjs` is the production build and verifies asset/runtime pins.
Do not edit a generated asset independently of its manifest and checks.

Existing tests cover these relationships extensively. New verification commands
reuse `visual-evaluation-browser.mjs` for actual upload/analysis/rendering and
`visual-evaluation-server.mjs` for immutable source serving. Experimental compiled
terrain and shading alternatives remain documented experiments.
Do not mistake a historical spec, disconnected module or optional prototype for
the active application. `ridgeview/` is a separate viewer with its own tests.
