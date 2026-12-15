import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildStereoField, stereoFieldAt } from '../src/audio/StereoField.js';
import { EnergyCurves } from '../src/audio/EnergyCurves.js';
import { RidgeMotionHistory, createRidgeMusicSampler } from '../src/world/RidgeMotionHistory.js';

const rate = 48000;
function field(left, right) {
  const channels = [left, right].map(channel => Float32Array.from({ length: 3 * rate }, (_, i) => channel(i / rate)));
  return buildStereoField({ length: channels[0].length, numberOfChannels: 2, sampleRate: rate, getChannelData: c => channels[c] });
}
const tone = t => .2 * Math.sin(2 * Math.PI * 440 * t);
const read = (left, right) => stereoFieldAt(field(left, right), 2900);

test('RMS balance mirrors on channel exchange and survives polarity inversion', () => {
  const quiet = t => tone(t) / 3;
  const right = read(quiet, tone), left = read(tone, quiet);
  assert.ok(Math.abs(right.balance - .5) < .01);
  assert.equal(left.balance, -right.balance);
  assert.ok(right.width < .001, 'a single panned tone is coherent');
  assert.deepEqual(read(tone, t => -quiet(t)), left);
  const one = read(() => 0, tone);
  assert.ok(one.balance > .99 && one.width === 0);
});

test('stereo spread requires two independent signals and real level', () => {
  const empty = { balance: 0, width: 0 };
  assert.deepEqual(stereoFieldAt(buildStereoField({ numberOfChannels: 1 }), 1000), empty);
  assert.deepEqual(read(tone, tone), empty);
  assert.deepEqual(read(tone, t => -tone(t)), empty);
  assert.deepEqual(read(() => 0, () => 0), empty);
  assert.deepEqual(read(() => 1e-8, () => 0), empty);
  const wide = read(tone, t => .2 * Math.sin(2 * Math.PI * 669 * t));
  assert.ok(wide.width > .85 && Math.abs(wide.balance) < .03);
});

test('a new pan has no pre-echo and seeks reproduce the same field', () => {
  const scene = field(tone, t => t < 1 ? tone(t) : 0);
  assert.deepEqual(stereoFieldAt(scene, 999.9), { balance: 0, width: 0 });
  const during = stereoFieldAt(scene, 1450);
  assert.ok(during.balance < -.35 && during.balance > -.95);
  assert.ok(stereoFieldAt(scene, 3200).balance < -.95);
  assert.deepEqual(stereoFieldAt(scene, 1450), during);
});

function history(band, rateHz = 100) {
  const c = new EnergyCurves(6000, rateHz);
  c.bands[3].fill(.6);
  c.bands[band].fill(.9, rateHz);
  c.rmsBands = c.bands.map(b => b.map(v => v * .05));
  return new RidgeMotionHistory({ durationMs: 6000, energyCurves: c });
}

test('the persistent band floor distinguishes new bass and treble from held sound across rates', () => {
  const bass = history(0), top = history(6);
  assert.equal(bass.sample(999.9).lowBurst01, 0);
  assert.ok(bass.sample(1100).lowBurst01 > .45);
  assert.ok(bass.sample(1100).highBurst01 < .05);
  assert.ok(top.sample(1100).lowBurst01 < .05 && top.sample(1100).highBurst01 > .45);
  assert.ok(top.sample(3000).highBurst01 < .01, 'the same treble becomes a sustained bed');
  assert.ok(Math.abs(top.sample(1100).highBurst01 - history(6, 50).sample(1100).highBurst01) < .04);
  const mixed = createRidgeMusicSampler({ previous: bass, primary: top, handoffStartMs: 850 });
  assert.equal(mixed.sample(1100).lowBurst01, bass.sample(1100).lowBurst01 / 2);
  assert.equal(mixed.sample(1100).highBurst01, (bass.sample(1100).highBurst01 + top.sample(1100).highBurst01) / 2);
  const saved = top.sample(1111.25);
  for (let t = 2000; t < 6000; t += 20) top.sample(t);
  assert.deepEqual(top.sample(1111.25), saved);
});

test('a weaker concurrent rise cannot stack on a stronger one or trigger the other light', () => {
  const curves = new EnergyCurves(6000, 100);
  curves.bands[3].fill(.6);
  curves.bands[6].fill(.9, 100);
  curves.bands[4].fill(.65, 100);
  curves.bands[5].fill(.35, 100);
  curves.rmsBands = curves.bands.map(b => b.map(v => v * .05));
  const several = new RidgeMotionHistory({ durationMs: 6000, energyCurves: curves });
  const single = history(6);
  for (const at of [10, 980, 1000, 1030, 1100, 1200, 3000]) {
    assert.equal(several.sample(at).highBurst01, single.sample(at).highBurst01);
    assert.equal(several.sample(at).lowBurst01, 0);
  }
  assert.equal(single.sample(10).highBurst01, 0, 'a recording already playing at the start has no invented attack');
});

test('terrain register follows the calibrated band centroid causally across seeks, sample rates and analysis upgrades', () => {
  const low = history(0), high = history(6), slow = history(6, 50);
  assert.equal(high.sample(999.999).register01, .5);
  assert.ok(high.sample(1120).register01 > .5 && high.sample(1800).register01 > high.sample(1120).register01);
  assert.ok(Math.abs(high.sample(1500).register01 - slow.sample(1500).register01) < 1e-10);
  assert.ok(Math.abs(low.sample(5600).register01 - .2) < 1e-4);
  assert.ok(Math.abs(high.sample(5600).register01 - .8) < 1e-4);
  const mixed = createRidgeMusicSampler({ previous: low, primary: high, handoffStartMs: 2600 });
  assert.equal(mixed.sample(2600).register01, low.sample(2600).register01);
  assert.ok(Math.abs(mixed.sample(2850).register01 - .5) < 1e-10);
  assert.equal(mixed.sample(3100).register01, high.sample(3100).register01);
  const heard = mixed.sample(2761.25);
  for (let i = 0; i < 6000; i += 15) mixed.sample(i);
  assert.deepEqual(mixed.sample(2761.25), heard);
});
