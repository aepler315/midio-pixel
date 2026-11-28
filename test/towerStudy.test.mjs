import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { buildTowerScore, sampleTower } from '../src/studies/tower/tower-score.js';

const asset = name => new URL('../src/studies/tower/' + name, import.meta.url);
const saved = JSON.parse(await readFile(asset('score.json'), 'utf8'));
const tau = 2 * Math.PI;

test('the original stereo recording reconstructs the shipped tower score', async () => {
  const wav = await readFile(asset('soundtrack.wav'));
  assert.equal(createHash('sha256').update(wav).digest('hex'), saved.sourceSha256);
  // Guy Wire ships as a PCM16 stereo WAV with a standard 44-byte header.
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 16), 'WAVEfmt ');
  assert.equal(wav.readUInt32LE(16), 16);
  assert.equal(wav.readUInt16LE(20), 1);
  assert.equal(wav.readUInt16LE(22), 2);
  assert.equal(wav.readUInt16LE(34), 16);
  assert.equal(wav.toString('ascii', 36, 40), 'data');
  assert.equal(wav.readUInt32LE(40), wav.length - 44);
  const sampleRate = wav.readUInt32LE(24);
  const frames = (wav.length - 44) / 4;
  const channels = [0, 1].map(c => {
    const plane = new Float32Array(frames);
    for (let i = 0; i < frames; i++) plane[i] = wav.readInt16LE(44 + i * 4 + c * 2) / 32768;
    return plane;
  });
  const rebuilt = buildTowerScore({ channels, sampleRate });
  assert.equal(rebuilt.duration, saved.duration);
  assert.equal(rebuilt.analysis.fableSlices, saved.analysis.fableSlices);
  assert.ok(rebuilt.analysis.detectedAttacks > 3);
  assert.deepEqual(rebuilt.analysis.phraseCenters, saved.analysis.phraseCenters);
  assert.deepEqual(rebuilt.events.map(e => e.bay), ['near', 'far', 'outside']);
  assert.equal(saved.events.length, rebuilt.events.length);
  for (const [i, event] of rebuilt.events.entries()) {
    const stored = saved.events[i];
    assert.equal(event.bay, stored.bay);
    for (const key of ['time', 'rise', 'amount', 'gap', 'phase', 'strength']) {
      assert.ok(Math.abs(event[key] - stored[key]) < 1e-5, event.bay + ' ' + key);
    }
  }
});

test('the three returns hold their positions and can be sought in either direction', () => {
  const [first, answer, returnToFirst] = saved.events;
  const still = { near: 0, far: 0, outside: 0, phase: 0 };
  assert.deepEqual(sampleTower(saved, 0), still);
  assert.deepEqual(sampleTower(saved, first.time), { ...still, phase: tau * first.time / saved.duration });
  const near = sampleTower(saved, 8);
  assert.equal(near.near, first.amount);
  assert.equal(near.far, 0);
  assert.equal(near.outside, 0);
  assert.equal(sampleTower(saved, 13.60).near, near.near, 'the louder intervening chord is held through');
  const afterAnswer = sampleTower(saved, 20);
  assert.equal(afterAnswer.near, near.near);
  assert.equal(afterAnswer.far, answer.amount);
  assert.equal(afterAnswer.outside, 0);
  const final = sampleTower(saved, saved.duration);
  assert.equal(final.phase, tau);
  assert.equal(final.near, final.outside);
  assert.equal(final.outside, returnToFirst.amount);
  assert.deepEqual(sampleTower(saved, 8), near);
  assert.deepEqual(sampleTower(saved, 0), still);
});

test('a silent file has a sweep clock and no displacements', () => {
  const score = buildTowerScore({ channels: [new Float32Array(22050)], sampleRate: 22050 });
  assert.deepEqual(score.events, []);
  assert.deepEqual(sampleTower(score, .5), { near: 0, far: 0, outside: 0, phase: Math.PI });
});
