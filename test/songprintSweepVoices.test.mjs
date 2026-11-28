import test from 'node:test';
import assert from 'node:assert/strict';
import { createSweepAudio } from '../src/audio/SongprintSweepAudio.js';
import { EnergyCurves } from '../src/audio/EnergyCurves.js';

const rateHz = 50;
const bands = () => Array.from({ length: 7 }, () => new Float32Array(250));
const note = (tMs, vel, src = 'midi') => ({ tMs, vel, src, role: 'RHYTHM' });
function reader(sim) {
  const sample = createSweepAudio(sim, { version: 2, tone: [0, 0, -10] });
  return (ms, out = {}) => { sample(out, ms, true, 0); return out; };
}

test('bass and treble follow their recorded bands independently and a held tone launches one wave', () => {
  const rmsBands = bands();
  rmsBands[1].fill(.3, 20, 105);
  rmsBands[6].fill(.24, 135, 140);
  const read = reader({ energyCurves: { rmsBands, rateHz }, conductor: {
    timeline: [note(410, .8, 'audio'), note(2400, 1, 'audio')] },
    songBeat: { snapshotAt: () => ({ beatIndex: 3, phase01: .1, confidence: .1 }) } });
  const before = read(399);
  assert.deepEqual(before.impacts, []);
  assert.equal(before.attack + before.energy + before.sustained + before.bass + before.treble, 0,
    'the next analysis frame cannot flare or lift the plate before its onset');
  const low = read(480);
  assert.ok(low.bass > .99 && low.treble === 0);
  assert.deepEqual(low.impacts.map(hit => hit.ageSec), [.08], 'two detectors heard the same attack');
  assert.ok(low.impacts[0].strength > .25);
  assert.equal(low.beatPosition, null);
  assert.deepEqual(read(1700).impacts, [], 'the drone has settled');
  assert.deepEqual(read(2500).impacts, [], 'a reported recording note in digital silence is discarded');
  const high = read(2750);
  assert.ok(high.bass === 0 && high.treble > .99);
  assert.equal(high.impacts[0].ageSec, .05);
  assert.ok(high.impacts[0].strength > .8);
  const rest = read(2900);
  assert.equal(rest.bass + rest.treble, 0);
  assert.equal(rest.impacts[0].ageSec, .2);
  assert.deepEqual(read(3900).impacts, []);
  assert.deepEqual(read(480), low, 'out-of-order sampling reconstructs the early passage');
  const boundary = read(400 - 1e-12);
  assert.ok(boundary.attack > .99 && boundary.bass > .99);
  assert.equal(boundary.impacts[0].ageSec, 0, 'unit conversions keep an exact boundary on the struck frame');
  rmsBands[1].fill(.3);
  rmsBands[6].fill(0);
  const drone = reader({ energyCurves: { rmsBands, rateHz } });
  for (const ms of [0, 300, 800, 1500, 4000]) {
    assert.deepEqual(drone(ms).impacts, [], 'a recording that starts mid-drone has no observed rise');
    assert.equal(drone(ms).attack, 0);
  }
});

test('isolated soft and loud strokes retain their different strengths across a long rest', () => {
  const rmsBands = bands();
  rmsBands[0][20] = .08;
  rmsBands[0][140] = .4;
  const read = reader({ energyCurves: { rmsBands, rateHz } });
  const soft = read(400), loud = read(2800);
  assert.ok(soft.bass > .2 && soft.bass < .4 && loud.bass > .99);
  assert.ok(soft.impacts[0].strength > .2 && soft.impacts[0].strength < .4);
  assert.ok(loud.impacts[0].strength > .99);
});

test('a 60 ms double stroke survives within either detector and only its nearest counterpart merges', () => {
  const rmsBands = bands();
  rmsBands[0][20] = .4;
  rmsBands[0][23] = .4;
  const energyCurves = { rmsBands, rateHz };
  const ages = read => read(480).impacts.map(hit => hit.ageSec);
  assert.deepEqual(ages(reader({ energyCurves })), [.02, .08], 'two isolated PCM strokes');
  assert.deepEqual(ages(reader({ conductor: { timeline: [note(400, .8), note(460, .7)] } })), [.02, .08],
    'two authored MIDI strikes');

  rmsBands[0][22] = .004; // Quiet pre-attack energy at the note detector's timestamp.
  const measured = (...events) => reader({ energyCurves, conductor: { timeline: events } });
  assert.deepEqual(ages(measured(note(450, .8, 'audio'))), [.03, .08],
    'the 450 ms note pairs with the 460 ms rise, leaving the 400 ms rise intact');
  assert.deepEqual(ages(measured(note(407, .7, 'audio'), note(450, .8, 'audio'))), [.03, .08],
    'two independent double detections yield two physical impacts');
});

test('a MIDI chord produces one impact and only the four newest observed attacks remain in the window', () => {
  const energyCurves = new EnergyCurves(5000, rateHz);
  energyCurves.bands[0].fill(.45, 40, 80);
  energyCurves.bands[5].fill(.8, 110, 130);
  const timeline = [note(800, .3), note(800, .9), note(940, .5), note(1060, .7),
    note(1170, .2), note(1280, .6), note(1460, .8)];
  const read = reader({ energyCurves, conductor: { timeline } });
  assert.deepEqual(read(799).impacts, []);
  const chord = read(800);
  assert.deepEqual(chord.impacts, [{ ageSec: 0, strength: .9 }]);
  assert.ok(Math.abs(chord.bass - .45) < .00001 && chord.treble === 0);
  assert.deepEqual(read(1400).impacts.map(hit => hit.ageSec), [.12, .23, .34, .46]);
  const scratch = read(1500);
  assert.equal(scratch.impacts.length, 4);
  read(2250, scratch);
  assert.ok(scratch.bass === 0 && Math.abs(scratch.treble - .8) < .00001);
  assert.deepEqual(read(799, scratch).impacts, []);
  assert.deepEqual(read(800, scratch), chord);
});

test('partial analysis and old data carry only the evidence available at the sampled time', () => {
  const read = reader({ biomes: { analyzedThroughMs: 2000 }, conductor: { timeline: [
    note(900, .8, 'audio'), { ...note(1100, .9, 'audio'), pitchProvenance: 'synthetic' },
    { ...note(1200, 1, 'audio'), role: 'PAD' }, note(1600, .6, 'audio'),
  ] }, energyCurves: { globalEnergy: ms => ms < 1400 ? .3 : 0 } });
  const scratch = read(1800);
  assert.equal(scratch.bass + scratch.treble, 0, 'level alone carries no frequency split');
  assert.deepEqual(scratch.impacts, [{ ageSec: .9, strength: .8 }]);
  assert.deepEqual(read(2050, scratch).impacts, [], 'stale impacts clear past partial coverage');
  const descriptorOnly = reader({})(400);
  assert.ok(descriptorOnly.energy > 0);
  assert.equal(descriptorOnly.bass + descriptorOnly.treble, 0);
  assert.deepEqual(descriptorOnly.impacts, []);
});
