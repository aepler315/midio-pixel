# Visual contract

Pixel Valley is the default. Keep one 2D grid from sky through foreground.
Snow and reflected highlights can react to attacks. The mountain outline
changes gradually with the song, and the nearest trees pass faster than the
skyline. A strong repeated passage should light the same recognizable peak
at two horizontal positions when both sightings fit on screen. Check the
opening hand-off, seeks, and a fixed-grid export against the recording.

## Landscape (3D)

Current implementation evidence: `DisplayProfile`, `PixelRenderPolicy`,
`PresentingRenderer`, `LandRise`, `LandRiseCamera`, `LandscapeScore`, `RangeQuality`
and `RangeAtmosphere`. See [the wilderness guide](wilderness.md) for scene references.

| Property | Current implementation | Review obligation / aspiration |
|---|---|---|
| Pixel identity | Pixel detail controls the entire scene raster. Free pixel motion follows the surface, camera and weather. Classic motion retains the screen grid. | Keep stationary scenes stable, preserve opaque ridges and check sky, water and captions on the same grid. Compare slow pans as well as stills. |
| Geography | Measured catalog packages, shared metre coordinates and sample lattice; real ridges/spurs | Retain provenance, no-data handling, orientation and recognizable silhouettes across LOD. Composed stages relocate source pieces and can scale relief; state that claim separately. |
| Depth-aware scaling | World-space cells taper with distance and blend adjacent physical sizes. | Check near rock accents, distant silhouette separation and stability on fractional pans. |
| Color and air | Cinematic grading, music-mood hue, atmospheric perspective, haze/mist | Retain strong terrain colors, separation of near/far masses and legible ridges; more haze is not automatically more atmosphere. No unmeasured universal haze threshold. |
| Camera | Tight growing-land opening, widening lens, ground clearance, summit/action focus; rails/tours and song-specific overrides | Review opening, intermediate and distant composition and consecutive motion. A static screenshot cannot prove apex tracking or smooth motion. |
| Construction | Catalog begins at 18% scalar rise; measured inland stages start with at least 80% relief on initial admission, with per-slot schedules for the remaining climb; all scalar and slot climbs share the cinematic pulse; Dual Summits has explicit independent cues | Keep musical progression meaningful, monotonic structural building and seek/late-analysis continuity. Do not force all paths to the same starting height. |
| Resolution | Classic 320×180 through Detailed 640×360; live Building detail grows under governor caps | Fixed export corpus explicitly disables Building detail to compare the requested raster. Test live transitions separately. |
| Atmosphere | Pixel sky, weather episodes, valley mist, lighting, water and shadows; quality sheds selected work | Movement and grounded mist should support visible terrain; weather is music dependent. Still comparisons capture states, not temporal realism. |
| Scale | Catalog sources retain source lattice/units; growth maps heights about one stable floor | No unrelated parallax, water, forest, fog or camera scale drift. Composite placement and relief are artistic transformations with recorded provenance. |

On an ordinary recording, listen for a repeated phrase while
watching the foreground and the skyline. The foreground should keep moving
as the camera settles on the measured crown. A returning weather cue can
light the high rock first and reach the wooded shoulders moments later.
Check the crown early in a song while the land is still growing. Seeking
back should recover its framing at the same heard time.

Initial/partial/late Classic and Detailed, a held half-relief diagnostic and a
quality-3 weather checkpoint form the small automatic corpus. A threshold pass
means similarity within configured tolerances and valid render state. It cannot
judge artistic improvement, musical intention or live motion. Consecutive clips,
matching audio and relevant source regions are needed for visual feature review.

A new artistic direction may intentionally change these references. State the
hypothesis, show matched evidence and update the contract/reference explicitly.
Never replace baselines as part of capture or after a failed comparison merely
to make CI green. See [baseline process](verification.md).

Historical conflicts: `landscape-review.md` still described Pixel as default and
both grids, while current CLI defaults are Cinematic/Detailed; the command help
and current source govern. `pixel-presentation.md` contains historical Depth,
Pixel and Palette passages; current behavior above supersedes those options.
Keep river response in the terrain material. Keep actors and video controls out of the player. Offline capture and Camera Studio remain developer tools.
