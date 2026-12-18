// @ts-check
/**
 * Pure signal-analysis helpers. No DOM, no Web Audio — just numbers in, numbers out,
 * so they are trivially unit-testable.
 */

/**
 * Average of a byte-array slice, normalised to 0..1. O(n) over the slice.
 * @param {Uint8Array} data
 * @param {number} from inclusive
 * @param {number} to exclusive
 */
export function bandEnergy(data, from, to) {
  const start = Math.max(0, from);
  const end = Math.min(data.length, to);
  if (end <= start) return 0;
  let sum = 0;
  for (let i = start; i < end; i++) sum += data[i];
  return sum / ((end - start) * 255);
}

/**
 * Adaptive onset beat detector.
 * A beat = bass that is clearly above its recent average (measured in standard
 * deviations, so it adapts to quiet and loud songs alike) AND rising quickly.
 * Time-based (ms), so it behaves the same at 60 Hz and 120 Hz.
 * Tuned on the real playlist: ~1.2–1.7 beats per second per song.
 */
export class BeatDetector {
  #avg = -1;
  #variance = 0;
  #cooldown = 0;
  /** @type {Array<[number, number]>} */ #recent = [];   // [ms, bass] over the last ~60 ms
  #clock = 0;

  /**
   * @param {{ sigma?: number, averageMs?: number, riseWindowMs?: number, minRise?: number, cooldownMs?: number }} [opts]
   */
  constructor({ sigma = 1.0, averageMs = 200, riseWindowMs = 50, minRise = 0.02, cooldownMs = 450 } = {}) {
    this.sigma = sigma;
    this.averageMs = averageMs;
    this.riseWindowMs = riseWindowMs;
    this.minRise = minRise;
    this.cooldownMs = cooldownMs;
  }

  /**
   * @param {number} bass  0..1
   * @param {number} dtMs  ms since last call
   * @returns {boolean}
   */
  update(bass, dtMs) {
    const dt = Math.max(1, Math.min(100, dtMs));
    this.#clock += dt;
    if (this.#avg < 0) this.#avg = bass;

    // How fast is the bass rising? Compare with the value ~riseWindowMs ago.
    this.#recent.push([this.#clock, bass]);
    while (this.#recent.length > 1 && this.#clock - this.#recent[1][0] >= this.riseWindowMs) this.#recent.shift();
    const rise = bass - this.#recent[0][1];

    const deviation = bass - this.#avg;
    const sd = Math.sqrt(this.#variance) || 0.02;
    this.#cooldown = Math.max(0, this.#cooldown - dt);
    const isBeat = this.#cooldown === 0 && bass > 0.1 && deviation > this.sigma * sd && rise > this.minRise;
    if (isBeat) this.#cooldown = this.cooldownMs;

    // Update the running average and variance AFTER testing.
    const alpha = 1 - Math.exp(-dt / this.averageMs);
    this.#avg += alpha * deviation;
    this.#variance += alpha * (deviation * deviation - this.#variance);
    return isBeat;
  }

  reset() {
    this.#avg = -1;
    this.#variance = 0;
    this.#cooldown = 0;
    this.#recent = [];
    this.#clock = 0;
  }
}
