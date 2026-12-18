// @ts-check
import { prefersReducedMotion } from '../core/utils.js';

/**
 * @typedef {'heart'|'sparkle'|'petal'|'confetti'} ParticleKind
 * @typedef {Object} Particle
 * @property {number} x
 * @property {number} y
 * @property {number} vx      px/s
 * @property {number} vy      px/s
 * @property {number} g       gravity px/s²
 * @property {number} rot     rad
 * @property {number} vr      rad/s
 * @property {number} size    px
 * @property {number} life    seconds remaining
 * @property {number} maxLife seconds
 * @property {number} sway    horizontal sway amplitude
 * @property {number} phase
 * @property {number} alpha   peak opacity
 * @property {ParticleKind} kind
 * @property {string} color
 */

const PALETTE = Object.freeze({
  blue: ['#9cc1ea', '#4a78b0', '#cfe2f6', '#ffffff'],
  yellow: ['#f3d47d', '#c99a2e', '#fcefbd', '#ffffff'],
});
const AMBIENT_MAX = 22;
const FRONT_MAX = 220;

/**
 * ParticlesView — two full-screen canvases:
 *  • back: slow ambient hearts/sparkles drifting up behind the UI (speed follows the music)
 *  • front: one-off celebrations (heart bursts, petal showers) above the UI
 * Pure presentation: told *when* by the controller, decides only *how it looks*.
 */
export class ParticlesView {
  /** @type {HTMLCanvasElement} */ #backCanvas;
  /** @type {HTMLCanvasElement} */ #frontCanvas;
  /** @type {CanvasRenderingContext2D} */ #back;
  /** @type {CanvasRenderingContext2D} */ #front;
  /** @type {Particle[]} */ #ambient = [];
  /** @type {Particle[]} */ #fx = [];
  /** @type {number} */ #w = 0;
  /** @type {number} */ #h = 0;
  /** @type {boolean} */ #frontDirty = false;
  /** @type {'blue'|'yellow'} */ #tone = 'blue';
  /** @type {boolean} */ #reduced = prefersReducedMotion();
  /** @type {boolean} */ #ambientOn = false;

  /**
   * @param {HTMLCanvasElement} backCanvas
   * @param {HTMLCanvasElement} frontCanvas
   */
  constructor(backCanvas, frontCanvas) {
    const back = backCanvas?.getContext('2d');
    const front = frontCanvas?.getContext('2d');
    if (!back || !front) throw new Error('ParticlesView: canvases unavailable');
    this.#backCanvas = backCanvas;
    this.#frontCanvas = frontCanvas;
    this.#back = back;
    this.#front = front;
    this.#resize();
    window.addEventListener('resize', () => this.#resize(), { passive: true });
  }

  #resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.#w = window.innerWidth;
    this.#h = window.innerHeight;
    for (const [canvas, ctx] of /** @type {const} */ ([[this.#backCanvas, this.#back], [this.#frontCanvas, this.#front]])) {
      canvas.width = Math.round(this.#w * dpr);
      canvas.height = Math.round(this.#h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  /** @param {'blue'|'yellow'} tone */
  setTone(tone) { this.#tone = tone; }

  /** Start the ambient drift (after the intro). */
  startAmbient() { this.#ambientOn = !this.#reduced; }

  /**
   * Heart + sparkle explosion from a point.
   * @param {number} x
   * @param {number} y
   * @param {{ count?: number, power?: number }} [opts]
   */
  burst(x, y, { count = 30, power = 1 } = {}) {
    const n = this.#reduced ? Math.min(6, count) : count;
    for (let i = 0; i < n && this.#fx.length < FRONT_MAX; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = (160 + Math.random() * 320) * power;
      const kinds = /** @type {ParticleKind[]} */ (['heart', 'heart', 'sparkle', 'confetti']);
      this.#fx.push(this.#make({
        x, y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 120 * power,
        g: 420,
        kind: kinds[i % kinds.length],
        size: 7 + Math.random() * 9,
        life: 1.2 + Math.random() * 0.8,
      }));
    }
    this.#frontDirty = true;
  }

  /**
   * Petals and hearts drifting down from the top of the screen.
   * @param {{ count?: number }} [opts]
   */
  shower({ count = 26 } = {}) {
    const n = this.#reduced ? 0 : count;
    for (let i = 0; i < n && this.#fx.length < FRONT_MAX; i++) {
      this.#fx.push(this.#make({
        x: Math.random() * this.#w,
        y: -20 - Math.random() * this.#h * 0.35,
        vx: -15 + Math.random() * 30,
        vy: 70 + Math.random() * 90,
        g: 0,
        kind: i % 4 === 0 ? 'heart' : 'petal',
        size: 8 + Math.random() * 8,
        life: 4.5 + Math.random() * 2,
        sway: 20 + Math.random() * 30,
      }));
    }
    this.#frontDirty = true;
  }

  /**
   * @param {Partial<Particle> & { x: number, y: number, kind: ParticleKind }} p
   * @returns {Particle}
   */
  #make(p) {
    const palette = PALETTE[this.#tone];
    const life = p.life ?? 2;
    return {
      vx: 0, vy: 0, g: 0, sway: 0, alpha: 0.95, size: 10,
      rot: Math.random() * Math.PI * 2,
      vr: (-2 + Math.random() * 4),
      phase: Math.random() * Math.PI * 2,
      color: palette[Math.floor(Math.random() * palette.length)],
      ...p,
      life,
      maxLife: life,
    };
  }

  /**
   * Per-frame update from the controller loop.
   * @param {number} dt ms
   * @param {{ level: number, beat: boolean, active: boolean }} s
   */
  frame(dt, { level, beat, active }) {
    const step = dt / 1000;
    this.#updateAmbient(step, level, beat, active);
    this.#drawLayer(this.#back, this.#ambient, true);

    if (this.#fx.length || this.#frontDirty) {
      this.#step(this.#fx, step);
      this.#fx = this.#fx.filter((p) => p.life > 0 && p.y < this.#h + 60);
      this.#drawLayer(this.#front, this.#fx, false);
      this.#frontDirty = this.#fx.length > 0;
    }
  }

  /**
   * @param {number} step
   * @param {number} level
   * @param {boolean} beat
   * @param {boolean} active
   */
  #updateAmbient(step, level, beat, active) {
    if (this.#ambientOn && this.#ambient.length < AMBIENT_MAX && Math.random() < step * 3) {
      this.#ambient.push(this.#make({
        x: Math.random() * this.#w,
        y: this.#h + 20,
        vx: 0,
        vy: -(18 + Math.random() * 26),
        kind: Math.random() < 0.6 ? 'heart' : 'sparkle',
        size: 6 + Math.random() * 8,
        life: 18,
        sway: 12 + Math.random() * 18,
        alpha: 0.28 + Math.random() * 0.22,
      }));
    }
    // Music makes the room "lift": everything drifts faster, and beats give a little kick.
    const boost = active ? 1 + level * 3.2 + (beat ? 1.5 : 0) : 0.6;
    for (const p of this.#ambient) {
      p.phase += step * 1.4;
      p.x += Math.sin(p.phase) * p.sway * step;
      p.y += p.vy * boost * step;
      p.rot += p.vr * 0.2 * step;
      p.life -= step;
    }
    this.#ambient = this.#ambient.filter((p) => p.life > 0 && p.y > -30);
  }

  /**
   * @param {Particle[]} list
   * @param {number} step
   */
  #step(list, step) {
    for (const p of list) {
      p.vy += p.g * step;
      p.vx *= 1 - Math.min(1, 1.6 * step);
      if (p.g > 0) p.vy *= 1 - Math.min(1, 0.9 * step);
      p.phase += step * 2;
      p.x += (p.vx + Math.sin(p.phase) * p.sway) * step;
      p.y += p.vy * step;
      p.rot += p.vr * step;
      p.life -= step;
    }
  }

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {Particle[]} list
   * @param {boolean} ambient
   */
  #drawLayer(ctx, list, ambient) {
    ctx.clearRect(0, 0, this.#w, this.#h);
    for (const p of list) {
      const t = p.life / p.maxLife;
      const fade = ambient
        ? Math.min(1, (1 - t) * 8, p.y / (this.#h * 0.25))      // fade in at bottom, out near top
        : Math.min(1, t * 2.5);
      const alpha = Math.max(0, p.alpha * fade);
      if (alpha < 0.01) continue;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.kind === 'heart' ? Math.sin(p.rot) * 0.35 : p.rot);
      ctx.fillStyle = p.color;
      this.#shape(ctx, p.kind, p.size);
      ctx.restore();
    }
  }

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {ParticleKind} kind
   * @param {number} s
   */
  #shape(ctx, kind, s) {
    ctx.beginPath();
    switch (kind) {
      case 'heart': {
        const h = s;
        ctx.moveTo(0, h * 0.35);
        ctx.bezierCurveTo(-h * 0.1, h * 0.05, -h * 0.6, h * 0.0, -h * 0.55, -h * 0.35);
        ctx.bezierCurveTo(-h * 0.5, -h * 0.7, -h * 0.05, -h * 0.65, 0, -h * 0.3);
        ctx.bezierCurveTo(h * 0.05, -h * 0.65, h * 0.5, -h * 0.7, h * 0.55, -h * 0.35);
        ctx.bezierCurveTo(h * 0.6, h * 0.0, h * 0.1, h * 0.05, 0, h * 0.35);
        break;
      }
      case 'sparkle': {
        const r = s * 0.6;
        const k = r * 0.22;
        ctx.moveTo(0, -r);
        ctx.quadraticCurveTo(k, -k, r, 0);
        ctx.quadraticCurveTo(k, k, 0, r);
        ctx.quadraticCurveTo(-k, k, -r, 0);
        ctx.quadraticCurveTo(-k, -k, 0, -r);
        break;
      }
      case 'petal':
        ctx.ellipse(0, 0, s * 0.55, s * 0.28, 0, 0, Math.PI * 2);
        break;
      case 'confetti':
        ctx.rect(-s * 0.35, -s * 0.15, s * 0.7, s * 0.3);
        break;
      default:
        break;
    }
    ctx.fill();
  }
}
