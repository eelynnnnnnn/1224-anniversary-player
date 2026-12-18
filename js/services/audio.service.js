// @ts-check
import { EventEmitter } from '../core/event-emitter.js';
import { bandEnergy, BeatDetector } from '../core/audio-analysis.js';

/**
 * @typedef {Object} AudioSample
 * @property {Uint8Array} freq   Frequency magnitudes (0–255).
 * @property {number} level      Overall loudness 0..1.
 * @property {number} bass       Low-end energy 0..1.
 * @property {boolean} beat      True on a detected beat.
 * @property {boolean} live      False when no analyser is available (visuals fall back to idle).
 */

const LOAD_TIMEOUT_MS = 20_000;
const FFT_SIZE = 512;

/**
 * AudioService — wraps a single HTMLAudioElement routed through Web Audio
 * (GainNode for smooth fades, AnalyserNode for visuals).
 *
 * A single element is used on purpose: once it has been "unlocked" by a user
 * gesture, mobile browsers (incl. iOS Safari) let it play later tracks
 * automatically without further taps.
 *
 * Events: 'ended', 'error' (MediaError | null)
 */
export class AudioService extends EventEmitter {
  /** @type {HTMLAudioElement} */ #el;
  /** @type {AudioContext | null} */ #ctx = null;
  /** @type {GainNode | null} */ #gain = null;
  /** @type {AnalyserNode | null} */ #analyser = null;
  /** @type {Uint8Array} */ #freq = new Uint8Array(FFT_SIZE / 2);
  /** @type {BeatDetector} */ #beat = new BeatDetector();
  /** @type {number} */ #lastSampleAt = 0;

  constructor() {
    super();
    this.#el = new Audio();
    this.#el.preload = 'auto';
    this.#el.setAttribute('playsinline', '');
    this.#el.addEventListener('ended', () => this.emit('ended'));
    this.#el.addEventListener('error', () => {
      // Ignore errors raised while no source is set (e.g. after removeAttribute('src')).
      if (this.#el.currentSrc) this.emit('error', this.#el.error);
    });
  }

  /**
   * Start buffering a track before the user has tapped (e.g. while the intro is showing),
   * so the first song is ready by the time the record lands.
   * @param {string} src
   */
  prepare(src) {
    if (this.#el.getAttribute('src') === src) return;
    this.#el.src = src;
    this.#el.load();
  }

  /**
   * MUST be called synchronously inside a user gesture (tap/click).
   * Builds the audio graph and "unlocks" the element so later play() calls are
   * allowed without another tap. Fully synchronous: it never waits for the
   * network, so the opening animation is never held up by a slow download.
   */
  unlock() {
    try {
      this.#buildGraph();
      this.#setGain(0, 0);
      void this.#ctx?.resume().catch(() => { /* resumed again on play() */ });
    } catch (err) {
      console.warn('[AudioService] Web Audio unavailable, continuing without visuals.', err);
    }
    // play() inside the gesture is what browsers record as "allowed"; pausing straight
    // away keeps that permission without waiting for any audio to buffer.
    const primed = this.#el.play();
    this.#el.pause();
    primed?.catch(() => { /* AbortError from the immediate pause is expected */ });
  }

  #buildGraph() {
    if (this.#ctx) return;
    const Ctx = window.AudioContext ?? /** @type {any} */ (window).webkitAudioContext;
    if (!Ctx) return;
    this.#ctx = new Ctx();
    const ctx = /** @type {AudioContext} */ (this.#ctx);
    const source = ctx.createMediaElementSource(this.#el);
    this.#gain = ctx.createGain();
    this.#analyser = ctx.createAnalyser();
    this.#analyser.fftSize = FFT_SIZE;
    this.#analyser.smoothingTimeConstant = 0.6;
    // Headroom: loud modern masters otherwise pin the low end at the top of the scale,
    // which hides the beats.
    this.#analyser.minDecibels = -85;
    this.#analyser.maxDecibels = -12;
    this.#freq = new Uint8Array(this.#analyser.frequencyBinCount);
    source.connect(this.#analyser);
    this.#analyser.connect(this.#gain);
    this.#gain.connect(ctx.destination);
  }

  /**
   * Load a source and resolve once it can play. Rejects on error / timeout.
   * @param {string} src
   * @returns {Promise<void>}
   */
  load(src) {
    return new Promise((resolve, reject) => {
      const el = this.#el;
      /** @type {ReturnType<typeof setTimeout>} */
      let timer;
      const cleanup = () => {
        clearTimeout(timer);
        el.removeEventListener('canplay', onReady);
        el.removeEventListener('error', onError);
      };
      const onReady = () => { cleanup(); resolve(); };
      const onError = () => { cleanup(); reject(new Error(`Could not load "${src}" (${el.error?.message || 'media error'})`)); };
      timer = setTimeout(() => { cleanup(); reject(new Error(`Timed out loading "${src}"`)); }, LOAD_TIMEOUT_MS);

      el.addEventListener('canplay', onReady);
      el.addEventListener('error', onError);

      const sameSrc = el.getAttribute('src') === src;
      if (sameSrc && el.error) { onError(); return; }     // already failed while preparing

      if (!sameSrc) {
        el.src = src;
        el.load();
      } else {
        try { el.currentTime = 0; } catch { /* ignore */ }
        if (el.readyState >= 3) onReady();
      }
    });
  }

  /**
   * @returns {Promise<void>} Rejects with NotAllowedError if autoplay is blocked.
   */
  async play() {
    if (this.#ctx?.state === 'suspended') {
      try { await this.#ctx.resume(); } catch { /* ignore */ }
    }
    await this.#el.play();
  }

  pause() { this.#el.pause(); }

  /** @param {number} ms */
  fadeIn(ms) { this.#setGain(1, ms); }

  /**
   * Fade out and resolve when silent.
   * @param {number} ms
   * @returns {Promise<void>}
   */
  fadeOut(ms) {
    this.#setGain(0, ms);
    return new Promise((r) => setTimeout(r, ms));
  }

  /**
   * @param {number} value 0..1
   * @param {number} ms
   */
  #setGain(value, ms) {
    if (this.#gain && this.#ctx) {
      const now = this.#ctx.currentTime;
      const param = this.#gain.gain;
      param.cancelScheduledValues(now);
      param.setValueAtTime(param.value, now);
      param.linearRampToValueAtTime(value, now + Math.max(0.01, ms / 1000));
    } else {
      // Fallback (no Web Audio). Note: iOS ignores element volume.
      this.#el.volume = value;
    }
  }

  /** @param {number} fraction 0..1 */
  seek(fraction) {
    const d = this.#el.duration;
    if (!Number.isFinite(d) || d <= 0) return;
    this.#el.currentTime = Math.min(d - 0.05, Math.max(0, fraction * d));
  }

  /** @returns {number} */ get currentTime() { return this.#el.currentTime || 0; }
  /** @returns {number} */ get duration() { return this.#el.duration; }
  /** @returns {boolean} */ get paused() { return this.#el.paused; }

  /**
   * Read the analyser. Cheap enough to call every animation frame.
   * @returns {AudioSample}
   */
  sample() {
    const now = performance.now();
    const dt = this.#lastSampleAt ? now - this.#lastSampleAt : 16;
    this.#lastSampleAt = now;

    if (!this.#analyser || this.#el.paused) {
      this.#freq.fill(0);
      return { freq: this.#freq, level: 0, bass: 0, beat: false, live: Boolean(this.#analyser) };
    }
    this.#analyser.getByteFrequencyData(this.#freq);
    const bins = this.#freq.length;
    // ~80–430 Hz (kick drum and bass) at 44.1 kHz with a 512-point FFT.
    const bass = bandEnergy(this.#freq, 1, Math.max(3, Math.round(bins * 0.02)));
    const level = bandEnergy(this.#freq, 0, Math.floor(bins * 0.7));
    return { freq: this.#freq, level, bass, beat: this.#beat.update(bass, dt), live: true };
  }
}
