# {{name}}

A push puzzle on a grid, built with Ludra, a game engine designed for AI agents. Three levels, each teaching one idea: crates (the dock), ice that slides (the bay), and three ice blocks that must stop each other (the shelf).

## Layout

- `game.md`: what this game means to be and look like
- `ludra.json`: project config (name, entry scene, window size)
- `scenes/level-1.scene.json`, `level-2`, `level-3`: one level each. The level is a `tilemap` (`#` wall, `@` keeper, `$` crate, `*` ice, `o` berth); `grid` at scene level sets the cell size, where the board sits and the undo key. `effects` answer every event with particles and the scene's own `sounds`; `music` is per level.
- `prefabs/`: the pieces every level shares: `keeper` (the player: `gridMove` with `player` and `push`), `crate` (`pushable`), `ice` (`pushable` and `slide`), `berth` (`gridTarget`).
- `scripts/`:
  - `rules.ts` counts the empty berths (`rules.state.left`), moves on to `params.next` when they are all full, and draws the whole interface (`drawUI`): title card, berth lamps, moves and par, the undo sweep and the win screen.
  - `target.ts` (on every berth) fires `berthed` when something comes to rest on it and glows while it holds it.
  - `keeper.ts` fires `thud` when the keeper walks into a wall (the grid's `bump` is only for a crate that won't budge) and draws its lamp.
  - `harbour.ts` only draws: sky, aurora, water, the floor of each level (`params.theme`), falling snow.
- `assets/`: SVG art. Walls come in three cells per theme (`variants`), so the grid doesn't show.
- `shaders/frost.frag`: the post-processing shader (bloom, cold shadows and warm lights, vignette, grain).
- `tests/*.test.json`: one file per level: the solver's shortest route, undo, bump and thud.

## Before any art

Decide the look in `game.md` first, and make it this game's own: what comes with a project is only an example, and the easy path gives a game that looks like every other. `## Promise` says what a player remembers; `## Look` has `- style:`, `- type:` and `- palette:`. One strong constraint does more than many effects, and a theme per level (walls, floor, accent, music) tells a player where they are from one frame: `harbour.ts` has one per level.

## Loop

1. Edit a level's `rows` (or a prefab). Run `npx @ludra/cli components grid` for the grid, `gridMove` and `gridTarget`.
2. Run `npx @ludra/cli check` after every edit. Each problem names the JSON path and a fix.
3. Run `npx @ludra/cli solve --scene scenes/level-2.scene.json`. It searches every arrangement of the keeper and the blocks: the shortest solution, how many arrangements are dead ends and the quickest way into one. "It can't be done" means every arrangement was tried. Put its route in the level's test, and its length in the rules' `par`.
4. Run `npx @ludra/cli play --scene scenes/level-1.scene.json --inputs "right:1f, wait:6f, up:1f, wait:6f" --screenshot 0.5s,end` and look at the frames in `screenshots/`.
5. Run `npx @ludra/cli test`, then `npx @ludra/cli review` and fix every issue it lists. `npx @ludra/cli fuzz` plays random moves and counts the dead ends it reaches.
6. Run `npx @ludra/cli dev` so a human can play it in the browser.
7. Players mark moments there with 1 too hard, 2 boring, 3 confusing, 4 love this, N their own words. Afterwards `npx @ludra/cli feedback` shows what they felt, and `npx @ludra/cli replay . --test` turns takes into tests.
8. To ship it, `npx @ludra/cli build` writes `build/index.html`, the whole game in one file.

Never call a change done until `ludra check`, `ludra test` and `ludra review` are all clean. Clean means it isn't broken, not that it's good: then look at the frames against `game.md` and keep making it better.

## Rules of thumb

- Things with `gridMove` snap to the cell they are placed in and move one cell per press; their picture glides (`speed`, cells per second). Give them a sprite, not a body. Walls are tilemap tiles (static bodies).
- Inputs in tests are presses with the glide between: `"right:1f, wait:6f"`. Ice slides several cells, so wait longer after a push (`solve` writes waits that are always long enough).
- Undo is the `action` key (X or Enter in the browser): `"grid": { "undo": "action" }`. R restarts. Undo every move a player can regret; never make them restart for one mistake.
- The grid wins a level when every `gridTarget` holds a pushable thing, but that win doesn't lead to another scene. `rules.ts` does it: it wins a frame after the last berth fills and calls `world.goto(params.next)`. Keep a glide (`speed` > 0) on crates, or the grid's own win comes first. The last level leaves `next` empty and ends on its win screen.
- Moves carry over between levels in `world.flags.moves` for the final tally.
- One idea per level, introduced alone, then combined. Difficulty comes from dead ends, not size: `solve` counts them. A first level under 10 moves.
- `solve`'s exact search needs the blocks of a level to be alike: all crates or all ice. A level that mixes them can't be proven by it yet.
- Match-3 and falling blocks are scripts on the same grid: `world.grid.matches(3)`, `fall()`, `fullRows()`, `swap(a, b)`. Roguelikes add `"turns"` and `gridMove.ai`. See `npx @ludra/cli components grid`.
- Art and effects never change gameplay: draw hooks only paint, so tests stay valid.
- The browser saves the player's progress by itself when a later scene starts, and the entry scene offers Continue / New game; Esc pauses.

## Looks

The sprites are SVG; the mood comes from code. `harbour.ts` paints each level's shore, `target.ts` and `keeper.ts` add light, `rules.ts` is the interface in the Fredoka font, and the scene runs `shaders/frost.frag`. There are no limits: a script's `draw(ctx)` paints with the real Canvas 2D context (`ctx.g`), `drawUI(ctx)` replaces the HUD, `"fonts"` loads Google Fonts, and `"postfx"` runs a GLSL shader over every frame. Run `npx @ludra/cli components script` for the API. After every visual change, look at real frames with `play --screenshot`.
