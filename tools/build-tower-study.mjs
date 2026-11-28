import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const study = new URL('../src/studies/tower/', import.meta.url);
const output = new URL('../.smoke/tower-study-offline/', import.meta.url);

async function bundle(entry) {
  const result = await build({
    absWorkingDir: fileURLToPath(study),
    entryPoints: [entry],
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    define: { 'import.meta.url': 'globalThis.location.href' },
    target: 'es2021',
    legalComments: 'inline',
    charset: 'utf8',
  });
  return result.outputFiles[0].text;
}

function embed(html, marker, replacement) {
  if (!html.includes(marker)) throw new Error('Missing tower study template marker: ' + marker);
  return html.replace(marker, () => replacement);
}

function inlineScript(code) {
  return '<script>' + code.replace(/<\/script/gi, '<\\/script') + '</script>';
}

const [template, photo, soundtrack, score, player, worker] = await Promise.all([
  readFile(new URL('index.html', study), 'utf8'),
  readFile(new URL('tower.jpg', study)),
  readFile(new URL('soundtrack.wav', study)),
  readFile(new URL('score.json', study), 'utf8'),
  bundle('player.js'),
  bundle('score-worker.js'),
]);

const assets = {
  audio: 'data:audio/wav;base64,' + soundtrack.toString('base64'),
  score: JSON.parse(score),
};
const preload = [
  'window.towerAssets = ' + JSON.stringify(assets) + ';',
  'const towerWorkerURL = URL.createObjectURL(new Blob([' + JSON.stringify(worker) + '], {type:"text/javascript"}));',
  'window.towerAssets.createWorker = () => new Worker(towerWorkerURL);',
].join('\n');
let html = embed(template, 'src="tower.jpg"', 'src="data:image/jpeg;base64,' + photo.toString('base64') + '"');
html = embed(html, '<!-- packaged assets -->', inlineScript(preload));
html = embed(html, '<script type="module" src="player.js"></script>', inlineScript(player));

await mkdir(output, { recursive: true });
const file = new URL('Tower.html', output);
await writeFile(file, html);
console.log('Wrote ' + fileURLToPath(file));
