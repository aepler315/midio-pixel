// One job per worker. The owner terminates this realm after transfer so
// decoded source packages and temporary flood/erosion grids are released.
import { loadTerrainPackage, sha256Hex } from './RangeAssets.js';
import { loadSongRangeStage } from './StageAssembly.js';
import { stageBuffers } from './StageBuilder.js';
import catalog from '../terrain/massifCatalogData.js';

globalThis.onmessage = async ({ data: { view, baseUrl, reliefScale } }) => {
  try {
    const result = await loadSongRangeStage(view, {
      catalog, baseUrl, reliefScale, loadPackage: loadTerrainPackage, sha256Hex, inWorker: true,
    });
    globalThis.postMessage({ result }, stageBuffers(result.data));
  } catch (error) {
    globalThis.postMessage({ error: String(error?.message || error) });
  }
};
