# Making it look and sound good

Get the level playable with colored shapes first, then dress it. Images, effects and emitters are presentation only: they never change the simulation, so tests that passed keep passing.

### Art: write SVG

You can't draw with a mouse, but you can write SVG. Put files in `assets/` and point `sprite.image` at them.

- **Spritesheets** are frames side by side, left to right, each `frameWidth` x `frameHeight` (`width`/`height` on the `<svg>` must match the sheet). Draw characters facing right; `flip` mirrors them when moving left.
- **Animations**: set `idle`, `run`, `jump`, `fall` to frame lists (`"0"`, `"1-2"`, `"0,2-4"`) and `fps`. Platformers switch automatically. Other entities play `run` while moving and `idle` otherwise, so a spinning coin is `"idle": "0-3"`.
- **Tiles**: `"tile": true` repeats the image at its natural size to fill the sprite. Use it for ground, platforms and spikes instead of stretching.
- Match each frame's size to the body size so collisions match what players see. Leave a pixel or two of padding inside the frame.
- Keep `color` set even with an image: it is the fallback if the image fails to load.
- Style: chunky shapes with flat colors, a darker shade underneath, a light highlight on top, and big readable eyes. Pick one palette and reuse it.

`ludra check` fails with `E_ASSET_MISSING` (and lists what does exist) if a referenced file is missing, so run it after adding art. Then take screenshots and look at them: check that sprites face the right way, sit on the ground instead of floating or sinking, tiles line up, and the player stands out from the background.

### Juice: effects and emitters

Scene-level `effects` map events (`jump`, `land`, `collect`, `stomp`, `die`, `win`) to a particle burst at the event position, a `sound` and a screen `shake`:

```json
"effects": {
  "collect": { "sound": "coin", "particles": { "count": 14, "color": "#ffd166", "speed": 140, "life": 0.45 } },
  "die": { "sound": "explosion", "shake": 10, "particles": { "count": 30, "color": "#ff5d73", "speed": 220 } }
}
```

- `sound` names one of the scene's own `sounds` (see "Sound and music" below), a preset (`jump`, `coin`, `hit`, `explosion`, `powerup`, `blip`, `thud`) or an audio file (`.wav`, `.mp3`, `.ogg`). Presets are placeholders: the same beeps in every Ludra game.
- Particles: `direction` is degrees (-90 = up, 90 = down), `spread` is the cone width, and negative `gravity` floats up.
- An `emitter` component streams particles continuously (sparkles on a goal, torch fire, steam).
- Feedback for every player action makes a game feel good: a small dust puff on jump and land, a burst plus sound on pickups, and shake plus a big burst on death.

Run `npx @ludra/cli components effects` for every field.

### Sound and music: no limits either

A game sounds like its world. Design its own sounds and write its music; `ludra review` flags stock presets and a game without music.

- **`"sounds"`** (scene level): named sounds synthesized from layers, used in `effects` and `ctx.play` like presets.
  - A tone layer is an oscillator sweep: `wave` (sine, square, sawtooth, triangle), `from`/`to` Hz, `start`, `duration`, `volume`, `attack`. A noise layer is filtered noise: `filter` (lowpass, highpass, bandpass), `from`/`to` filter Hz, the same timing fields.
  - `vary` (0..1) changes the pitch on every play, so footsteps and hits never sound copied.
  - Think about material: wood is a low sine thump plus band-passed noise; glass and crystal are high sines with overtones; slime is a falling sine plus mid noise; magic is a rising arpeggio with a soft high-passed shimmer.
- **`"music"`** (scene level): an audio file, or tracks of notes that loop.
  - `tempo` (BPM), `steps` (tokens per beat), and tracks: `wave` (or `"noise"` for drums), `notes`, `volume`, `decay`, `filter`, `attack`.
  - Notes: `"C4 E4 G4 ~ | A3 - C4+E4 ~"`: a note, a chord with `+`, `-` rest, `~` hold, `|` bar lines for reading. Noise tracks use `x`/`X`; a low `filter` (≤ 250) is a kick, a high one (≥ 3000) a hat.
  - Write real music: pick a key and tempo for the mood, a bass line on the roots, a melody that returns, a soft pad, light drums. Keep it under the effects (track volumes around 0.1-0.4). Different scenes can have different music.
- **`sound(ctx)`** in a script gets the real Web Audio API, every rendered frame in the browser: `ctx.audio` (the AudioContext), `ctx.out` (connect here), `ctx.events` (events since the last call), `ctx.play(name, { volume, pitch })`, `ctx.local` for your nodes. Use it for sound that follows the game: an engine that rises with speed, wind that grows with height, a scrape while a crate slides, adaptive music layers. Like draw hooks it is read-only, and `ludra check` runs it against a stand-in AudioContext (`E_SOUND_HOOK`). Create nodes with `ctx.audio.createX()`, not `new XNode()`.

Run `npx @ludra/cli components sounds` for every field and an example of each. The `physics` template's `scripts/ambience.ts` is a full sound hook.

### Layout and color

Use a coherent palette: a dark background, mid-tone platforms, a bright player and pickups, and a warning color (red, magenta) for anything that kills. Use `layer` so the player draws above everything. Keep sizes consistent, for example a 28x36 player, 20px pickups and 20px-thick platforms.

### No limits: draw hooks, fonts and shaders

Sprites and effects are the floor. For real art, paint with code; read "Paint with code" in `DESIGN.md` for what to do with it.

- **`draw(ctx)`** in any script paints that entity every rendered frame, in world coordinates, after its sprite (or instead of one).
  - `ctx.g` is the real `CanvasRenderingContext2D`: gradients, `shadowBlur` glow, `globalCompositeOperation = "lighter"` for light, paths, `roundRect`, text, `filter`, `drawImage`. Anything the canvas can do.
  - Draw order follows `sprite.layer` (0 without a sprite), then entity order. A backdrop is an entity with only a draw hook, first in the list.
- **`drawUI(ctx)`** paints in screen space above the world. If any script has it, the default HUD and "Level complete" screen disappear and the game draws its own: score, meters, title card, win screen (`world.won`, `world.deaths`, `world.score`).
- **Draw helpers on `ctx`:**
  - `time` (animate with it), `local` (per-entity memory for trails and tweens), `view` (size and camera), `recent(name?, seconds)` (events to flash or pop text on; custom event `data` included).
  - `image(path)` (may be undefined, so check it), `burst(x, y, particles)`, `shake(px)`, `random()`.
- **Draw hooks only paint.** `self` and `world` are read-only there: setting `x`, `score`, `state`, or calling `emit`, `spawn` or `world.random` throws, so the browser can never drift from what tests verified. Do game logic in `update`/`touch`, and `world.emit("name", data)` there for the visuals to react to.
- **Fonts:** `"fonts": { "Orbitron": "google" }` in the scene (or a `.woff2` in `assets/`), then `g.font = "900 32px Orbitron, sans-serif"`.
- **Post-processing:** `"postfx": { "shader": "shaders/x.frag", "uniforms": { "bloom": 1.5 } }`.
  - It runs a GLSL ES 1.0 fragment shader over every frame. The engine declares `u_image`, `u_resolution`, `u_time`, `v_uv` and each uniform as a `float`; write `void main()` and set `gl_FragColor`.
  - Bloom, CRT scanlines, chromatic aberration, color grading, vignette, pixelation, water ripples: whatever the mood needs. Compile errors appear in the game and in `play --screenshot` with the line number.
- `ludra check` runs every draw hook against a mock canvas, so typos and accidental game changes show up as `E_DRAW_HOOK` before the browser. Then look at real frames with `play --screenshot`: that is the only way to judge how it looks.

See `scripts/` and `shaders/` in the `breakout` (everything drawn in code) and `topdown` (lighting over SVG sprites) templates, and `physics` (a chain drawn from a pendulum's pivot).
