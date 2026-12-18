# 💿 Happy Anniversary — vinyl player

A tap-to-open, auto-playing vinyl turntable. You scan the NFC tag, tap the "especially for you" screen once, and it plays every song in order. Between songs the tonearm lifts, the record slides out, the next one slides in, and the music carries on. The ring of bars and the floating hearts react to the music.

No build step. It's plain HTML/CSS/JS (ES modules), so it deploys straight to GitHub Pages.

---

## 1. Add your songs

1. Drop `.mp3` files into **`/songs`**
2. (optional) Drop square cover images into **`/covers`**
3. Edit **`js/config.js`**, which is the only file you need to touch:

```js
tracks: Object.freeze([
  { title: 'Love Frequency', artist: '',      src: 'songs/love-frequency.mp3' },
  { title: 'Heartbeat',      artist: 'SURAN', src: 'songs/heartbeat.mp3', note: 'this one sounds like us' },
  { title: 'Song 6',         artist: 'Artist', src: 'songs/song6.mp3', cover: 'covers/song6.jpg' },
]),
```

In the same file you can also set `to`, `from`, `togetherSince` (for the days counter), `finaleMessage`, `loopPlaylist` and `gapBetweenSongsMs`.

> Use simple file names (no spaces). Keep the mp3s **in this repo**: the visualizer can only read audio served from the same site.

## 2. Preview locally

ES modules don't run from `file://`, so start a tiny server:

```bash
cd anniversary-player
python3 -m http.server 8000
# open http://localhost:8000
```

(Or use the VS Code "Live Server" extension.)

## 3. Deploy to GitHub Pages

1. Create a repo and push the contents of this folder (with `index.html` at the root).
2. Go to **Settings → Pages → Build and deployment → Deploy from a branch → `main` / root**.
3. Your link is `https://<username>.github.io/<repo>/`

## 4. Write the NFC tag

Use any NFC writer app (e.g. **NFC Tools** on iOS/Android): **Write → Add a record → URL → paste your Pages link → Write**, then hold the phone to the tag. NTAG213/215 stickers work fine.

---

## Why one tap is needed

Every mobile browser blocks audio until the person interacts with the page. The "especially for you" tap is that interaction: it unlocks the audio, and after that every song plays automatically with no more taps. If a browser still blocks a later song, a "one more tap" card appears.

## Tips

- **Keep the screen on.** The page asks the phone to stay awake while music plays. On iPhone, locking the screen pauses web audio (an iOS limitation).
- A missing or broken file is skipped automatically, with a small notice.
- After the last song a "Happy Anniversary" card appears, then the playlist starts again (`loopPlaylist: true`).
- Press Space to play/pause on desktop, and click the waveform to seek.
- Tap the spinning record for a burst of hearts ♡
- The background shifts between soft blue and soft yellow to match each record's label, and its glow and light rays pulse with the music.

---

## Architecture (MVC)

```
js/
├── config.js                       ← your songs + text
├── main.js                         ← composition root (wires layers together)
├── core/                           ← pure helpers (no DOM, no audio)
│   ├── event-emitter.js
│   ├── utils.js
│   └── audio-analysis.js           (band energy, beat detection)
├── models/                         ← MODEL: state + business rules
│   ├── playlist.model.js           (order, cursor, skip failed, loop/wrap)
│   └── player-state.model.js       (finite-state machine, blocks illegal transitions)
├── services/                       ← infrastructure used by the controller
│   ├── audio.service.js            (single <audio> → Web Audio gain + analyser)
│   ├── media-probe.service.js      (reads durations)
│   └── device.service.js           (screen wake lock, lock-screen controls)
├── views/                          ← VIEW: render + report events only
│   ├── intro.view.js
│   ├── player.view.js
│   ├── visualizer.view.js          (canvas radial bars + beat hearts)
│   ├── particles.view.js           (ambient hearts, heart bursts, petal showers)
│   └── error.view.js
└── controllers/
    └── app.controller.js           ← CONTROLLER: the only layer that talks to both
```

- **Models** never touch the DOM or audio.
- **Views** never decide anything. They expose `render…/set…` methods and `bind…` hooks.
- **The Controller** guards every user action against the state machine. Each async flow (load → animate → play) carries a token, so tapping "next" mid-animation cleanly cancels the old flow instead of racing it.
