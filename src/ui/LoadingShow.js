// The analyser paints a silent, low-resolution mountain profile.
import { Role } from '../core/NoteEvent.js';
import { kickEnv } from '../world/MountainChoreo.js';

export const PATTERN_SPAN_MS = 8000;
const THUMP_MIN_GAP_FRAC = 0.45; // of a beat: closer kicks become hats

/**
 * Distill a song's kick timeline into a loopable minimal percussion track.
 * @returns {{loopMs:number, hits:Array<{tMs:number, vel:number, kind:'thump'|'hat'}>}}
 */
export function buildPercussionPattern(timeline, bpm = 120, spanMs = PATTERN_SPAN_MS) {
  const beatMs = 60000 / (bpm || 120);
  const barMs = beatMs * 4;
  const kicks = (timeline || [])
    .filter((e) => e.role === Role.RHYTHM && e.kick && e.tMs < spanMs)
    .sort((a, b) => a.tMs - b.tMs);

  const hits = [];
  let lastThumpMs = -Infinity;
  for (const k of kicks) {
    if (k.tMs - lastThumpMs >= beatMs * THUMP_MIN_GAP_FRAC) {
      hits.push({ tMs: k.tMs, vel: k.vel, kind: 'thump' });
      lastThumpMs = k.tMs;
    } else {
      hits.push({ tMs: k.tMs, vel: k.vel * 0.5, kind: 'hat' });
    }
  }
  if (hits.length === 0) {
    // A kickless (or silent-open) song still deserves a pulse: four-on-the-floor.
    for (let b = 0; b < 16; b++) hits.push({ tMs: b * beatMs, vel: 0.7, kind: 'thump' });
  }
  const lastMs = hits[hits.length - 1].tMs;
  const loopMs = Math.max(barMs, Math.ceil((lastMs + 1) / barMs) * barMs);
  return { loopMs, hits };
}

export class LoadingShow {
  constructor({ canvasEl, textEl, barFillEl, audioEngine }) {
    this.canvas = canvasEl;
    this.textEl = textEl;
    this.barFillEl = barFillEl;
    this.ae = audioEngine;
    this._timer = null;
    this._raf = 0;
    this._session = 0;
    this._active = false;
  }

  get active() { return this._active; }

  /** Begin the show. `timelineData` is optional -- pass null for a
   *  visual-only run (ridge + progress bar, no percussion loop),
   *  the mode used before a timeline exists yet (e.g. while an audio file
   *  is still being separated/analyzed). Returns a session token for
   *  stop(). */
  start(timelineData = null) {
    this.stop(this._session);
    const session = ++this._session;
    const ctx = this.ae.ctx;
    this._thumps = []; // scheduled thump ctx-times, for the visual flinch
    this._active = true;

    if (timelineData) {
      const pattern = buildPercussionPattern(timelineData.timeline, timelineData.bpm || 120);
      const t0 = ctx.currentTime + 0.25;
      let cursor = 0; // absolute pattern time scheduled so far, ms

      const scheduleHit = (h, whenSec) => {
        // Visual flinch only — never voice thumps/hats into the master
        // bus. Those oscillator clicks are what the player hears as a
        // "keyboard / SFX layer" once the real song starts, because
        // already-scheduled Web Audio nodes survive stop().
        if (h.kind === 'thump') {
          this._thumps.push(whenSec);
          if (this._thumps.length > 64) this._thumps.splice(0, 32);
        }
      };

      this._timer = setInterval(() => {
        const horizonMs = (ctx.currentTime - t0) * 1000 + 400;
        while (cursor < horizonMs) {
          const loopBase = Math.floor(cursor / pattern.loopMs) * pattern.loopMs;
          const segEnd = Math.min(horizonMs, loopBase + pattern.loopMs);
          for (const h of pattern.hits) {
            const abs = loopBase + h.tMs;
            if (abs >= cursor && abs < segEnd) scheduleHit(h, t0 + abs / 1000);
          }
          cursor = segEnd;
        }
      }, 120);
    } else {
      this._timer = null; // nothing to schedule yet -- the show is visual-only
    }

    const draw = () => {
      if (session !== this._session) return;
      this._draw(ctx.currentTime);
      this._raf = requestAnimationFrame(draw);
    };
    this._raf = requestAnimationFrame(draw);
    return session;
  }

  /** Staged-progress label for the audio-separation load screen: a plain
   *  status line plus an optional 0..1 fill fraction. */
  setStage(text, frac = null) {
    if (this.textEl) this.textEl.textContent = text;
    if (this.barFillEl) this.barFillEl.style.width = frac != null ? `${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%` : '10%';
  }

  /** Stops scheduling/drawing. Pass the token from start() so a stale
   *  finally-block can't kill a newer session. */
  stop(session = this._session) {
    if (session !== this._session) return;
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
    cancelAnimationFrame(this._raf);
    this._active = false;
  }

  _draw(nowSec) {
    const c = this.canvas;
    if (!c) return;
    const ctx2d = c.getContext('2d');
    ctx2d.clearRect(0, 0, c.width, c.height);
    // Flinch: envelope since the most recent scheduled thump at/behind now.
    let last = -Infinity;
    for (const t of this._thumps || []) if (t <= nowSec && t > last) last = t;
    const env = kickEnv((nowSec - last) * 1000);
    const x0 = Math.floor(c.width * ((nowSec / 3) % 1));
    for (let x = 0; x < c.width; x++) {
      const u = x / c.width;
      const relief = Math.max(0, 0.34 - Math.abs(u - 0.25), 0.73 - 1.7 * Math.abs(u - 0.55), 0.52 - 1.4 * Math.abs(u - 0.75))
        + Math.sin(u * 83) * 0.032 + Math.sin(u * 37) * 0.05;
      const y = Math.round((0.96 - relief) * c.height);
      ctx2d.fillStyle = '#25374c';
      ctx2d.fillRect(x, y, 1, c.height - y);
      ctx2d.fillStyle = Math.abs(x - x0) < 7 + env * 8 ? '#ffe0aa' : '#80cdbf';
      ctx2d.fillRect(x, y, 1, 1);
    }
  }
}
