// Only one watershed can be baking at a time. A quick succession of skips
// keeps at most the running job and the latest request. The stage cache
// coalesces requests for the same view before they reach this queue.
let running = false;
let waiting = null;

function cancelled() {
  return new DOMException('Stage preparation superseded', 'AbortError');
}

export function buildInWorker(input, signal, WorkerClass = globalThis.Worker) {
  if (signal?.aborted) return Promise.reject(cancelled());
  if (!WorkerClass) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    let worker, timer, settled = false;
    function finish(result, error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      worker?.terminate();
      if (waiting === job) waiting = null;
      else {
        running = false;
        const next = waiting;
        waiting = null;
        next?.start();
      }
      if (error) reject(error);
      else resolve(result);
    }
    function cancel() { finish(null, cancelled()); }
    const job = { cancel, start() {
      running = true;
      try {
        worker = new WorkerClass(new URL('./stageAssemblyWorker.js', import.meta.url), { type: 'module' });
        worker.onmessage = ({ data }) => finish(data.result, data.error ? new Error(data.error) : null);
        // Blocked module workers can still use the cooperative builder.
        worker.onerror = event => { event.preventDefault(); finish(null); };
        worker.onmessageerror = () => finish(null);
        timer = setTimeout(() => finish(null, new Error('Stage assembly timed out')), 120000);
        worker.postMessage(input);
      } catch { finish(null); }
    } };
    signal?.addEventListener('abort', cancel, { once: true });
    if (running) {
      waiting?.cancel();
      waiting = job;
    } else job.start();
  });
}

// Transfer ownership once, preserving shared tile references in both maps.
export function stageBuffers({ tiles, riverBankAtlas }) {
  const buffers = new Set();
  for (const tile of tiles.values()) {
    buffers.add(tile.heightsM.buffer);
    buffers.add(tile.flowBytes.buffer);
    if (tile.validMask) buffers.add(tile.validMask.buffer);
  }
  if (riverBankAtlas) {
    buffers.add(riverBankAtlas.data.buffer);
    buffers.add(riverBankAtlas.pageTable.buffer);
  }
  return [...buffers];
}
