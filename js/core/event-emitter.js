// @ts-check

/**
 * Minimal, typed-by-convention pub/sub used by Models and Services so they
 * can announce changes without knowing who (Controller) is listening.
 */
export class EventEmitter {
  /** @type {Map<string, Set<(payload: any) => void>>} */
  #listeners = new Map();

  /**
   * Subscribe to an event.
   * @param {string} event
   * @param {(payload: any) => void} handler
   * @returns {() => void} Unsubscribe function.
   */
  on(event, handler) {
    if (typeof handler !== 'function') throw new TypeError(`Handler for "${event}" must be a function`);
    if (!this.#listeners.has(event)) this.#listeners.set(event, new Set());
    /** @type {Set<(payload: any) => void>} */ (this.#listeners.get(event)).add(handler);
    return () => this.#listeners.get(event)?.delete(handler);
  }

  /**
   * Emit an event. A throwing listener never breaks the others.
   * @param {string} event
   * @param {any} [payload]
   */
  emit(event, payload) {
    const handlers = this.#listeners.get(event);
    if (!handlers) return;
    for (const handler of handlers) {
      try {
        handler(payload);
      } catch (err) {
        console.error(`[EventEmitter] listener for "${event}" failed`, err);
      }
    }
  }
}
