# {{name}}

A top-down circuit race built with Ludra, a game engine designed for AI agents.

## Layout

- `game.md`: what this game means to be and look like
- `ludra.json`: project config (name, entry scene, window size)
- `scenes/main.scene.json`: the race. Entities are made of components; `effects` adds particles, sound and shake to game events.
  - `circuit`: the `track` (points in driving order, point 0 is the start and finish line, a gate every 3rd point, 3 laps, a 3 s countdown, `winPlace` 1) and `scripts/race.ts`, which paints the circuit and the HUD.
  - `player`: a `vehicle` without a `driver` (you), with the `camera`. `vega`, `rook` and `juno`: vehicles with a `driver` (`skill`, `rubberBand`).
  - `wall-*`: static bodies around the world's edge.
- `scripts/race.ts`: only draws. The grass, the road and its kerbs, corner boards and tyre walls, the grandstand, trees, skid marks under every car, the player's next gate, and the whole interface (`drawUI`): position, lap, lap times and best, minimap, speedometer, boosts, start lights, lap banners, results.
- `scripts/car.ts`: draws a car from its `params` (color, trim, number) with boost flames, brake lights and the player's drift ring, and makes the player's engine sound (`sound` hook): a tone that climbs through five gears with speed, tyre squeal while sliding, the countdown beeps and the lap and boost sounds.
- `shaders/sundown.frag`: the post-processing shader (bloom, a warm grade, vignette, grain).
- `tests/*.test.json`: gameplay tests, run headlessly

## Before any art

Decide the look in `game.md` first, and make it this game's own: what comes with a project is only an example, and the easy path gives a game that looks like every other. `## Promise` says what a player remembers; `## Look` has `- style:`, `- type:` and `- palette:`. One strong constraint does more than many effects: a night race lit only by headlights, a snowy rally, a neon city at 2 am.

## Driving

- Up = gas, down = brake then reverse, left/right = steer, action = drift (hold it through a corner; past 0.8 s it gives a mini-turbo when it ends, and the ring around the car turns orange), jump = boost (3 per race).
- Tune the feel on the `vehicle`: `maxSpeed`, `accel`, `turn`, `grip` (1 = on rails, 0.1 = loose), `drift` (grip while drifting), `boostSpeed`, `boosts`, `offroad`. Run `npx @ludra/cli components vehicle` (and `track`, `driver`).
- A car's heading is `transform.rotation` (0 faces right): draw cars facing right.

## Changing the circuit

- **The track is the one place for the circuit's shape**: `scripts/race.ts` paints the road, gates and minimap from `self.track` (points, width, every). A script on another entity reads it with `world.get("circuit").track`.
- Keep corners smooth: lay many points through a bend (this circuit has one every 90 px) and raise `every` so gates stay ~270 px apart, close enough that a shortcut across the infield misses one.
- After changing the track or the cars, run `npx @ludra/cli solve --time 10m` (three laps take it about six minutes): it drives the best line it can find, prints its lap times and the route as a test. Paste the route into `tests/` (the "best line" test) and update the lap-time bounds.
- The tests prove the race from both ends: the solver's line (drifting all the way, laps ~18 s) wins easily, and a clean line on gas and steering alone (laps ~21 s, no drift or boost presses, so `review` can check it leaves a person room) still wins narrowly, while a slower clean line (~22.5 s) finishes behind and loses. Opponents lap in 23.7 to 25.2 s. Keep that ladder when you tune: drifting well should be the difference between a close race and a clear win.
- Opponents: `skill` 0.7 to 0.9 and `rubberBand` 0.1 to 0.2 keep races close. `review` runs the race with nobody at your wheel and says if a driver gets stuck.

## Loop

1. Edit `scenes/main.scene.json` or a script. Run `npx @ludra/cli components` for every component and field.
2. Run `npx @ludra/cli check` after every edit. Each problem names the JSON path and a fix.
3. Run `npx @ludra/cli play --inputs "up:20s" --watch player,vega` to see what actually happens. Add `--screenshot 2s,10s,end` to save real rendered frames to `screenshots/` and look at them.
4. Write the behavior you want into `tests/*.test.json` and run `npx @ludra/cli test`.
5. Run `npx @ludra/cli review` and fix every issue it lists.
6. Run `npx @ludra/cli dev` so a human can play it in the browser.
7. Players mark moments there with 1 too hard, 2 boring, 3 confusing, 4 love this, N their own words, and every session is recorded in `recordings/`. Afterwards `npx @ludra/cli feedback` shows what they felt, and `npx @ludra/cli replay . --test` turns takes into tests.
8. To ship it, `npx @ludra/cli build` writes `build/index.html`, the whole game in one file, and a zip for itch.io.

Never call a change done until `ludra check`, `ludra test` and `ludra review` are all clean. Clean means it isn't broken, not that it's good: then look at the frames against `game.md` and keep making it better.

## Rules of thumb

- Coordinates are entity centers in pixels; +y is down. The world has no gravity (`"gravity": 0`).
- Game logic (`update` hooks) must not call `Math.sin`, `Math.cos`, `Math.atan2` and friends: engines round them differently, and the race must replay the same everywhere. Use `world.math.sin`, `.cos`, `.atan2`, `.atan`, `.asin` (same bits on every machine). Draw and sound hooks may use `Math`.
- `world.race` gives scripts the race: `laps`, `countdown`, and `racers` (best place first) with `lap`, `place`, `best`, `finished` and `laps` (each lap's time). Tests read `race.<id>.place`, `.lap`, `.best`, `.finished`.
- Events: `gate`, `lap` (`lap`, `lapTime`, `best`), `finish` (`place`, `raceTime`), `boost` (`kind`: "boost" or "drift"). They fire for every racer: filter by `entity` in draw and sound hooks to answer only the player's.
- Art and sound never change gameplay. Make the race good first, then dress it.

## Looks

Everything is drawn in code, no image files. There are no limits: `draw(ctx)` paints with the real Canvas 2D context (`ctx.g`), `drawUI(ctx)` replaces the HUD, `"fonts"` loads Google Fonts, `"postfx"` runs a GLSL shader over every frame, and a `sound(ctx)` hook gets the real Web Audio API. Run `npx @ludra/cli components script` for the API. After every visual change, look at real frames with `play --screenshot`.
