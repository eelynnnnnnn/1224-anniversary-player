// @ts-check

/**
 * @typedef {Object} Heart
 * @property {number} angle
 * @property {number} dist
 * @property {number} life   1 → 0
 * @property {number} size
 * @property {string} color
 */

const BAR_COUNT = 72;          // frequency bands (mirrored so the loop joins seamlessly)
const WAVE_POINTS = 180;       // resolution of each wave line
const COLORS = Object.freeze({ blue: '#8fb8e6', yellow: '#f2d27a', blueDeep: '#5f8fc9', yellowDeep: '#e2b54a' });

/**
 * @typedef {Object} WaveLine
 * @property {string} color
 * @property {number} width      line width as a fraction of the stage
 * @property {number} alpha
 * @property {number} gain       how far the music pushes this line out (fraction of amp; negative = inward)
 * @property {number} offset     radial offset from the base radius (fraction of stage)
 * @property {number} ripples    number of gentle ripples around the circle
 * @property {number} speed      ripple travel speed (rad/s)
 * @property {number} spin       slow rotation of the whole line (rad/s)
 * @property {number} shift      phase shift when sampling the bands (keeps lines from overlapping)
 */

/** @type {ReadonlyArray<WaveLine>} */
const WAVE_LINES = Object.freeze([
  { color: COLORS.blueDeep,   width: 0.0042, alpha: 0.9,  gain: 1.0,  offset: 0.0,    ripples: 5, speed: 0.9,  spin: 0.05,  shift: 0 },
  { color: COLORS.yellowDeep, width: 0.0036, alpha: 0.85, gain: 0.8,  offset: 0.008,  ripples: 7, speed: -1.2, spin: -0.04, shift: 0.45 },
  { color: COLORS.blue,       width: 0.0026, alpha: 0.6,  gain: 0.55, offset: 0.018,  ripples: 9, speed: 1.6,  spin: 0.03,  shift: 0.9 },
]);

/**
 * VisualizerView — fine, flowing wave lines around the vinyl that ripple with
 * the music, plus beat hearts. Receives numbers, draws pixels. No audio access.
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
    // Canvas is 1.3x the stage; the vinyl edge sits at ~0.445 of the stage.
    const stage = Math.min(w, h) / 1.3;
    const r0 = stage * 0.478;
    const amp = stage * 0.06;

    this.#updateBars(freq, live, active);

    // Soft glow that breathes with loudness.
    const glow = ctx.createRadialGradient(cx, cy, r0 * 0.9, cx, cy, r0 + amp * 2.2);
    const glowColor = this.#tone === 'blue' ? '143,184,230' : '242,210,122';
    glow.addColorStop(0, `rgba(${glowColor},${0.08 + level * 0.45})`);
    glow.addColorStop(1, `rgba(${glowColor},0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, r0 + amp * 2.2, 0, Math.PI * 2);
    ctx.fill();

    // Fine wave lines.
    const seconds = this.#t / 1000;
    const rippleAmp = active ? 0.07 + level * 0.12 : 0.05;
    ctx.lineJoin = 'round';
    for (const line of WAVE_LINES) {
      this.#traceWave(cx, cy, r0 + line.offset * stage, amp, line, seconds, rippleAmp);
      ctx.strokeStyle = line.color;
      ctx.globalAlpha = line.alpha;
      ctx.lineWidth = Math.max(1, stage * line.width);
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
   * Build one smooth closed wave path (stroked by the caller).
   * Radius = base + music (interpolated bands) + a gentle travelling ripple. O(WAVE_POINTS).
   * @param {number} cx
   * @param {number} cy
   * @param {number} base
   * @param {number} amp
   * @param {WaveLine} line
   * @param {number} seconds
   * @param {number} rippleAmp
   */
  #traceWave(cx, cy, base, amp, line, seconds, rippleAmp) {
    const ctx = this.#ctx;
    const rotation = seconds * line.spin - Math.PI / 2;
    /** @type {Array<[number, number]>} */
    const pts = [];
    for (let i = 0; i < WAVE_POINTS; i++) {
      const u = i / WAVE_POINTS;                       // 0..1 around the circle
      const theta = u * Math.PI * 2;
      const music = this.#sampleBars(u + line.shift / (Math.PI * 2));
      const ripple = Math.sin(theta * line.ripples + seconds * line.speed) * rippleAmp;
      const r = base + (music * line.gain + ripple) * amp;
      const a = theta + rotation;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    // Quadratic curves through midpoints → a silky, continuous line.
    ctx.beginPath();
    const last = pts[pts.length - 1];
    ctx.moveTo((last[0] + pts[0][0]) / 2, (last[1] + pts[0][1]) / 2);
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const n = pts[(i + 1) % pts.length];
      ctx.quadraticCurveTo(p[0], p[1], (p[0] + n[0]) / 2, (p[1] + n[1]) / 2);
    }
    ctx.closePath();
  }

  /**
   * Smoothly interpolated band value at a position 0..1 around the circle (wraps).
   * @param {number} u
   * @returns {number}
   */
  #sampleBars(u) {
    const pos = (((u % 1) + 1) % 1) * BAR_COUNT;
    const i0 = Math.floor(pos) % BAR_COUNT;
    const i1 = (i0 + 1) % BAR_COUNT;
    const f = pos - Math.floor(pos);
    const t = (1 - Math.cos(f * Math.PI)) / 2;        // cosine easing between bands
    return this.#bars[i0] * (1 - t) + this.#bars[i1] * t;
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
