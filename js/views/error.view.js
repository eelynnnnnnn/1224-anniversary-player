// @ts-check
import { escapeHtml } from '../core/utils.js';

/**
 * Render a friendly full-screen error (e.g. bad config) instead of a blank page.
 * @param {string} message
 */
export function renderFatalError(message) {
  document.body.innerHTML = `
    <div class="fatal">
      <p class="fatal__script">oops</p>
      <p class="fatal__msg">${escapeHtml(message)}</p>
      <p class="fatal__hint">Check <code>js/config.js</code> and the files in <code>/songs</code>.</p>
    </div>`;
}
