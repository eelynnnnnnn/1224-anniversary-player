// @ts-check
import { escapeHtml, seededBars, prefersReducedMotion, clamp } from '../core/utils.js';

/** @typedef {import('../models/playlist.model.js').Track} Track */

const RPM_DEG_PER_SEC = 200;   // 33⅓ rpm
const SPIN_EASE = 2.6;         // higher = snappier spin-up / spin-down
const WAVE_BARS = 46;
const ARM_MS = 650;

/**
 * PlayerView — renders the turntable, now-playing card and tracklist.
 * It owns *presentation* state only (rotation angle, animation timing) and
 * exposes intent-free event hooks. It never touches audio or the playlist.
 */
export class PlayerView {
  /** @type {HTMLElement} */ #root;
  /** @type {Record<string, HTMLElement>} */ #el = {};
  /** @type {HTMLElement[]} */ #waveBars = [];
  /** @type {HTMLElement[]} */ #rows = [];
  /** @type {number} */ #angle = 0;
  /** @type {number} */ #speed = 0;
  /** @type {number} */ #targetSpeed = 0;
  /** @type {string} */ #lastCur = '';
  /** @type {number} */ #lastWaveFill = -1;
  /** @type {ReturnType<typeof setTimeout> | undefined} */ #toastTimer;
  /** @type {boolean} */ #reduced = prefersReducedMotion();
  /** @type {HTMLElement | null} */ #bg = document.querySelector('.bg');
  /** @type {Animation | null} */ #spinCardAnim = null;

  /** @param {HTMLElement} root */
  constructor(root) {
    if (!root) throw new Error('PlayerView: root element missing');
    this.#root = root;
    root.querySelectorAll('[data-ref]').forEach((node) => {
      this.#el[/** @type {HTMLElement} */ (node).dataset.ref ?? ''] = /** @type {HTMLElement} */ (node);
    });
    const required = ['canvas', 'record', 'disc', 'pulse', 'tonearm', 'tracks', 'wave', 'toggle', 'prev', 'next'];
    for (const key of required) {
      if (!this.#el[key]) throw new Error(`PlayerView: missing [data-ref="${key}"] in index.html`);
    }
  }

  /** @returns {HTMLCanvasElement} */
  get canvas() { return /** @type {HTMLCanvasElement} */ (this.#el.canvas); }

  // ───────────────────────── Rendering ─────────────────────────

  /**
   * @param {{ title: string, subtitle: string, daysText: string | null, finaleMessage: string, from: string }} meta
   */
  renderMeta({ title, subtitle, daysText, finaleMessage, from }) {
    this.#el.title.textContent = title;
    this.#el.subtitle.textContent = subtitle;
    this.#el.finaleTitle.textContent = title;
    this.#el.finaleMsg.textContent = finaleMessage;
    this.#el.finaleFrom.textContent = `— ${from}`;
    if (daysText) {
      this.#el.days.textContent = daysText;
      this.#el.days.hidden = false;
    }
  }

  /** @param {ReadonlyArray<Track>} tracks */
  renderTracklist(tracks) {
    this.#el.tracks.innerHTML = tracks.map((t) => `
      <li class="track" data-index="${t.index}" data-label="${t.label}" style="--i:${t.index}">
        <button class="track__btn" aria-label="Play ${escapeHtml(t.title)}">
          <span class="track__num">${t.number}</span>
          <span class="eq track__eq" aria-hidden="true"><i></i><i></i><i></i></span>
          <span class="track__cover">${t.cover
            ? `<img src="${escapeHtml(t.cover)}" alt="" loading="lazy" onerror="this.remove()" />`
            : ''}<span class="track__mini-disc"></span></span>
          <span class="track__text">
            <span class="track__title">${escapeHtml(t.title)}</span>
            <span class="track__artist">${escapeHtml(t.artist)}</span>
          </span>
          <span class="track__dur" data-dur>--:--</span>
        </button>
      </li>`).join('');
    this.#rows = Array.from(this.#el.tracks.querySelectorAll('.track'));
  }

  /**
   * @param {number} index
   * @param {string} text
   */
  setDuration(index, text) {
    const cell = this.#rows[index]?.querySelector('[data-dur]');
    if (cell) cell.textContent = text;
  }

  /** @param {number} index */
  markFailed(index) {
    this.#rows[index]?.classList.add('is-failed');
  }

  /**
   * Point the whole UI at a track (label, now-playing card, list highlight).
   * @param {Track} track
   * @param {number} total
   */
  setActiveTrack(track, total) {
    this.#el.record.dataset.label = track.label;
    document.documentElement.dataset.tone = track.label; // background + accents follow the label colour
    this.#el.discNum.textContent = `${track.number}.`;
    this.#el.discTitle.textContent = track.title;
    this.#el.position.textContent = `${track.number} / ${String(total).padStart(2, '0')}`;
    this.#swapText(this.#el.nowTitle, track.title);
    this.#swapText(this.#el.nowArtist, track.artist);
    this.#swapText(this.#el.nowNote, track.note);
    this.#el.nowNote.hidden = !track.note;
    this.#renderWave(track.title + track.src);
    this.#lastCur = '';
    this.#lastWaveFill = -1;
    this.setProgress(0, '0:00', '--:--');

    this.#rows.forEach((row, i) => {
      const active = i === track.index;
      row.classList.toggle('is-active', active);
      row.querySelector('button')?.setAttribute('aria-current', active ? 'true' : 'false');
    });
    this.#rows[track.index]?.scrollIntoView({ block: 'nearest', behavior: this.#reduced ? 'auto' : 'smooth' });
  }

  /**
   * @param {HTMLElement} node
   * @param {string} text
   */
  #swapText(node, text) {
    if (node.textContent === text) return;
    node.textContent = text;
    if (this.#reduced) return;
    node.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }],
      { duration: 450, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }

  /** @param {string} seed */
  #renderWave(seed) {
    const heights = seededBars(seed, WAVE_BARS);
    this.#el.wave.innerHTML = heights.map((h) => `<i style="--h:${h.toFixed(3)}"></i>`).join('');
    this.#waveBars = Array.from(this.#el.wave.children).map((n) => /** @type {HTMLElement} */ (n));
  }

  /**
   * @param {number} fraction 0..1
   * @param {string} curText
   * @param {string} durText
   */
  setProgress(fraction, curText, durText) {
    const f = clamp(Number.isFinite(fraction) ? fraction : 0, 0, 1);
    if (curText !== this.#lastCur) {
      this.#lastCur = curText;
      this.#el.timeCur.textContent = curText;
      this.#el.timeDur.textContent = durText;
      this.#el.wave.setAttribute('aria-valuenow', String(Math.round(f * 100)));
    }
    const fill = Math.round(f * this.#waveBars.length);
    if (fill !== this.#lastWaveFill) {
      this.#lastWaveFill = fill;
      this.#waveBars.forEach((bar, i) => bar.classList.toggle('is-on', i < fill));
    }
    this.#el.ringProgress.style.strokeDashoffset = String(100 - f * 100);
    this.#el.ringDot.style.transform = `rotate(${f * 360}deg)`;
  }

  /**
   * Visual play/pause state: tonearm, spin target, button icon.
   * @param {boolean} playing
   */
  setPlaying(playing) {
    this.#root.classList.toggle('is-playing', playing);
    this.#el.toggle.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    this.#el.tonearm.classList.toggle('is-down', playing);
    this.#targetSpeed = playing ? RPM_DEG_PER_SEC : 0;
  }

  /** @returns {Promise<void>} resolves once the needle has landed / lifted. */
  waitForArm() {
    return new Promise((r) => setTimeout(r, this.#reduced ? 50 : ARM_MS));
  }

  /**
   * Per-frame update driven by the controller's animation loop.
   * @param {number} dt ms
   * @param {{ level: number, bass: number }} sample
   */
  frame(dt, { bass }) {
    const k = 1 - Math.exp(-SPIN_EASE * (dt / 1000));
    this.#speed += (this.#targetSpeed - this.#speed) * k;
    if (Math.abs(this.#speed) < 0.5 && this.#targetSpeed === 0) this.#speed = 0;
    this.#angle = (this.#angle + this.#speed * (dt / 1000)) % 360;
    this.#el.disc.style.transform = `rotate(${this.#angle.toFixed(2)}deg)`;
    const pulse = this.#reduced ? 1 : 1 + bass * 0.035;
    this.#el.pulse.style.transform = `scale(${pulse.toFixed(4)})`;
    if (!this.#reduced) {
      // Needle rides the groove: tiny bob with the bass.
      if (this.#el.tonearmSvg) this.#el.tonearmSvg.style.transform = `rotate(${(bass * 1.6).toFixed(3)}deg)`;
      // Background glow breathes with the music.
      this.#bg?.style.setProperty('--pulse', bass.toFixed(3));
    }
  }

  /**
   * "Now spinning" title card that floats over the turntable.
   * @param {Track} track
   */
  announceTrack(track) {
    if (!this.#el.spinCard) return;
    this.#el.spinNum.textContent = `now spinning · ${track.number}`;
    this.#el.spinTitle.textContent = track.title;
    this.#spinCardAnim?.cancel();
    this.#spinCardAnim = this.#el.spinCard.animate([
      { opacity: 0, transform: 'translate(-50%, -30%) scale(.92)', filter: 'blur(6px)' },
      { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', filter: 'blur(0)', offset: 0.18 },
      { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', filter: 'blur(0)', offset: 0.78 },
      { opacity: 0, transform: 'translate(-50%, -70%) scale(1.04)', filter: 'blur(4px)' },
    ], { duration: this.#reduced ? 1200 : 2600, easing: 'ease-out', fill: 'forwards' });
  }

  // ───────────────────────── Animations ─────────────────────────

  /** Staggered reveal of the player after the intro. @returns {Promise<void>} */
  async playEntrance() {
    this.#root.classList.add('is-visible');
    this.#root.removeAttribute('aria-hidden');
    await new Promise((r) => setTimeout(r, this.#reduced ? 50 : 1000));
    this.#root.classList.add('is-revealed'); // drop the reveal clip-path so long pages scroll freely
  }

  /**
   * Record change: spin down → slide out → swap label → slide in.
   * Caller is responsible for lifting the arm first (setPlaying(false)).
   * @param {Track} next
   * @param {number} total
   * @param {1 | -1} direction
   * @returns {Promise<void>}
   */
  async swapRecord(next, total, direction) {
    const record = this.#el.record;
    if (this.#reduced) {
      this.setActiveTrack(next, total);
      this.announceTrack(next);
      return;
    }
    await new Promise((r) => setTimeout(r, 700)); // let the platter slow down
    const out = direction === 1 ? '-70%' : '70%';
    const inn = direction === 1 ? '70%' : '-70%';
    await record.animate(
      [{ transform: 'none', opacity: 1 }, { transform: `translateX(${out}) scale(.82) rotate(${direction * -25}deg)`, opacity: 0 }],
      { duration: 520, easing: 'cubic-bezier(.55,0,.8,.3)', fill: 'forwards' },
    ).finished;
    this.setActiveTrack(next, total);
    this.announceTrack(next);
    this.#angle = 0;
    this.#speed = 0;
    await record.animate(
      [{ transform: `translateX(${inn}) scale(.82) rotate(${direction * 25}deg)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: 720, easing: 'cubic-bezier(.2,.9,.25,1.12)', fill: 'forwards' },
    ).finished;
    record.getAnimations().forEach((a) => a.cancel());
  }

  /** @param {string} message */
  showToast(message) {
    const toast = this.#el.toast;
    toast.textContent = message;
    toast.classList.add('is-on');
    clearTimeout(this.#toastTimer);
    this.#toastTimer = setTimeout(() => toast.classList.remove('is-on'), 3200);
  }

  /**
   * Shown if the browser blocks autoplay. Resolves on tap (inside the gesture).
   * @returns {Promise<void>}
   */
  showResumePrompt() {
    return this.#showOverlay(this.#el.resume, this.#el.resumeBtn, null);
  }

  /**
   * End-of-playlist card. Auto-dismisses after `autoMs` when given.
   * @param {number | null} autoMs
   * @returns {Promise<void>}
   */
  showFinale(autoMs) {
    return this.#showOverlay(this.#el.finale, this.#el.finaleBtn, autoMs);
  }

  /**
   * @param {HTMLElement} overlay
   * @param {HTMLElement} button
   * @param {number | null} autoMs
   * @returns {Promise<void>}
   */
  #showOverlay(overlay, button, autoMs) {
    return new Promise((resolve) => {
      overlay.hidden = false;
      requestAnimationFrame(() => overlay.classList.add('is-on'));
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let timer;
      const done = () => {
        clearTimeout(timer);
        button.removeEventListener('click', done);
        overlay.classList.remove('is-on');
        setTimeout(() => { overlay.hidden = true; }, 400);
        resolve();
      };
      button.addEventListener('click', done);
      button.focus({ preventScroll: true });
      if (autoMs != null) timer = setTimeout(done, autoMs);
    });
  }

  // ───────────────────────── Event hooks ─────────────────────────

  /** @param {() => void} handler */
  bindTogglePlay(handler) {
    this.#el.toggle.addEventListener('click', handler);
    document.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !this.#root.getAttribute('aria-hidden') && e.target === document.body) {
        e.preventDefault();
        handler();
      }
    });
  }

  /**
   * Taps on the turntable (reported with screen coordinates).
   * @param {(x: number, y: number) => void} handler
   */
  bindStageTap(handler) {
    this.#el.record.addEventListener('click', (e) => handler(e.clientX, e.clientY));
  }

  /** @param {() => void} handler */
  bindNext(handler) { this.#el.next.addEventListener('click', handler); }

  /** @param {() => void} handler */
  bindPrev(handler) { this.#el.prev.addEventListener('click', handler); }

  /** @param {(index: number) => void} handler */
  bindSelectTrack(handler) {
    this.#el.tracks.addEventListener('click', (e) => {
      const row = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.track'));
      if (!row) return;
      const index = Number(row.dataset.index);
      if (Number.isInteger(index)) handler(index);
    });
  }

  /** @param {(fraction: number) => void} handler */
  bindSeek(handler) {
    const wave = this.#el.wave;
    wave.addEventListener('click', (e) => {
      const rect = wave.getBoundingClientRect();
      if (rect.width > 0) handler(clamp((e.clientX - rect.left) / rect.width, 0, 1));
    });
    wave.addEventListener('keydown', (e) => {
      const now = Number(wave.getAttribute('aria-valuenow') ?? 0) / 100;
      if (e.key === 'ArrowRight') handler(clamp(now + 0.05, 0, 1));
      if (e.key === 'ArrowLeft') handler(clamp(now - 0.05, 0, 1));
    });
  }
}
