// @ts-check
/**
 * Composition root: builds Models, Services and Views, injects them into the
 * Controller. The only file that knows about every layer.
 */
import { APP_CONFIG } from './config.js';
import { PlaylistModel } from './models/playlist.model.js';
import { PlayerStateModel } from './models/player-state.model.js';
import { AudioService } from './services/audio.service.js';
import { probeDuration } from './services/media-probe.service.js';
import { WakeLockService, MediaSessionService } from './services/device.service.js';
import { IntroView } from './views/intro.view.js';
import { PlayerView } from './views/player.view.js';
import { VisualizerView } from './views/visualizer.view.js';
import { ParticlesView } from './views/particles.view.js';
import { renderFatalError } from './views/error.view.js';
import { AppController } from './controllers/app.controller.js';

function bootstrap() {
  try {
    const introRoot = document.getElementById('intro');
    const appRoot = document.getElementById('app');
    const fxBack = /** @type {HTMLCanvasElement | null} */ (document.getElementById('fx-back'));
    const fxFront = /** @type {HTMLCanvasElement | null} */ (document.getElementById('fx-front'));
    if (!introRoot || !appRoot || !fxBack || !fxFront) throw new Error('index.html is missing #intro, #app or the fx canvases.');

    const playlist = new PlaylistModel(APP_CONFIG.tracks, { loop: APP_CONFIG.loopPlaylist });
    const playerView = new PlayerView(appRoot);

    const controller = new AppController({
      config: APP_CONFIG,
      playlist,
      state: new PlayerStateModel(),
      audio: new AudioService(),
      wakeLock: new WakeLockService(),
      mediaSession: new MediaSessionService(),
      probeDuration,
      introView: new IntroView(introRoot, { introLine: APP_CONFIG.introLine, to: APP_CONFIG.to }),
      playerView,
      visualizerView: new VisualizerView(playerView.canvas),
      particlesView: new ParticlesView(fxBack, fxFront),
    });
    controller.init();

    if (location.protocol === 'file:') {
      console.warn('Opened from file:// — run a local server (see README) so audio + visuals work.');
    }
  } catch (err) {
    console.error(err);
    renderFatalError(err instanceof Error ? err.message : String(err));
  }
}

bootstrap();
