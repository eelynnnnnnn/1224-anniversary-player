// @ts-check

/**
 * @typedef {Object} Heart
 * @property {number} angle
 * @property {number} dist
 * @property {number} life   1 → 0
 * @property {number} size
 * @property {string} color
 */

const BAR_COUNT = 72;
const COLORS = Object.freeze({ blue: '#8fb8e6', yellow: '#f2d27a', blueDeep: '#5f8fc9', yellowDeep: '#e2b54a' });

/**
 * VisualizerView — radial frequency bars + beat hearts around the vinyl,
 * drawn on a canvas. Receives numbers, draws pixels. No audio access.
 */
export class VisualizerView {
  /** @type {HTMLCanvasElement} */ #canvas;
  /** @type {CanvasRenderingContext2D} */ #ctx;
  /** @type {Float32Array} */ #bars = new Float32Array(BAR_COUNT);
  /** @type {Heart[]} */ #hearts = [];
  /** @type {number} */ #w = 0;
  /** @type {number} */ #h = 0;
  /** @type {number} */ #t = 0;
  /** @type {'blue'|'yellow'} */ #tone = 'blue';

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
   * @param {Uint8Array} freq
   * @param {{ level: number, beat: boolean, live: boolean, active: boolean, dt: number }} s
   */
  draw(freq, { level, beat, live, active, dt }) {
    const ctx = this.#ctx;
    const w = this.#w;
    const h = this.#h;
    if (!w || !h) return;
    this.#t += dt;
    ctx.clearRect(0, 0, w, h);

    const cx = w / 2;
    const cy = h / 2;
    // Canvas is 1.3x the stage; the ring sits at ~0.485 of the stage.
    const stage = Math.min(w, h) / 1.3;
    const r0 = stage * 0.505;
    const maxLen = stage * 0.11;

    this.#updateBars(freq, live, active);

    // Soft glow that breathes with loudness.
    const glow = ctx.createRadialGradient(cx, cy, r0 * 0.9, cx, cy, r0 + maxLen * 1.6);
    const glowColor = this.#tone === 'blue' ? '143,184,230' : '242,210,122';
    glow.addColorStop(0, `rgba(${glowColor},${0.08 + level * 0.45})`);
    glow.addColorStop(1, `rgba(${glowColor},0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, r0 + maxLen * 1.6, 0, Math.PI * 2);
    ctx.fill();

    // Radial bars.
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(2, stage * 0.009);
    for (let i = 0; i < BAR_COUNT; i++) {
      const a = (i / BAR_COUNT) * Math.PI * 2 - Math.PI / 2;
      const len = 3 + this.#bars[i] * maxLen;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      ctx.strokeStyle = i % 2 === 0 ? COLORS.blue : COLORS.yellow;
      ctx.globalAlpha = 0.55 + this.#bars[i] * 0.45;
      ctx.beginPath();
      ctx.moveTo(cx + cos * r0, cy + sin * r0);
      ctx.lineTo(cx + cos * (r0 + len), cy + sin * (r0 + len));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    this.#updateHearts(beat && active, r0, dt);
    for (const heart of this.#hearts) {
      const x = cx + Math.cos(heart.angle) * heart.dist;
      const y = cy + Math.sin(heart.angle) * heart.dist;
      this.#drawHeart(x, y, heart.size * (0.6 + heart.life * 0.4), heart.color, Math.min(1, heart.life * 1.6));
    }
  }

  /**
   * Map FFT bins to mirrored bars with attack/decay smoothing.
   * @param {Uint8Array} freq
   * @param {boolean} live
   * @param {boolean} active
   */
  #updateBars(freq, live, active) {
    const half = BAR_COUNT / 2;
    const usable = Math.floor(freq.length * 0.62);
    for (let i = 0; i < half; i++) {
      let target;
      if (live && active) {
        // Log-ish mapping so bass doesn't hog every bar.
        const start = Math.floor(Math.pow(i / half, 1.6) * usable);
        const end = Math.max(start + 1, Math.floor(Math.pow((i + 1) / half, 1.6) * usable));
        let sum = 0;
        for (let b = start; b < end; b++) sum += freq[b];
        target = Math.pow(sum / ((end - start) * 255), 1.25);
      } else if (active) {
        // No analyser (e.g. opened from file://): gentle fake motion.
        target = 0.18 + 0.14 * Math.sin(this.#t * 0.004 + i * 0.5) * Math.sin(this.#t * 0.0017 + i);
      } else {
        target = 0.05 + 0.03 * Math.sin(this.#t * 0.002 + i * 0.4);
      }
      const prev = this.#bars[i];
      const next = target > prev ? prev + (target - prev) * 0.55 : prev + (target - prev) * 0.12;
      this.#bars[i] = next;
      this.#bars[BAR_COUNT - 1 - i] = next;
    }
  }

  /**
   * @param {boolean} spawn
   * @param {number} r0
   * @param {number} dt
   */
  #updateHearts(spawn, r0, dt) {
    if (spawn && this.#hearts.length < 14) {
      const count = 1 + (Math.random() < 0.35 ? 1 : 0);
      for (let i = 0; i < count; i++) {
        this.#hearts.push({
          angle: Math.random() * Math.PI * 2,
          dist: r0 * 1.04,
          life: 1,
          size: r0 * (0.05 + Math.random() * 0.04),
          color: Math.random() < 0.5 ? COLORS.blueDeep : COLORS.yellowDeep,
        });
      }
    }
    const step = dt / 1000;
    for (const heart of this.#hearts) {
      heart.dist += r0 * 0.22 * step;
      heart.life -= step * 0.85;
    }
    this.#hearts = this.#hearts.filter((h) => h.life > 0);
  }

  /**
   * @param {number} x
   * @param {number} y
   * @param {number} s
   * @param {string} color
   * @param {number} alpha
   */
  #drawHeart(x, y, s, color, alpha) {
    const ctx = this.#ctx;
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.fillStyle = color;
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.moveTo(0, s * 0.3);
    ctx.bezierCurveTo(0, 0, -s * 0.5, 0, -s * 0.5, s * 0.3);
    ctx.bezierCurveTo(-s * 0.5, s * 0.6, 0, s * 0.8, 0, s);
    ctx.bezierCurveTo(0, s * 0.8, s * 0.5, s * 0.6, s * 0.5, s * 0.3);
    ctx.bezierCurveTo(s * 0.5, 0, 0, 0, 0, s * 0.3);
    ctx.fill();
    ctx.restore();
  }
}
