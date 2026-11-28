import { buildTowerScore } from './tower-score.js';
self.onmessage = async ({ data }) => {
  try { self.postMessage({ score: await buildTowerScore(data) }); }
  catch (error) { self.postMessage({ error: 'The song could not be analyzed. ' + error.message }); }
};
