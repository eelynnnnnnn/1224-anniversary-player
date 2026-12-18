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
 * Stateful beat detector: flags a beat when bass energy jumps above its
 * running average by a margin, with a cooldown to avoid double-triggers.
 */
export class BeatDetector {
  #avg = 0;
  #cooldown = 0;

  /**
   * @param {{ sensitivity?: number, cooldownMs?: number }} [opts]
   */
  constructor({ sensitivity = 1.32, cooldownMs = 280 } = {}) {
    this.sensitivity = sensitivity;
    this.cooldownMs = cooldownMs;
  }

  /**
   * @param {number} bass  0..1
   * @param {number} dtMs  ms since last call
   * @returns {boolean}
   */
  update(bass, dtMs) {
    this.#avg = this.#avg * 0.93 + bass * 0.07;
    this.#cooldown = Math.max(0, this.#cooldown - dtMs);
    const isBeat = this.#cooldown === 0 && bass > 0.18 && bass > this.#avg * this.sensitivity;
    if (isBeat) this.#cooldown = this.cooldownMs;
    return isBeat;
  }

  reset() {
    this.#avg = 0;
    this.#cooldown = 0;
  }
}
