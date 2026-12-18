// @ts-check
import { EventEmitter } from '../core/event-emitter.js';

/** @enum {string} */
export const PlayerStatus = Object.freeze({
  INTRO: 'intro',
  TRANSITIONING: 'transitioning',
  LOADING: 'loading',
  PLAYING: 'playing',
  PAUSED: 'paused',
  FINISHED: 'finished',
  ERROR: 'error',
});

/**
 * Allowed state transitions. Anything not listed is rejected, which makes
 * illegal UI races (e.g. double-tapping "next" mid-swap) impossible by design.
 * @type {Readonly<Record<string, ReadonlyArray<string>>>}
 */
const TRANSITIONS = Object.freeze({
  [PlayerStatus.INTRO]:         [PlayerStatus.TRANSITIONING, PlayerStatus.ERROR],
  [PlayerStatus.TRANSITIONING]: [PlayerStatus.LOADING, PlayerStatus.FINISHED, PlayerStatus.ERROR, PlayerStatus.PAUSED],
  [PlayerStatus.LOADING]:       [PlayerStatus.PLAYING, PlayerStatus.PAUSED, PlayerStatus.TRANSITIONING, PlayerStatus.ERROR],
  [PlayerStatus.PLAYING]:       [PlayerStatus.PAUSED, PlayerStatus.TRANSITIONING, PlayerStatus.ERROR],
  [PlayerStatus.PAUSED]:        [PlayerStatus.LOADING, PlayerStatus.PLAYING, PlayerStatus.TRANSITIONING, PlayerStatus.ERROR],
  [PlayerStatus.FINISHED]:      [PlayerStatus.TRANSITIONING],
  [PlayerStatus.ERROR]:         [PlayerStatus.TRANSITIONING],
});

/**
 * PlayerStateModel — a tiny finite-state machine for playback.
 * Events: 'change' { from, to }
 */
export class PlayerStateModel extends EventEmitter {
  /** @type {string} */ #status = PlayerStatus.INTRO;

  /** @returns {string} */
  get status() { return this.#status; }

  /**
   * @param {...string} statuses
   * @returns {boolean}
   */
  is(...statuses) { return statuses.includes(this.#status); }

  /**
   * @param {string} to
   * @returns {boolean}
   */
  canTransition(to) {
    return to === this.#status || (TRANSITIONS[this.#status]?.includes(to) ?? false);
  }

  /**
   * Attempt a transition. Returns false (and changes nothing) if illegal.
   * @param {string} to
   * @returns {boolean}
   */
  transition(to) {
    if (to === this.#status) return true;
    if (!this.canTransition(to)) {
      console.warn(`[PlayerState] blocked ${this.#status} → ${to}`);
      return false;
    }
    const from = this.#status;
    this.#status = to;
    this.emit('change', { from, to });
    return true;
  }
}
