// @ts-check
/**
 * ─────────────────────────────────────────────────────────────
 *  APP CONFIG — the ONLY file you need to edit.
 * ─────────────────────────────────────────────────────────────
 *  1. Drop your .mp3 files into /songs
 *  2. (optional) Drop square cover images into /covers
 *  3. List them below in the order they should play.
 */

/**
 * @typedef {Object} TrackConfig
 * @property {string} title          Song title shown on the label + tracklist.
 * @property {string} artist         Artist name.
 * @property {string} src            Path to the mp3, relative to index.html (e.g. "songs/01.mp3").
 * @property {string} [cover]        Optional square image path (e.g. "covers/01.jpg").
 * @property {string} [note]         Optional handwritten-style note shown while this song plays.
 * @property {'blue'|'yellow'} [label] Optional vinyl label colour. Alternates automatically if omitted.
 */

/**
 * @typedef {Object} AppConfig
 * @property {string} to                 Who it's for.
 * @property {string} from               Who it's from.
 * @property {string} title              Big script heading.
 * @property {string} introLine          Line on the tap-to-open screen.
 * @property {string} togetherSince      "YYYY-MM-DD" to show a days-together counter, or "" to hide.
 * @property {number} gapBetweenSongsMs  Quiet pause after the vinyl swap, before the next song starts.
 * @property {boolean} loopPlaylist      Start again from song 1 after the last one.
 * @property {string} finaleMessage      Shown after the last song.
 * @property {ReadonlyArray<TrackConfig>} tracks
 */

/** @type {Readonly<AppConfig>} */
export const APP_CONFIG = Object.freeze({
  to: 'My Love',
  from: 'Me',
  title: 'Happy Anniversary',
  introLine: 'especially for you',
  togetherSince: '2025-12-18',
  gapBetweenSongsMs: 900,
  loopPlaylist: true,
  finaleMessage: 'Every song here is a little piece of us. Thank you for another year — here’s to forever.',

  tracks: Object.freeze([
    { title: 'Love Frequency', artist: '', src: 'songs/love-frequency.mp3' }, // ← add the artist name
    { title: 'Heartbeat', artist: 'SURAN', src: 'songs/heartbeat.mp3', note: 'this one sounds like us' },
    { title: 'You\'re My Garden', artist: '', src: 'songs/youre-my-garden.mp3', note: 'you make everything bloom' }, // ← add the artist name
    { title: 'I Fall In Love', artist: 'feat. Obroject', src: 'songs/i-fall-in-love.mp3', note: 'and I still do, every day' }, // ← add the main artist
    { title: 'Say Yes', artist: '', src: 'songs/say-yes.mp3' }, // ← add the artist name
    // Add more songs below — copy a line, drop the mp3 into /songs, done:
    // { title: 'Song Title', artist: 'Artist', src: 'songs/song2.mp3', note: 'optional little note' },
    // { title: 'Song Title', artist: 'Artist', src: 'songs/song3.mp3', cover: 'covers/song3.jpg' },
  ]),
});
