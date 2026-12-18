// @ts-check

/**
 * WakeLockService — keeps the phone screen on while the vinyl is spinning.
 * Silently no-ops on browsers without the Screen Wake Lock API.
 */
export class WakeLockService {
  /** @type {any} */ #sentinel = null;
  /** @type {boolean} */ #wanted = false;

  constructor() {
    // The lock is dropped whenever the tab is hidden; re-acquire on return.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.#wanted) void this.request();
    });
  }

  async request() {
    this.#wanted = true;
    const wl = /** @type {any} */ (navigator).wakeLock;
    if (!wl || this.#sentinel) return;
    try {
      this.#sentinel = await wl.request('screen');
      this.#sentinel.addEventListener?.('release', () => { this.#sentinel = null; });
    } catch (err) {
      console.info('[WakeLock] not granted', err);
    }
  }

  async release() {
    this.#wanted = false;
    try { await this.#sentinel?.release(); } catch { /* ignore */ }
    this.#sentinel = null;
  }
}

/**
 * @typedef {Object} MediaSessionHandlers
 * @property {() => void} play
 * @property {() => void} pause
 * @property {() => void} next
 * @property {() => void} previous
 */

/**
 * MediaSessionService — lock-screen / notification metadata and buttons.
 */
export class MediaSessionService {
  get #ms() { return 'mediaSession' in navigator ? navigator.mediaSession : null; }

  /** @param {MediaSessionHandlers} handlers */
  bind(handlers) {
    const ms = this.#ms;
    if (!ms) return;
    /** @type {Array<[MediaSessionAction, () => void]>} */
    const map = [['play', handlers.play], ['pause', handlers.pause], ['nexttrack', handlers.next], ['previoustrack', handlers.previous]];
    for (const [action, fn] of map) {
      try { ms.setActionHandler(action, fn); } catch { /* unsupported action */ }
    }
  }

  /**
   * @param {{ title: string, artist: string, cover: string }} track
   * @param {string} album
   */
  setTrack(track, album) {
    const ms = this.#ms;
    if (!ms || typeof MediaMetadata === 'undefined') return;
    try {
      ms.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album,
        artwork: track.cover ? [{ src: new URL(track.cover, document.baseURI).href, sizes: '512x512' }] : [],
      });
    } catch (err) {
      console.info('[MediaSession] metadata failed', err);
    }
  }

  /** @param {boolean} playing */
  setPlaying(playing) {
    const ms = this.#ms;
    if (ms) ms.playbackState = playing ? 'playing' : 'paused';
  }
}
