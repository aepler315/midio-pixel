import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildInWorker, stageBuffers } from '../src/world/alpine/StageBuilder.js';

test('a rapid skip keeps just the active and newest watershed and releases workers', async () => {
  const jobs = [];
  class Worker {
    postMessage(id) { this.id = id; jobs.push(this); }
    terminate() { this.dead = true; }
  }
  const controller = new AbortController();
  const a = buildInWorker(1, controller.signal, Worker);
  const b = buildInWorker(2, null, Worker);
  const c = buildInWorker(3, null, Worker);
  await assert.rejects(b, { name: 'AbortError' });
  assert.deepEqual(jobs.map(j => j.id), [1]);
  controller.abort();
  await assert.rejects(a, { name: 'AbortError' });
  assert.deepEqual(jobs.map(j => j.id), [1, 3]);
  jobs[1].onmessage({ data: { result: 42 } });
  assert.equal(await c, 42);
  assert.ok(jobs.every(j => j.dead));
  assert.equal(await buildInWorker(4, null, class { constructor() { throw new Error('blocked'); } }), null);
  const invalid = buildInWorker(5, null, Worker);
  jobs[2].onmessage({ data: { error: 'invalid pin' } });
  await assert.rejects(invalid, /invalid pin/);
});

test('tile arrays transfer once, retaining both indices and river bank page table', () => {
  const flow = new Uint8Array([1, 2]);
  const tile = { heightsM: new Float32Array([410]), flowBytes: flow, validMask: flow.subarray(0, 1) };
  const source = { tiles: new Map([['t', tile]]), byIndex: new Map([['0,0', tile]]),
    riverBankAtlas: { data: new Uint8Array([73]), pageTable: new Uint8Array([1]) } };
  const copy = structuredClone(source, { transfer: stageBuffers(source) });
  assert.equal(tile.heightsM.byteLength, 0);
  assert.equal(source.riverBankAtlas.pageTable.byteLength, 0);
  assert.equal(copy.byIndex.get('0,0'), copy.tiles.get('t'));
  assert.equal(copy.tiles.get('t').heightsM[0], 410);
  assert.equal(copy.riverBankAtlas.data[0], 73);
});
