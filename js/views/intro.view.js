// @ts-check
import { escapeHtml, prefersReducedMotion } from '../core/utils.js';

/**
 * IntroView — the "especially for you" tap-to-open screen.
 * Renders, reports the tap, plays its exit animation. Nothing else.
 */
export class IntroView {
  /** @type {HTMLElement} */ #root;

  /**
   * @param {HTMLElement} root
   * @param {{ introLine: string, to: string }} content
   */
  constructor(root, { introLine, to }) {
    if (!root) throw new Error('IntroView: root element missing');
    this.#root = root;
    this.#render(introLine, to);
  }

  /**
   * @param {string} introLine
   * @param {string} to
   */
  #render(introLine, to) {
    const floaters = Array.from({ length: 16 }, (_, i) => {
      const glyph = i % 3 === 0 ? '✦' : '♡';
      const left = (i * 61) % 100;
      const delay = -((i * 1.7) % 12);
      const dur = 10 + ((i * 3) % 8);
      const size = 0.7 + ((i * 7) % 10) / 10;
      const tone = i % 2 ? 'var(--yellow-deep)' : 'var(--blue-deep)';
      return `<span class="floater" style="--x:${left}%;--d:${delay}s;--t:${dur}s;--s:${size};--c:${tone}">${glyph}</span>`;
    }).join('');

    this.#root.innerHTML = `
      <div class="intro__floaters" aria-hidden="true">${floaters}</div>
      <div class="intro__center">
        <div class="intro__sleeve-wrap" aria-hidden="true">
          <div class="intro__record"><div class="intro__record-label"></div></div>
          <div class="intro__sleeve">
            <span class="intro__sleeve-side">side A · vol. 1</span>
            <span class="intro__sleeve-for">for ${escapeHtml(to)}</span>
            <span class="intro__sleeve-heart">♡</span>
          </div>
        </div>
        <h1 class="intro__line">${escapeHtml(introLine)}</h1>
        <p class="intro__hint"><span class="intro__hint-dot"></span>tap anywhere to open</p>
      </div>`;
    this.#root.setAttribute('role', 'button');
    this.#root.setAttribute('tabindex', '0');
    this.#root.setAttribute('aria-label', `${introLine} — tap to open`);
    requestAnimationFrame(() => this.#root.focus({ preventScroll: true }));
  }

  /**
   * Fires once, inside the user gesture, with the record's screen position.
   * @param {(origin: { x: number, y: number }) => void} handler
   */
  bindOpen(handler) {
    let fired = false;
    const fire = (/** @type {Event} */ e) => {
      if (fired) return;
      if (e instanceof KeyboardEvent && !['Enter', ' '].includes(e.key)) return;
      fired = true;
      e.preventDefault();
      const rect = /** @type {HTMLElement} */ (this.#root.querySelector('.intro__sleeve-wrap')).getBoundingClientRect();
      handler({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
    };
    this.#root.addEventListener('click', fire);
    this.#root.addEventListener('keydown', fire);
  }

  /**
   * Record slides out of the sleeve and spins, text floats away.
   * @returns {Promise<void>}
   */
  async playOpenAnimation() {
    this.#root.classList.add('is-opening');
    this.#root.removeAttribute('role');
    this.#root.setAttribute('aria-hidden', 'true');
    await new Promise((r) => setTimeout(r, prefersReducedMotion() ? 150 : 1300));
  }

  /** Remove from the page once the player has been revealed. */
  destroy() {
    this.#root.remove();
  }
}
