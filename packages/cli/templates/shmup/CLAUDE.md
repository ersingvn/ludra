# {{name}}

A vertical shoot-'em-up built with Ludra, a game engine designed for AI agents.

## Layout

- `game.md`: what this game means to be and look like
- `ludra.json`: project config (name, entry scene, a tall 480 × 640 window)
- `scenes/main.scene.json`: the level. The ship, its two wing pods and the boss's cannons are entities; enemies arrive in `"waves"`; `effects` adds particles, sound and shake to game events.
- `prefabs/`: the bullets (`bolt`, `needle`, `spark`, `petal`), the enemies (`dart`, `swallow`, `lantern`, `carrier`), the boss (`warden`) and the power-up it all drops (`core`). Waves spawn them by name.
- `shaders/aurora.frag`: the post-processing shader (Gaussian bloom, a cool/warm grade, vignette, grain).
- `scripts/`: TypeScript. Run `npx @ludra/cli components script` for the API.
  - `ship.ts` is the power curve: each aurora core picked up brings a wing pod (two at most), then heals one point.
  - `pod.ts` flies a pod beside the ship once it is earned; `cannon.ts` carries a boss cannon while its phase lasts.
  - `boss.ts` decides the Warden's phase from its health (fires `phase`), and draws it.
  - `core.ts` floats a dropped core down, then flies it to the ship.
  - `enemy.ts`, `bullet.ts` and `backdrop.ts` only draw. `hud.ts` draws explosions and the whole interface (`drawUI`).
- `tests/*.test.json`: gameplay tests, run headlessly

## Before any art

Decide the look in `game.md` first, and make it this game's own: what comes with a project is only an example, and the easy path gives a game that looks like every other. `## Promise` says what a player remembers; `## Look` has `- style:`, `- type:` and `- palette:`. One strong constraint does more than many effects: one danger color nothing friendly uses, a single light source, hard pixels (`"pixelated": true` in `ludra.json` with `ctx.pixelText`).

## Loop

1. Edit the scene, a prefab or a script. Run `npx @ludra/cli components` for every component and field (`components shooter`, `components waves`, `components health`).
2. Run `npx @ludra/cli check` after every edit. Each problem names the JSON path and a fix.
3. Run `npx @ludra/cli play --inputs "action:20s" --watch ship` to see what happens: waves, hits, deaths. Add `--screenshot 3s,20s,end` to save real rendered frames to `screenshots/` and look at them.
4. Write the behavior you want into `tests/*.test.json` and run `npx @ludra/cli test`.
5. Run `npx @ludra/cli review` and fix every issue it lists: it asks for a test that clears each wave, flags enemies nothing can hurt, silent events, the default HUD and flat looks.
6. Run `npx @ludra/cli fuzz` to see how far random play gets and whether a wave can't be beaten.
7. Run `npx @ludra/cli dev` so a human can play it in the browser. Players mark moments with 1 too hard, 2 boring, 3 confusing, 4 love this, N their own words; `npx @ludra/cli feedback` shows what they felt.
8. To ship it, `npx @ludra/cli build` writes `build/index.html`, the whole game in one file, and a zip for itch.io.

Never call a change done until `ludra check`, `ludra test` and `ludra review` are all clean. Clean means it isn't broken, not that it's good: then look at the frames against `game.md` and keep making it better.

## Rules of thumb

- Coordinates are entity centers in pixels; +y is down. No gravity. The ship is `topdown` on a kinematic body, kept inside the world.
- The ship's body (10 × 12) is much smaller than its drawing: players dodge with the bright dot in its middle. Keep it that way.
- The ship fires while action (X) is held. Player bullets are fast (700+ px/s); enemy bullets slow (130 to 170 px/s), round, magenta with a white core, so they read on the dark sky.
- A wave is cleared when everything it spawned is dead or has flown off the end of its `path` (`follow` with `"end": "remove"`). `"win": true` on the last wave wins the level. Paths that cross the middle of the screen give the player a fair shot at everything.
- Teams keep friendly fire out: enemy bullets have `"to": ["player"]`, the ship's `"to": ["enemy"]`. The pods have no health, so their needles name `"to": ["enemy"]` too.
- A script can retune its own `shooter` through `self.shooter` (`rate`, `pattern`, `projectile`, `trigger`, `aim`): enough for a power-up or a boss whose phases fire one pattern at a time. An entity has one shooter, though, so this template's pods and the boss's phase-3 double pattern are extra shooter entities that park far above the world, where their `"range"` keeps them silent, and fly into place when they are earned (`pod.ts`, `cannon.ts`). A new boss phase is a new cannon entity with `"phase"` in its params.
- A boss gets a breather before it (the wave's `"delay"`), a warning banner (`hud.ts`), a health bar and phases that change what the player must dodge.
- Long routes are easiest to find with a small autopilot that holds fire and dodges by simulating a few moves ahead; paste its input (frame counts like `"left+action:12f"`) into a test.
- The scene has its own `"sounds"` (used by `effects`) and `"music"` (tracks of notes). Change them with the game's mood; `npx @ludra/cli components sounds` shows every field.
- Art and effects never change gameplay. Make it playable first, then dress it.

## Looks

Everything is drawn in code, no image files: each script has a `draw` hook next to its game logic. The scene loads the Audiowide font and runs `shaders/aurora.frag` over every frame (tune it with `postfx.uniforms`).

There are no limits on looks. A script's `draw(ctx)` paints with the real Canvas 2D context (`ctx.g`), `drawUI(ctx)` replaces the HUD, `"fonts"` loads Google Fonts, and `"postfx"` runs a GLSL shader over every frame. Draw hooks only paint: they can't change the game, so tests stay valid. After every visual change, look at real frames with `play --screenshot`.
