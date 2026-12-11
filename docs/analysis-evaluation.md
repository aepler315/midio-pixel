# Audio-analysis evaluation

## Synthetic ground truth

```sh
npm run bench:analysis                                   # all sixteen songs, about a minute
npm run bench:analysis -- --only edm-Am-128,waltz-G-96
npm run bench:analysis -- --out .smoke/analysis.json
npm run bench:analysis -- --baseline .smoke/analysis.json   # prints the change in each score
```

`tools/lib/truth-songs.mjs` renders sixteen songs from oscillators and noise
and writes down every beat, bar, chord, melody note, key and section while it
does. `tools/bench-analysis.mjs` runs each through the same `audioToTimeline`
the app uses and scores what came back. `tools/lib/offline-audio.mjs` stands
in for the browser's band renders, with the Web Audio specification's biquad
formulas, so the whole pipeline runs under Node.

The songs each isolate one thing: a kick on every beat (drum accents cannot
name the downbeat), a dotted kick figure at 150 BPM, 3/4, swing, a pickup
before the first bar, 5% tempo drift, no drums at all, a chorus that returns
a tone higher, minor keys whose chords all belong to the relative major, and
two sets of progressions so a result cannot depend on one chord loop.

Means over the sixteen songs, at `53078f2` (before) and with analysis
revision `analysis-v5`:

| Measure | Before | analysis-v5 |
| --- | --- | --- |
| Tempo within 4% | 0.81 | 1.00 |
| Beats (F, 70 ms) | 0.89 | 0.99 |
| Downbeats (F, 70 ms) | 0.76 | 0.99 |
| Metre | 1.00 | 1.00 |
| Song key (MIREX score) | 0.69 | 1.00 |
| Key in each true key region | 0.24 | 1.00 |
| Chord per bar | 0.69 | 1.00 |
| Chord root per bar | 0.60 | 1.00 |
| Melody notes found | 0.91 | 0.91 |
| Melody pitch class, of notes found | 0.17 | 0.52 |
| Section boundaries (F, 3 s) | 0.67 | 0.98 |
| Section boundaries (F, 0.5 s) | 0.34 | 0.86 |
| Section labels (pairwise F) | 0.63 | 0.91 |

Reading these numbers:

- The songs are clean arrangements. A good score shows the analysis is right
  when the answer is unambiguous. It says nothing about a dense mastered
  mix, a live recording or a voice; the held-out human annotations below
  remain the standard for those, and none are checked in.
- The key, chord and structure rules were tuned while looking at these same
  songs. The second set of progressions and the fabricated cases in
  `test/harmony.test.js` and `test/structureAnalyzer.test.js` are a partial
  guard against fitting one loop.
- Melody pitch is the weakest measure. The lead in these songs is quieter
  than the pads, and the estimate reads what begins sounding at an onset;
  when a bass note and a chord start with the melody note, they can win.
- Timings printed by the tool come from Node and a JavaScript filter bank.
  They are unrelated to browser or device analysis time.

`test/analysisTruth.test.js` runs two of the songs in the ordinary suite.

## Section corpus

Run section metrics against a held-out set of human annotations:

```sh
npm run bench:sections -- path/to/corpus.json
```

The corpus is an array (or an object with a `tracks` array). Each track has an
identifier, duration, a reference segmentation, and the segmentation emitted
by the analysis pipeline:

```json
[
  {
    "id": "track-001",
    "durationMs": 218000,
    "reference": {
      "boundariesMs": [0, 32000, 76000, 128000, 218000],
      "labels": ["A", "B", "A", "C"]
    },
    "estimate": {
      "boundariesMs": [0, 31800, 75500, 129100, 218000],
      "labels": [0, 1, 0, 2]
    }
  }
]
```

The report includes boundary F-measure at 0.5 s and 3 s, median boundary
deviation, pairwise form-label F-measure, and over/under-segmentation NCE.
Keep final evaluation tracks separate from tuning tracks. Synthetic unit cases
protect algorithmic regressions, but they are not a substitute for a real,
annotated music corpus.

No revision-tagged held-out music result is checked into this tree. CI does
not run `bench:sections`. See [test-matrix.md](./test-matrix.md) for what
the Test workflow actually measures.

World *visual* quality is a separate protocol: see
[world-quality-evaluation.md](./world-quality-evaluation.md) and
`npm run eval:worlds`. Section metrics here do not measure watchability,
and world-quality ratings do not measure boundary F-measure.

## Human listening annotations

The proposed [Midio listening language](./listening/README.md) describes sound,
simultaneous emotions, and changes in their foreground roles over time. Start
with its [annotation template](./listening/template.song.yaml) and see the
[pipeline design](./listening/pipeline-design.md) for recording identity,
reference separation, comparison, and evaluation requirements.

The authoring format and schema are available for review. The importer,
full-recording evidence export, comparison runner, and calibrated emotion
predictor are not implemented by this proposal. Illustrative examples must
not be used as real evaluation data.
