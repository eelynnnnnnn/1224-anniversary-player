// @ts-check
import { EventEmitter } from '../core/event-emitter.js';

/** @typedef {import('../config.js').TrackConfig} TrackConfig */

/**
 * @typedef {Object} Track
 * @property {number} index      0-based position.
 * @property {string} number     Display number, e.g. "01".
 * @property {string} title
 * @property {string} artist
 * @property {string} src
 * @property {string} cover      '' when none.
 * @property {string} note       '' when none.
 * @property {'blue'|'yellow'} label
 */

/**
 * PlaylistModel — owns the ordered track list, the cursor, known durations
 * and which tracks failed to load. Knows nothing about audio or DOM.
 *
 * Events: 'duration' {index, seconds}
 */
export class PlaylistModel extends EventEmitter {
  /** @type {ReadonlyArray<Track>} */ #tracks;
  /** @type {number} */ #index = 0;
  /** @type {boolean} */ #loop;
  /** @type {Map<number, number>} */ #durations = new Map();
  /** @type {Set<number>} */ #failed = new Set();

  /**
   * @param {ReadonlyArray<TrackConfig>} rawTracks
   * @param {{ loop: boolean }} options
   * @throws {Error} when the config is invalid.
   */
  constructor(rawTracks, { loop }) {
    super();
    PlaylistModel.validate(rawTracks);
    this.#loop = Boolean(loop);
    this.#tracks = Object.freeze(rawTracks.map((t, i) => Object.freeze(PlaylistModel.#normalize(t, i))));
  }

  /**
   * Validate raw config. Throws a human-readable error describing the first problem.
   * @param {unknown} rawTracks
   */
  static validate(rawTracks) {
    if (!Array.isArray(rawTracks) || rawTracks.length === 0) {
      throw new Error('No songs configured. Add at least one track in js/config.js.');
    }
    rawTracks.forEach((t, i) => {
      const where = `Track #${i + 1}`;
      if (!t || typeof t !== 'object') throw new Error(`${where} is not an object.`);
      if (typeof t.src !== 'string' || !t.src.trim()) throw new Error(`${where} is missing "src".`);
      if (!/\.(mp3|m4a|aac|ogg|wav)(\?.*)?$/i.test(t.src.trim())) {
        throw new Error(`${where}: "${t.src}" doesn't look like an audio file.`);
      }
      if (typeof t.title !== 'string' || !t.title.trim()) throw new Error(`${where} is missing "title".`);
    });
  }

  /**
   * @param {TrackConfig} t
   * @param {number} i
   * @returns {Track}
   */
  static #normalize(t, i) {
    const label = t.label === 'blue' || t.label === 'yellow' ? t.label : (i % 2 === 0 ? 'blue' : 'yellow');
    return {
      index: i,
      number: String(i + 1).padStart(2, '0'),
      title: t.title.trim(),
      artist: (t.artist ?? '').trim(),
      src: t.src.trim(),
      cover: (t.cover ?? '').trim(),
      note: (t.note ?? '').trim(),
      label,
    };
  }

  /** @returns {ReadonlyArray<Track>} */ get tracks() { return this.#tracks; }
  /** @returns {Track} */ get current() { return this.#tracks[this.#index]; }
  /** @returns {number} */ get index() { return this.#index; }
  /** @returns {number} */ get size() { return this.#tracks.length; }
  /** @returns {boolean} */ get loops() { return this.#loop; }
  /** @returns {boolean} */ get allFailed() { return this.#failed.size >= this.#tracks.length; }

  /**
   * Index of the next playable track in a direction, or -1 if none.
   * Skips failed tracks. O(n) worst case.
   * @param {1 | -1} direction
   * @returns {number}
   */
  peek(direction) {
    const n = this.#tracks.length;
    for (let step = 1; step <= n; step++) {
      let candidate = this.#index + direction * step;
      if (candidate >= n || candidate < 0) {
        if (!this.#loop && direction === 1) return -1;
        candidate = ((candidate % n) + n) % n;
      }
      if (!this.#failed.has(candidate)) return candidate;
    }
    return -1;
  }

  /**
   * True when moving forward from the current track wraps back to the start.
   * @returns {boolean}
   */
  willWrap() {
    const next = this.peek(1);
    return next !== -1 && next <= this.#index;
  }

  /**
   * Move cursor to a specific index.
   * @param {number} index
   * @returns {Track}
   * @throws {RangeError}
   */
  goTo(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.#tracks.length) {
      throw new RangeError(`Track index ${index} is out of range.`);
    }
    this.#index = index;
    return this.current;
  }

  /**
   * @param {number} index
   * @param {number} seconds
   */
  setDuration(index, seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    if (this.#durations.get(index) === seconds) return;
    this.#durations.set(index, seconds);
    this.emit('duration', { index, seconds });
  }

  /** @param {number} index @returns {number | null} */
  getDuration(index) { return this.#durations.get(index) ?? null; }

  /** @param {number} index */
  markFailed(index) { this.#failed.add(index); }

  /** @param {number} index */
  isFailed(index) { return this.#failed.has(index); }
}
