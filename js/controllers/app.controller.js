// @ts-check
import { PlayerStatus } from '../models/player-state.model.js';
import { formatTime, wait, daysSince } from '../core/utils.js';

/** @typedef {import('../config.js').AppConfig} AppConfig */
/** @typedef {import('../models/playlist.model.js').PlaylistModel} PlaylistModel */
/** @typedef {import('../models/player-state.model.js').PlayerStateModel} PlayerStateModel */
/** @typedef {import('../services/audio.service.js').AudioService} AudioService */
/** @typedef {import('../services/device.service.js').WakeLockService} WakeLockService */
/** @typedef {import('../services/device.service.js').MediaSessionService} MediaSessionService */
/** @typedef {import('../views/intro.view.js').IntroView} IntroView */
/** @typedef {import('../views/player.view.js').PlayerView} PlayerView */
/** @typedef {import('../views/visualizer.view.js').VisualizerView} VisualizerView */
/** @typedef {import('../views/particles.view.js').ParticlesView} ParticlesView */

/**
 * @typedef {Object} AppDeps
 * @property {Readonly<AppConfig>} config
 * @property {PlaylistModel} playlist
 * @property {PlayerStateModel} state
 * @property {AudioService} audio
 * @property {WakeLockService} wakeLock
 * @property {MediaSessionService} mediaSession
 * @property {(src: string) => Promise<number | null>} probeDuration
 * @property {IntroView} introView
 * @property {PlayerView} playerView
 * @property {VisualizerView} visualizerView
 * @property {ParticlesView} particlesView
 */

const FADE_IN_MS = 700;
const FADE_OUT_MS = 450;
const FINALE_AUTO_MS = 7000;

/**
 * AppController — mediates every interaction.
 *  View events  → validate against PlayerState → drive Models/Services
 *  Model events → format → push to Views
 *
 * Async flows (load → animate → play) can be interrupted by the user at any
 * await point, so each flow carries a token; stale flows silently stop.
 */
export class AppController {
  /** @type {AppDeps} */ #d;
  /** @type {number} */ #flow = 0;
  /** @type {number} */ #lastFrame = 0;
  /** @type {number} */ #rafId = 0;
  /** @type {boolean} */ #probed = false;

  /** @param {AppDeps} deps */
  constructor(deps) {
    this.#d = deps;
  }

  /** Wire everything up. Call once. */
  init() {
    const { config, playlist, playerView, introView, audio, mediaSession } = this.#d;

    const days = daysSince(config.togetherSince);
    playerView.renderMeta({
      title: config.title,
      daysText: days != null ? `${days} days` : null,
      finaleMessage: config.finaleMessage,
      from: config.from,
    });
    playerView.renderTracklist(playlist.tracks);
    playerView.setActiveTrack(playlist.current, playlist.size);
    playerView.setPlaying(false);

    // Model → View
    playlist.on('duration', ({ index, seconds }) => playerView.setDuration(index, formatTime(seconds)));
    // Song 1 starts downloading now, while the intro is on screen.
    audio.prepare(playlist.current.src);

    // View → Controller
    introView.bindOpen((origin) => void this.#handleOpen(origin));
    playerView.bindTogglePlay(() => void this.togglePlay());
    playerView.bindNext(() => void this.skip(1));
    playerView.bindPrev(() => void this.skip(-1));
    playerView.bindSelectTrack((i) => void this.selectTrack(i));
    playerView.bindSeek((f) => this.#handleSeek(f));
    playerView.bindStageTap((x, y) => this.#d.particlesView.burst(x, y, { count: 16, power: 0.7 }));

    // Service → Controller
    audio.on('ended', () => void this.#handleEnded());
    audio.on('error', () => this.#handleMidPlayError());
    mediaSession.bind({
      play: () => { if (this.#d.state.is(PlayerStatus.PAUSED)) void this.togglePlay(); },
      pause: () => { if (this.#d.state.is(PlayerStatus.PLAYING)) void this.togglePlay(); },
      next: () => void this.skip(1),
      previous: () => void this.skip(-1),
    });

    this.#startLoop();
  }

  // ───────────────────────── Public intents ─────────────────────────

  /** Play/pause with tonearm + fade choreography. */
  async togglePlay() {
    const { state, audio, playerView, mediaSession } = this.#d;
    if (state.is(PlayerStatus.PLAYING)) {
      const token = ++this.#flow;
      state.transition(PlayerStatus.PAUSED);
      playerView.setPlaying(false);
      mediaSession.setPlaying(false);
      await audio.fadeOut(FADE_OUT_MS);
      if (token === this.#flow) audio.pause();
      return;
    }
    if (state.is(PlayerStatus.PAUSED)) {
      const token = ++this.#flow;
      await this.#startPlayback(token);
    }
  }

  /**
   * Next / previous with the record-swap animation.
   * @param {1 | -1} direction
   */
  async skip(direction) {
    const { state, playlist, audio } = this.#d;
    if (!state.is(PlayerStatus.PLAYING, PlayerStatus.PAUSED, PlayerStatus.LOADING)) return;
    // "Previous" more than 3s into a song restarts it, like every music app.
    if (direction === -1 && audio.currentTime > 3 && state.is(PlayerStatus.PLAYING)) {
      audio.seek(0);
      return;
    }
    const target = playlist.peek(direction);
    if (target === -1) return;
    await this.#changeTrack(target, direction);
  }

  /** @param {number} index */
  async selectTrack(index) {
    const { state, playlist } = this.#d;
    if (!state.is(PlayerStatus.PLAYING, PlayerStatus.PAUSED, PlayerStatus.LOADING)) return;
    if (playlist.isFailed(index)) {
      this.#d.playerView.showToast('that song couldn’t be loaded');
      return;
    }
    if (index === playlist.index) {
      if (state.is(PlayerStatus.PAUSED)) await this.togglePlay();
      return;
    }
    await this.#changeTrack(index, index > playlist.index ? 1 : -1);
  }

  // ───────────────────────── Flows ─────────────────────────

  /**
   * Tap on the intro: unlock audio (must happen inside the gesture), run the
   * opening animation, then start the playlist.
   * @param {{ x: number, y: number }} origin
   */
  async #handleOpen(origin) {
    const { state, audio, playlist, introView, playerView, wakeLock } = this.#d;
    if (!state.transition(PlayerStatus.TRANSITIONING)) return;
    const token = ++this.#flow;

    audio.unlock(); // synchronous, inside the gesture — never waits on the network
    this.#d.particlesView.burst(origin.x, origin.y, { count: 30, power: 1.1 });

    await introView.playOpenAnimation();
    await playerView.playEntrance();
    introView.destroy();
    this.#d.particlesView.startAmbient();
    this.#d.particlesView.shower({ count: 20 });
    playerView.announceTrack(playlist.current);
    void wakeLock.request();
    if (token !== this.#flow) return;
    await this.#loadAndPlay(token);
  }

  /**
   * @param {number} index
   * @param {1 | -1} direction
   */
  async #changeTrack(index, direction) {
    const { state, audio, playlist, playerView, mediaSession } = this.#d;
    const token = ++this.#flow;
    const wasPlaying = state.is(PlayerStatus.PLAYING);
    if (!state.transition(PlayerStatus.TRANSITIONING)) return;

    playerView.setPlaying(false);           // lift arm + spin down
    mediaSession.setPlaying(false);
    if (wasPlaying) await audio.fadeOut(FADE_OUT_MS);
    if (token !== this.#flow) return;
    audio.pause();

    playlist.goTo(index);
    this.#d.particlesView.shower({ count: 22 });
    await playerView.swapRecord(playlist.current, playlist.size, direction);
    if (token !== this.#flow) return;
    await wait(this.#d.config.gapBetweenSongsMs);
    if (token !== this.#flow) return;
    await this.#loadAndPlay(token);
  }

  /** @param {number} token */
  async #loadAndPlay(token) {
    const { state, audio, playlist, playerView, mediaSession, config } = this.#d;
    const track = playlist.current;
    state.transition(PlayerStatus.LOADING);
    playerView.setActiveTrack(track, playlist.size);
    this.#d.visualizerView.setTone(track.label);
    this.#d.particlesView.setTone(track.label);
    mediaSession.setTrack(track, config.title);

    try {
      await audio.load(track.src);
    } catch (err) {
      if (token !== this.#flow) return;
      console.error(err);
      await this.#handleLoadFailure(track.index);
      return;
    }
    if (token !== this.#flow) return;
    await this.#startPlayback(token);
  }

  /** Arm drop → play → fade in. Handles blocked autoplay. @param {number} token */
  async #startPlayback(token) {
    const { state, audio, playerView, mediaSession } = this.#d;
    playerView.setPlaying(true);
    await playerView.waitForArm();
    if (token !== this.#flow) return;

    try {
      await audio.play();
    } catch (err) {
      if (token !== this.#flow) return;
      console.warn('[AppController] play() blocked', err);
      playerView.setPlaying(false);
      state.transition(PlayerStatus.PAUSED);
      await playerView.showResumePrompt();     // tap = fresh user gesture
      if (token !== this.#flow) return;
      await this.#startPlayback(token);
      return;
    }
    if (token !== this.#flow) return;
    audio.fadeIn(FADE_IN_MS);
    state.transition(PlayerStatus.PLAYING);
    mediaSession.setPlaying(true);

    // Only once music is flowing, read the other songs' lengths — never compete with song 1's download.
    if (!this.#probed) {
      this.#probed = true;
      setTimeout(() => void this.#probeAllDurations(), 4000);
    }
  }

  async #handleEnded() {
    const { state, playlist, playerView, wakeLock } = this.#d;
    if (!state.is(PlayerStatus.PLAYING)) return;
    const next = playlist.peek(1);

    if (next === -1) {
      // Not looping and we're at the end: show the finale and wait for "play again".
      ++this.#flow;
      state.transition(PlayerStatus.TRANSITIONING);
      state.transition(PlayerStatus.FINISHED);
      playerView.setPlaying(false);
      void wakeLock.release();
      this.#celebrate();
      await playerView.showFinale(null);
      void wakeLock.request();
      const first = this.#firstPlayable();
      if (first === -1) return;
      state.transition(PlayerStatus.TRANSITIONING);
      await this.#changeTrack(first, 1);
      return;
    }

    if (playlist.willWrap()) {
      // Completed a full lap: celebrate, then carry on.
      const token = ++this.#flow;
      state.transition(PlayerStatus.PAUSED);
      playerView.setPlaying(false);
      this.#celebrate();
      await playerView.showFinale(FINALE_AUTO_MS);
      if (token !== this.#flow) return;
      await this.#changeTrack(next, 1);
      return;
    }
    await this.#changeTrack(next, 1);
  }

  /** @param {number} index */
  async #handleLoadFailure(index) {
    const { state, playlist, playerView } = this.#d;
    playlist.markFailed(index);
    playerView.markFailed(index);
    playerView.setPlaying(false);
    if (playlist.allFailed) {
      state.transition(PlayerStatus.ERROR);
      playerView.showToast('no songs could be loaded — check the /songs folder');
      return;
    }
    playerView.showToast(`skipped “${playlist.tracks[index].title}” (file not found)`);
    const next = playlist.peek(1) === -1 ? this.#firstPlayable() : playlist.peek(1);
    if (next === -1) return;
    state.transition(PlayerStatus.PAUSED);
    await this.#changeTrack(next, 1);
  }

  #handleMidPlayError() {
    const { state, playlist } = this.#d;
    if (!state.is(PlayerStatus.PLAYING)) return; // load-time errors are handled in #loadAndPlay
    ++this.#flow;
    state.transition(PlayerStatus.PAUSED);
    void this.#handleLoadFailure(playlist.index);
  }

  /** Big finish: petals everywhere + a heart burst in the middle of the screen. */
  #celebrate() {
    const fx = this.#d.particlesView;
    fx.shower({ count: 70 });
    fx.burst(window.innerWidth / 2, window.innerHeight * 0.42, { count: 50, power: 1.3 });
  }

  /** @param {number} fraction */
  #handleSeek(fraction) {
    if (!this.#d.state.is(PlayerStatus.PLAYING, PlayerStatus.PAUSED)) return;
    this.#d.audio.seek(fraction);
  }

  /** @returns {number} */
  #firstPlayable() {
    const { playlist } = this.#d;
    return playlist.tracks.findIndex((t) => !playlist.isFailed(t.index));
  }

  async #probeAllDurations() {
    const { playlist, probeDuration } = this.#d;
    // Sequential keeps mobile bandwidth free for the song that's actually playing.
    for (const track of playlist.tracks) {
      // The loaded song reports its own length; a second connection to the same file can stall playback.
      if (track.index === playlist.index || playlist.getDuration(track.index) != null) continue;
      const seconds = await probeDuration(track.src);
      if (seconds != null) playlist.setDuration(track.index, seconds);
    }
  }

  // ───────────────────────── Render loop ─────────────────────────

  #startLoop() {
    const tick = (/** @type {number} */ now) => {
      const dt = this.#lastFrame ? Math.min(64, now - this.#lastFrame) : 16;
      this.#lastFrame = now;
      try {
        this.#renderFrame(dt);
      } catch (err) {
        console.error('[AppController] frame failed', err);
      }
      this.#rafId = requestAnimationFrame(tick);
    };
    cancelAnimationFrame(this.#rafId);
    this.#rafId = requestAnimationFrame(tick);
  }

  /** @param {number} dt */
  #renderFrame(dt) {
    const { audio, state, playlist, playerView, visualizerView } = this.#d;
    const sample = audio.sample();
    const active = state.is(PlayerStatus.PLAYING);
    visualizerView.draw(sample.freq, { level: sample.level, beat: sample.beat, live: sample.live, active, dt });
    playerView.frame(dt, sample);
    this.#d.particlesView.frame(dt, { level: sample.level, beat: sample.beat, active });

    if (state.is(PlayerStatus.PLAYING, PlayerStatus.PAUSED)) {
      const known = playlist.getDuration(playlist.index);
      const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : known;
      if (duration && Number.isFinite(audio.duration)) playlist.setDuration(playlist.index, audio.duration);
      const cur = audio.currentTime;
      playerView.setProgress(duration ? cur / duration : 0, formatTime(cur), formatTime(duration));
    }
  }
}
