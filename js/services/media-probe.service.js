// @ts-check

/**
 * Read an audio file's duration by loading only its metadata.
 * Never rejects: resolves null on failure so one bad file can't break the list.
 * @param {string} src
 * @param {number} [timeoutMs]
 * @returns {Promise<number | null>}
 */
export function probeDuration(src, timeoutMs = 15_000) {
  return new Promise((resolve) => {
    const audio = new Audio();
    /** @type {ReturnType<typeof setTimeout>} */
    let timer;
    const finish = (/** @type {number | null} */ value) => {
      clearTimeout(timer);
      audio.removeAttribute('src');
      try { audio.load(); } catch { /* ignore */ }
      resolve(value);
    };
    audio.preload = 'metadata';
    audio.addEventListener('loadedmetadata', () => {
      finish(Number.isFinite(audio.duration) ? audio.duration : null);
    }, { once: true });
    audio.addEventListener('error', () => finish(null), { once: true });
    timer = setTimeout(() => finish(null), timeoutMs);
    audio.src = src;
  });
}
