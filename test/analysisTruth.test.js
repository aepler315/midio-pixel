// End to end: the real audioToTimeline, through a Node stand-in for the Web
// Audio band renders, on two synthetic songs whose facts are known
// (tools/lib/truth-songs.mjs). The full sixteen-song benchmark is
// `npm run bench:analysis`; these two guard the cases drum accents and a
// single whole-song key cannot answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runBench } from '../tools/bench-analysis.mjs';

test('four on the floor in a minor key: tempo, bar lines, key, chords and sections', async () => {
  const { songs: [song] } = await runBench({ ids: ['alt-Gm-132'] });
  const s = song.scores;
  assert.equal(s.tempo, 1, `tempo ${song.estimate.bpm}, not a hi-hat's 264`);
  assert.ok(s.downbeatF > 0.9, `bar lines from the harmony: downbeat F ${s.downbeatF}`);
  assert.equal(song.estimate.key, 'G minor', 'the minor key, not its relative major');
  assert.ok(s.chord > 0.9, `chords ${s.chord}`);
  assert.ok(s.boundaryF3s >= 0.8, `section boundaries ${s.boundaryF3s}`);
});

test('a song that modulates: one key change, found, and the home key kept', async () => {
  const { songs: [song] } = await runBench({ ids: ['keychange-C-D-116'] });
  const s = song.scores;
  assert.equal(song.estimate.key, 'C major', 'the key most of the song is in');
  assert.equal(s.keyOverTime, 1, 'C major, then D major');
  assert.equal(song.estimate.keyRegions, 2, 'the chord loop is not a string of key changes');
  assert.ok(s.downbeatF > 0.9 && s.chord > 0.9);
});
