// Chords, key, key regions and the harmonic downbeat (src/audio/Harmony.js),
// on fabricated semitone spectrograms whose harmony is known exactly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  intervalChroma, chordFromChroma, chordsForWindows, analyzeKey, keyTimeline, downbeatPhaseFromHarmony, harmonyName,
} from '../src/audio/Harmony.js';
import { SEMITONE_LO } from '../src/audio/PitchTracker.js';
import { packBundle, unpackBundle } from '../src/audio/AnalysisBundle.js';

const RATE = 20, BAR_MS = 2000, SEMIS = 60;
const TRIAD = { major: [0, 4, 7], minor: [0, 3, 7] };
const C = 0, D = 2, E = 4, F = 5, G = 7, A = 9, B = 11;
const maj = (root) => ({ root, quality: 'major' }), min = (root) => ({ root, quality: 'minor' });

/** One bar per chord: a bass root, a mid-register triad with a few overtones. */
function featuresFor(chords, { barMs = BAR_MS } = {}) {
  const frames = [];
  for (const chord of chords) {
    for (let f = 0; f < (barMs / 1000) * RATE; f++) {
      const semis = new Float32Array(SEMIS);
      if (chord) {
        semis[36 + chord.root - SEMITONE_LO] = 1;
        for (const interval of TRIAD[chord.quality]) {
          const midi = 48 + ((chord.root + interval) % 12);
          semis[midi - SEMITONE_LO] += 0.8;
          semis[midi + 12 - SEMITONE_LO] += 0.4; // 2nd harmonic
          semis[midi + 19 - SEMITONE_LO] += 0.25; // 3rd harmonic: a fifth up
        }
      }
      frames.push(semis);
    }
  }
  return { rate: RATE, frames };
}
const bars = (count, barMs = BAR_MS) => Array.from({ length: count }, (_, i) => [i * barMs, (i + 1) * barMs]);
const repeat = (loop, times) => Array.from({ length: times }, () => loop).flat();

test('every major and minor triad is named from its chroma', () => {
  for (const quality of ['major', 'minor']) for (let root = 0; root < 12; root++) {
    const features = featuresFor([{ root, quality }]);
    const { chroma, bass } = intervalChroma(features, 0, BAR_MS);
    const chord = chordFromChroma(chroma, bass);
    assert.equal(harmonyName(chord), harmonyName({ root, quality }));
    assert.ok(chord.confidence > 0.3, `${harmonyName(chord)} confidence ${chord.confidence}`);
  }
});

test('silence and a flat spectrum are not chords', () => {
  assert.equal(chordFromChroma(new Float64Array(12)), null);
  assert.equal(chordFromChroma(new Float64Array(12).fill(1)), null);
  const silent = { rate: RATE, frames: Array.from({ length: 40 }, () => new Float32Array(SEMIS)) };
  assert.deepEqual(chordsForWindows(silent, bars(1)), [null]);
});

test('the bass names the root when the upper voices fit two triads', () => {
  // C E G A: C major with an added sixth, or A minor with a seventh.
  const chroma = new Float64Array(12);
  for (const note of [C, E, G, A]) chroma[note] = 1;
  const bassOn = (note) => { const b = new Float64Array(12); b[note] = 1; return b; };
  assert.equal(harmonyName(chordFromChroma(chroma, bassOn(C))), 'C');
  assert.equal(harmonyName(chordFromChroma(chroma, bassOn(A))), 'Am');
});

test('a major song that visits its relative minor chords stays major', () => {
  // I V vi IV with a verse turned to start on vi: the same chords in A minor's order.
  const chords = [...repeat([maj(C), maj(G), min(A), maj(F)], 4), ...repeat([min(A), maj(F), maj(C), maj(G)], 2), ...repeat([maj(C), maj(G), min(A), maj(F)], 3), maj(C)];
  const features = featuresFor(chords), windows = bars(chords.length);
  const key = analyzeKey(features, windows, chordsForWindows(features, windows));
  assert.equal(harmonyName(key), 'C');
  assert.deepEqual(key.regions.map(harmonyName), ['C'], 'one region: the verse has not left the key');
});

test('the relative minor is chosen when its tonic chord holds the passage', () => {
  // i VII VI VII and i VI III VII: every note belongs to C major too.
  const chords = [...repeat([min(A), maj(G), maj(F), maj(G)], 4), ...repeat([min(A), maj(F), maj(C), maj(G)], 2), ...repeat([min(A), maj(G), maj(F), maj(G)], 2), min(A)];
  const features = featuresFor(chords), windows = bars(chords.length);
  const key = analyzeKey(features, windows, chordsForWindows(features, windows));
  assert.equal(harmonyName(key), 'Am');
  assert.equal(key.mode, 'minor');
});

test('a modulation becomes its own key region, on the bar where it happens', () => {
  const inC = repeat([maj(C), maj(G), min(A), maj(F)], 6);
  const inD = repeat([maj(D), maj(A), min(B), maj(G)], 5);
  const chords = [...inC, ...inD];
  const features = featuresFor(chords), windows = bars(chords.length);
  const key = analyzeKey(features, windows, chordsForWindows(features, windows));
  assert.deepEqual(key.regions.map(harmonyName), ['C', 'D']);
  assert.ok(Math.abs(key.regions[1].tMs - inC.length * BAR_MS) <= 2 * BAR_MS, `change found at ${key.regions[1].tMs}ms`);
  assert.equal(harmonyName(key), 'C', 'the song key is where most of it sits');
});

test('the key timeline holds its tonic through the chord changes and moves it once', () => {
  const chords = [...repeat([maj(C), maj(G), min(A), maj(F)], 6), ...repeat([maj(D), maj(A), min(B), maj(G)], 5)];
  const features = featuresFor(chords), windows = bars(chords.length), durationMs = chords.length * BAR_MS;
  const key = analyzeKey(features, windows, chordsForWindows(features, windows));
  const rows = keyTimeline(features, key, { durationMs });
  let changes = 0;
  for (let i = 1; i < rows.length; i++) if (rows[i].tonic !== rows[i - 1].tonic) changes++;
  assert.equal(changes, 1, 'the tonic changes at the modulation and nowhere else');
  assert.equal(rows[0].tonic, C);
  assert.equal(rows.at(-1).tonic, D);
  assert.ok(rows.every((r) => r.majorness >= -1 && r.majorness <= 1 && r.confidence >= 0 && r.confidence <= 1));
  assert.ok(rows.find((r) => r.tMs === 20000).majorness > 0 && rows.at(-1).majorness > 0, 'a major key reads major once it is established');
});

test('unpitched material yields no key regions worth trusting', () => {
  let seed = 9;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const frames = Array.from({ length: 32 * 40 }, () => Float32Array.from({ length: SEMIS }, () => rand()));
  const features = { rate: RATE, frames }, windows = bars(32);
  const chords = chordsForWindows(features, windows);
  assert.ok(chords.filter(Boolean).length <= 2, 'noise is not harmonised');
  const key = analyzeKey(features, windows, chords);
  assert.ok(key.confidence < 0.3, `noise key confidence ${key.confidence}`);
});

test('the harmonic downbeat is the beat the chords change on', () => {
  const chords = repeat([maj(C), maj(G), min(A), maj(F)], 6);
  const beatMs = 500;
  for (const lead of [0, 1, 2, 3]) {
    // `lead` beats of the first chord sound before the first full bar.
    const features = featuresFor(chords, { barMs: 4 * beatMs });
    const beatsMs = Array.from({ length: chords.length * 4 - 4 }, (_, i) => (4 - lead) % 4 * beatMs + i * beatMs);
    const found = downbeatPhaseFromHarmony(features, beatsMs, 4);
    assert.equal(found.phase, lead % 4 === 0 ? 0 : lead, `beats starting ${(4 - lead) % 4} into the bar`);
    assert.ok(found.confidence > 0.5);
  }
});

test('an unchanging chord gives the harmonic downbeat no opinion', () => {
  const features = featuresFor(repeat([maj(C)], 12), { barMs: 2000 });
  const beatsMs = Array.from({ length: 44 }, (_, i) => i * 500);
  assert.ok(downbeatPhaseFromHarmony(features, beatsMs, 4).confidence < 0.3);
  assert.equal(downbeatPhaseFromHarmony(features, beatsMs.slice(0, 6), 4).confidence, 0, 'too few beats');
});

test('harmony survives the analysis bundle, and a damaged copy is refused', () => {
  const data = {
    timeline: [], barGrid: [{ ms: 0, tick: 0, numerator: 4, denominator: 4 }], durationMs: 8000, bpm: 120, beatPeriodMs: 500,
    firstBarMs: 0, phaseConfidence: 0.5, downbeatConfidence: 0.5, meterConfidence: 0.5, confidence: 0.5,
    harmony: {
      key: { tonic: 9, mode: 'minor', confidence: 0.8 },
      regions: [{ tMs: 0, endMs: 8000, tonic: 9, mode: 'minor', confidence: 0.8 }],
      chords: [{ tMs: 0, endMs: 2000, root: 9, quality: 'minor', confidence: 1 }, { tMs: 2000, endMs: 4000, root: 5, quality: 'major', confidence: 0.4 }],
    },
  };
  const packed = JSON.parse(JSON.stringify(packBundle(data, { fingerprint: { key: 'k' } })));
  const back = unpackBundle(packed);
  assert.ok(back, 'bundle reads back');
  assert.deepEqual(back.harmony.key, data.harmony.key);
  assert.deepEqual(back.harmony.regions, data.harmony.regions);
  assert.deepEqual(back.harmony.chords.map((c) => [c.tMs, c.endMs, c.root, c.quality]), [[0, 2000, 9, 'minor'], [2000, 4000, 5, 'major']]);
  assert.ok(Math.abs(back.harmony.chords[1].confidence - 0.4) < 0.01);
  assert.equal(unpackBundle({ ...packed, harmony: { ...packed.harmony, key: { tonic: 14, mode: 'minor', confidence: 1 } } }), null);
  assert.equal(unpackBundle({ ...packed, harmony: { ...packed.harmony, chords: { ...packed.harmony.chords, count: 3 } } }), null);
  assert.equal(unpackBundle({ ...packed, harmony: null }).harmony, null, 'a bundle without harmony is still a bundle');
});
