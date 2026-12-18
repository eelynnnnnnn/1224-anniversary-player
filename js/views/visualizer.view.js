// @ts-check
import { prefersReducedMotion } from '../core/utils.js';

/**
 * @typedef {Object} Note
 * @property {number} angle   direction it drifts, from the record's centre
 * @property {number} dist    current distance from centre (px)
 * @property {number} life    1 → 0
 * @property {number} size    px
 * @property {number} tilt    rad
 * @property {number} sway    phase for a gentle side-to-side wobble
 * @property {'single'|'double'} kind
 * @property {string} color
 */

const NOTE_COLORS = Object.freeze({ blue: '#5f8fc9', yellow: '#d4a63c' });
const MAX_NOTES = 8;
const LIFE_SECONDS = 1.8;
const PEAK_ALPHA = 0.42;     // "very light"

/**
 * VisualizerView — on each beat, a small, faint music note pops out from the
 * edge of the record and drifts away. Receives numbers, draws pixels.
 */
export class VisualizerView {
  /** @type {HTMLCanvasElement} */ #canvas;
  /** @type {CanvasRenderingContext2D} */ #ctx;
  /** @type {Note[]} */ #notes = [];
  /** @type {number} */ #w = 0;
  /** @type {number} */ #h = 0;
  /** @type {boolean} */ #dirty = false;
  /** @type {'blue'|'yellow'} */ #tone = 'blue';
  /** @type {boolean} */ #reduced = prefersReducedMotion();

  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) throw new Error('VisualizerView: canvas unavailable');
    this.#canvas = canvas;
    this.#ctx = ctx;
    this.#resize();
    new ResizeObserver(() => this.#resize()).observe(canvas);
  }

  #resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.#canvas.getBoundingClientRect();
    this.#w = rect.width;
    this.#h = rect.height;
    this.#canvas.width = Math.max(1, Math.round(rect.width * dpr));
    this.#canvas.height = Math.max(1, Math.round(rect.height * dpr));
    this.#ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** @param {'blue'|'yellow'} tone */
  setTone(tone) { this.#tone = tone; }

  /**
   * Draw one frame.
   * @param {Uint8Array} _freq  (unused — notes only react to beats)
   * @param {{ level: number, beat: boolean, live: boolean, active: boolean, dt: number }} s
   */
  draw(_freq, { beat, active, dt }) {
    const w = this.#w;
    const h = this.#h;
    if (!w || !h) return;

    // Canvas is 1.3x the stage; the vinyl edge sits at ~0.445 of the stage.
    const stage = Math.min(w, h) / 1.3;
    const edge = stage * 0.46;

    if (beat && active && !this.#reduced && this.#notes.length < MAX_NOTES) this.#spawn(edge, stage);
    if (!this.#notes.length && !this.#dirty) return;   // idle: nothing to redraw

    const step = dt / 1000;
    const travel = stage * 0.16;                        // how far a note drifts over its life
    for (const n of this.#notes) {
      n.life -= step / LIFE_SECONDS;
      n.dist += (travel / LIFE_SECONDS) * step * (0.6 + n.life * 0.8);   // eases out as it fades
      n.sway += step * 3;
    }
    this.#notes = this.#notes.filter((n) => n.life > 0);

    const ctx = this.#ctx;
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h / 2;
    for (const n of this.#notes) {
      const age = 1 - n.life;
      const popIn = Math.min(1, age / 0.18);                       // quick pop…
      const scale = 0.55 + 0.45 * easeOutBack(popIn);
      const alpha = PEAK_ALPHA * Math.min(popIn, n.life / 0.6);    // …slow fade
      const x = cx + Math.cos(n.angle) * n.dist + Math.sin(n.sway) * stage * 0.006;
      const y = cy + Math.sin(n.angle) * n.dist - age * stage * 0.03; // floats up a touch
      this.#drawNote(x, y, n, scale, alpha);
    }
    this.#dirty = this.#notes.length > 0;
  }

  /**
   * @param {number} edge
   * @param {number} stage
   */
  #spawn(edge, stage) {
    // Avoid the top-right, where the tonearm sits.
    // Canvas angles: 0 = right, π/2 = down, so the top-right quarter is (1.5π, 2π).
    let angle = Math.random() * Math.PI * 2;
    if (angle > Math.PI * 1.5) angle -= Math.PI * 0.5;     // move it to the top-left instead
    const tone = Math.random() < 0.6 ? this.#tone : (this.#tone === 'blue' ? 'yellow' : 'blue');
    this.#notes.push({
      angle,
      dist: edge,
      life: 1,
      size: stage * (0.032 + Math.random() * 0.014),
      tilt: (Math.random() - 0.5) * 0.5,
      sway: Math.random() * Math.PI * 2,
      kind: Math.random() < 0.65 ? 'single' : 'double',
      color: NOTE_COLORS[tone],
    });
    this.#dirty = true;
  }

  /**
   * Hand-drawn ♪ / ♫ so it looks the same on every phone (no font dependence).
   * @param {number} x
   * @param {number} y
   * @param {Note} n
   * @param {number} scale
   * @param {number} alpha
   */
  #drawNote(x, y, n, scale, alpha) {
    const ctx = this.#ctx;
    const s = n.size * scale;
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.translate(x, y);
    ctx.rotate(n.tilt);
    ctx.fillStyle = n.color;
    ctx.strokeStyle = n.color;
    ctx.lineWidth = Math.max(1, s * 0.12);
    ctx.lineCap = 'round';

    const head = (/** @type {number} */ hx, /** @type {number} */ hy) => {
      ctx.beginPath();
      ctx.ellipse(hx, hy, s * 0.3, s * 0.22, -0.45, 0, Math.PI * 2);
      ctx.fill();
    };

    if (n.kind === 'single') {
      head(0, s * 0.5);
      ctx.beginPath();
      ctx.moveTo(s * 0.26, s * 0.45);
      ctx.lineTo(s * 0.26, -s * 0.55);
      ctx.quadraticCurveTo(s * 0.32, -s * 0.15, s * 0.62, -s * 0.05);   // flag
      ctx.stroke();
    } else {
      head(-s * 0.3, s * 0.55);
      head(s * 0.4, s * 0.4);
      ctx.beginPath();
      ctx.moveTo(-s * 0.04, s * 0.5);
      ctx.lineTo(-s * 0.04, -s * 0.45);
      ctx.moveTo(s * 0.66, s * 0.35);
      ctx.lineTo(s * 0.66, -s * 0.6);
      ctx.stroke();
      ctx.lineWidth = Math.max(1.2, s * 0.2);
      ctx.beginPath();                                                    // beam
      ctx.moveTo(-s * 0.04, -s * 0.45);
      ctx.lineTo(s * 0.66, -s * 0.6);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** @param {number} t 0..1 */
function easeOutBack(t) {
  const c = 1.6;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
}
