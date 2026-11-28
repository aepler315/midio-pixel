import { prepareTower } from './tower-render.js';
import { sampleTower } from './tower-score.js';

const byId = id => document.getElementById(id);
const picture = byId('picture'), audio = byId('audio'), seek = byId('seek');
const ctx = picture.getContext('2d', { alpha: false });
const media = window.towerAssets ?? { score: 'score.json', audio: 'soundtrack.wav' };
const held = { near: 0, far: 0, outside: 0 };
let material, score, comparing = false, requestId = 0, worker, candidateUrl, audioUrl, animation = 0;
let lastNear, lastFar, lastOutside;

function clock(t) {
  const s = Math.max(0, Math.floor(t || 0));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

function notice(message = '') {
  byId('notice').textContent = message;
  byId('notice').hidden = !message;
}

function drawAt(t) {
  if (!material || !score) return;
  const state = comparing ? held : sampleTower(score, t);
  if (lastNear === state.near && lastFar === state.far && lastOutside === state.outside) return;
  material.draw(ctx, picture.width, picture.height, state);
  lastNear = state.near; lastFar = state.far; lastOutside = state.outside;
}

function sync() {
  if (!score) return;
  const t = audio.currentTime;
  drawAt(t);
  seek.value = String(t);
  byId('clock').textContent = clock(t) + ' / ' + clock(score.duration);
  byId('play').textContent = audio.ended ? 'Replay' : audio.paused ? 'Play' : 'Pause';
}

function tick() {
  animation = 0;
  sync();
  if (!audio.paused && !audio.ended) animation = requestAnimationFrame(tick);
}

function adopt(next, url, title) {
  audio.pause();
  score = next;
  audio.src = url;
  audio.load();
  if (audioUrl && audioUrl !== url) URL.revokeObjectURL(audioUrl);
  audioUrl = url.startsWith('blob:') ? url : undefined;
  seek.max = String(score.duration);
  seek.disabled = false;
  byId('play').disabled = false;
  byId('original').disabled = false;
  byId('track').textContent = title;
  lastNear = undefined;
  sync();
}

async function toggle() {
  if (!score) return;
  if (!audio.paused) return audio.pause();
  if (audio.ended) audio.currentTime = 0;
  try { await audio.play(); }
  catch (error) { notice('Playback could not start. ' + error.message); }
}

const api = window.towerStudy = { audio, drawAt, sampleAt: t => sampleTower(score, t), get score() { return score; } };
api.ready = (async () => {
  const still = byId('still');
  const scorePromise = typeof media.score === 'string' ? fetch(media.score).then(r => {
    if (!r.ok) throw Error('The example score could not be loaded.');
    return r.json();
  }) : media.score;
  const [, first] = await Promise.all([still.decode(), scorePromise]);
  material = await prepareTower(still);
  adopt(first, media.audio, first.title ?? 'Study recording');
  picture.hidden = false;
  still.hidden = true;
})();
api.ready.catch(error => notice('The study could not open. ' + error.message));

byId('play').onclick = toggle;
audio.addEventListener('play', () => { if (!animation) tick(); });
for (const event of ['pause', 'ended', 'seeking', 'seeked', 'timeupdate', 'loadedmetadata']) audio.addEventListener(event, sync);
audio.addEventListener('error', () => notice('This audio file could not be played.'));
seek.oninput = () => { audio.currentTime = Number(seek.value); sync(); };

function original(on) {
  comparing = on;
  byId('original').setAttribute('aria-pressed', String(on));
  if (score) drawAt(audio.currentTime);
}
const compare = byId('original');
compare.onpointerdown = event => { compare.setPointerCapture(event.pointerId); original(true); };
compare.onlostpointercapture = () => original(false);
compare.onkeydown = e => { if ([' ', 'Enter'].includes(e.key)) { e.preventDefault(); original(true); } };
compare.onkeyup = e => { if ([' ', 'Enter'].includes(e.key)) { e.preventDefault(); original(false); } };
compare.onblur = () => original(false);
document.addEventListener('keydown', e => {
  if (e.code === 'Space' && [document.body, document.documentElement, picture].includes(e.target)) {
    e.preventDefault();
    if (!e.repeat) toggle();
  }
});
const full = byId('fullscreen');
full.hidden = !document.fullscreenEnabled;
full.onclick = async () => {
  try { if (document.fullscreenElement) await document.exitFullscreen(); else await byId('player').requestFullscreen(); }
  catch { notice('Fullscreen is unavailable in this window.'); }
};
document.addEventListener('fullscreenchange', () => { full.textContent = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen'; });

byId('choose').onchange = async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  event.target.value = '';
  const id = ++requestId;
  worker?.terminate(); worker = undefined;
  if (candidateUrl) URL.revokeObjectURL(candidateUrl);
  candidateUrl = URL.createObjectURL(file);
  try {
    await api.ready;
    if (id !== requestId) return;
    audio.pause(); notice('Listening for the returning figure…');
    const decoder = new OfflineAudioContext(1, 1, 22050);
    const decoded = await decoder.decodeAudioData(await file.arrayBuffer());
    if (id !== requestId) return;
    const channels = Array.from({ length: Math.min(2, decoded.numberOfChannels) }, (_, i) => decoded.getChannelData(i).slice());
    worker = media.createWorker ? media.createWorker() : new Worker(new URL('./score-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (id !== requestId) return;
      worker.terminate(); worker = undefined;
      if (data.error) { URL.revokeObjectURL(candidateUrl); candidateUrl = undefined; return notice(data.error); }
      adopt(data.score, candidateUrl, file.name.replace(/\.[^.]+$/, ''));
      candidateUrl = undefined;
      const count = data.score.events.length;
      if (count === 0) notice('No clear accent found. The photograph stays still.');
      else if (count === 1) notice('One opening moves at the first clear accent and holds.');
      else notice();
      toggle();
    };
    worker.onerror = () => {
      if (id !== requestId) return;
      worker.terminate(); worker = undefined;
      URL.revokeObjectURL(candidateUrl); candidateUrl = undefined;
      notice('The song could not be analyzed.');
    };
    worker.postMessage({ channels, sampleRate: decoded.sampleRate }, channels.map(c => c.buffer));
  } catch (error) {
    if (id === requestId) {
      if (candidateUrl) URL.revokeObjectURL(candidateUrl);
      candidateUrl = undefined;
      notice('The song could not be opened. ' + error.message);
    }
  }
};
