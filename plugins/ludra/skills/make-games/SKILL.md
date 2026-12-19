---
name: make-games
description: Make beautiful, finished games of any genre in 2D or 3D with the Ludra engine. Covers platformers, metroidvanias, top-down adventures, stealth, breakout, Pong, pinball, physics puzzles, shmups, bullet hell, twin-stick, run-and-gun, beat-'em-ups, arena survival, tower defense, sokoban and grid puzzles, match-3, falling blocks, roguelikes, tactics, card games, board games, deckbuilders, strategy, RTS, management, idle and clickers, point-and-click, visual novels, racing and karts, first-person and third-person games, flight and space, and rhythm games. Includes enemies, combat, waves, story and dialogue, vehicles, real physics, scripts, art drawn in code, sound and music, shaders and saving. Use it whenever the user asks to make, build, change, fix, test or polish a game, or works in a project with a ludra.json. It proves the game works by playing it headlessly, searching for wins, and reviewing it for anything that makes it feel unfinished.
---

# Making games with Ludra

Ludra is a game engine designed for agents. A game is plain JSON (scenes made of entities and components) plus TypeScript scripts, and every step has a command whose output you can read: validate, simulate, look at a frame, run tests, search for a win. Use them. Never guess whether a game works.

Working is the floor, not the goal. **Before designing a game, read `DESIGN.md` in this skill's folder**, then the guide for its genre in `genres/`. Together they cover level design, fairness, game feel, art direction and what makes each genre good.

The built-in components are shortcuts, not a ceiling. A genre's core loop should need no script, and anything else is a script, a draw hook, a shader or raw three.js and Rapier away.

## Start

Commands below use `npx @ludra/cli`, which downloads the CLI from npm on first use; its command is `ludra`. Always write the full `@ludra/cli`: a bare `npx ludra` would fetch an unrelated package. Inside a clone of the Ludra repository itself (its root `package.json` is named `ludra-monorepo`), use `npm run ludra -- <command>` from the repo root instead. Ludra needs Node.js 22.18 or newer; if `npx` fails, tell the user and point them to https://github.com/ersingvn/ludra.

1. **Pick the genre** from the table below and read its guide. It names the template to start from, the components that make it, the numbers that make it fair and what makes it feel good.
2. **New game:** `npx @ludra/cli new <folder> --template <name>`, then work inside that folder and reshape the template into the game the user asked for. Rewrite its `game.md` (the game's promise: what it is, how it plays, how it looks) first; `review` fails a game still carrying the template's. Templates: `platformer` (default), `topdown`, `breakout`, `physics`, `3d`, `shmup`, `puzzle`, `cards`, `racing`. **Existing game:** read `ludra.json`, the entry scene, `game.md` and `tests/` first.
3. **Look things up instead of remembering them.** `npx @ludra/cli components` lists every component and `npx @ludra/cli components <name>` gives every field with its default. Topics: `world` (the scene's settings: size, gravity, physics, lives, respawn grace, and ludra.json), `effects`, `sounds`, `waves`, `pointer`, `grid`, `script` (the whole script API). It is generated from the engine, so it is always current. Trust it over memory and over this file.
4. **Blocks:** `npx @ludra/cli blocks` lists ready-made, tested gameplay pieces (jump pads, keys and doors, chasing and patrolling enemies, turrets, falling and moving platforms, teleporters, coins, spikes, time limits). `npx @ludra/cli add <block> --at x,y` copies one in. Prefer blocks over rewriting the same thing, then customize them.

## Genres

| Genre | Guide | Template |
| --- | --- | --- |
| Platformer, metroidvania, auto-runner, one-button | `genres/platformer.md` | `platformer` |
| Top-down adventure, zelda-like, stealth, dungeon crawler | `genres/topdown.md` | `topdown` |
| Breakout, Pong, pinball, other bouncing balls | `genres/bouncing.md` | `breakout` |
| Physics puzzle, stacking, destruction, contraptions | `genres/physics.md` | `physics` |
| Shmup, bullet hell, twin-stick, run-and-gun | `genres/shooter.md` | `shmup` |
| Beat-'em-up, hack-and-slash, arena survival (vampire-like) | `genres/brawler.md` | `topdown` or `platformer` |
| Tower defense | `genres/tower-defense.md` | `topdown` |
| Sokoban, sliding and ice puzzles, match-3, falling blocks | `genres/puzzle.md` | `puzzle` |
| Roguelike, tactics (turn by turn on a grid) | `genres/roguelike.md` | `puzzle` |
| Card games, solitaire, deckbuilders, board games | `genres/cards.md` | `cards` |
| Strategy, RTS, management, idle and clickers | `genres/strategy.md` | `cards` (for the pointer and ui) |
| Point-and-click, visual novel, hidden object | `genres/point-and-click.md` | `cards` |
| Racing, kart, time trial (2D top-down and 3D) | `genres/racing.md` | `racing` |
| 3D platformer and adventure | `reference/3d.md` | `3d` |
| First-person, third-person action, walking sim | `genres/first-person.md` | `3d` |
| Flight, space | `genres/flight.md` | `3d` |
| Rhythm | `genres/rhythm.md` | the nearest one |

A game can be more than one genre: a platformer with a shop, a racer with a story, a shmup with a boss fight. Read every guide it touches. For anything not in the table, start from the nearest template and genre, and build the rest with components and scripts.

Shared references, read when the game uses them:

- `reference/structure.md`: lives, checkpoints, prefabs, scenes, saving, the pause menu, items, locks, flags and dialogue, tilemaps, camera zones and tweens.
- `reference/physics.md`: arcade physics or Rapier, shapes, joints, forces and raycasts.
- `reference/3d.md`: 3D worlds, characters, meshes, lights, cameras, glTF models with animation, and colliders of any shape.
- `reference/scripts.md`: custom game logic in TypeScript, and the basic building blocks.
- `reference/looks.md`: art in SVG, effects and emitters, the game's own sounds and music, draw hooks, fonts and shaders.

## The loop

Repeat until the game does what the user asked:

1. **Edit** the scene JSON and scripts.
2. **Check**: `npx @ludra/cli check` validates every scene, prefab and script. Fix every error before doing anything else. Each diagnostic gives the JSON path and a `fix:` line. Apply it.
3. **Play**: `npx @ludra/cli play --inputs "<script>" --ascii`. Read the timeline (position, velocity, grounded per sample), the events and the ASCII map of the final frame. It also prints hits and deaths, waves, laps and finishes, note judgements and conversations when the game has them. `--scene scenes/level-2.scene.json` plays another scene, `--carry '{"items":{"key":1}}'` starts it with what the scene before left, and play follows `world.goto` into the next scene. `--watch player,lift,enemy` times moving things (with their script `state` as it changes, and the heading in 3D), `--events dead,win,door-open` lists only those events, `--every 0.1s` samples finer and `--columns 160` fits wide worlds.
4. **Look**: add `--screenshot 1s,end` (any times, or `end`) to `play` to render real frames as PNGs into `screenshots/`, then open them with your image-reading tool. The ASCII map shows layout; screenshots show what players see. Do this after every visual change. It needs Chrome, Edge or Chromium installed; if none is found, say so and rely on the ASCII map.
5. **Test**: encode each requirement in `tests/<name>.test.json` and run `npx @ludra/cli test`.
6. **Prove**: let the engine do the searching. Your tests prove the routes you thought of; these find the ones you didn't.
   - `npx @ludra/cli solve` searches for a way to win, proves it by replaying it and prints the route as a test. On a platformer it also shows how wide each jump's timing window is ("tight", 0.1 s or less, is hard for a person). On a grid puzzle it searches every arrangement exactly and gives the shortest solution and the dead ends. On a race it drives the best lap a good player can.
   - `npx @ludra/cli fuzz` plays hundreds of random sessions (keys, clicks, drags, grid moves, chart presses, flying) and reports script crashes, softlocks, death loops (dying again and again in one place: a spawn an enemy camps, a ledge that drops into spikes) and waves nothing can kill, each with the inputs that reproduce it, plus where players die. It says what it checked; when random play never wins, it says so: prove the win with `solve` or an autopilot.
   - Fix every crash, softlock and death loop. An unsolved level is a bug unless the user asked for one.
7. **Review**: `npx @ludra/cli review` lists what makes a game feel unfinished: untested mechanics, events nothing answers (a hit with no sound, a lap with no fanfare), buttons no test presses, waves no test clears, the default HUD, a flat backdrop, plain shapes, stock sounds. Fix every issue (✗) and consider the ideas (○). A game with review issues is not done, even if its tests pass.
8. **Hand off**: tell the user to run `npx @ludra/cli dev` to play it, and to mark moments while playing: `1` too hard, `2` boring, `3` confusing, `4` love this, `N` their own words. Every session is recorded in `recordings/`. `npx @ludra/cli studio` opens Ludra Studio, where they can watch you work and edit the scene alongside you.
9. **Listen**: after someone has played, read what they felt before changing anything.
   - `npx @ludra/cli feedback` lists marks, deaths, where players stopped and crashes, scene by scene, each with a command that shows it.
   - `npx @ludra/cli replay <recording> --take 2 --mark 1` draws a contact sheet around a marked moment. Look at it, then change the game there. Don't touch what was marked `love this`.
   - `npx @ludra/cli replay .` plays the newest recording again: `same`, `changed` (your edits changed this run) or `diverged` (something in a script isn't deterministic). Anything but `same` exits 1.
   - `npx @ludra/cli replay . --test` turns takes into tests in `tests/recordings.test.json`.
10. **Ship**: `npx @ludra/cli build` writes `build/index.html`, the whole game in one file, and `build/<name>-web.zip` for itch.io. It plays with a keyboard, a gamepad, the mouse or a touch screen. Before shipping, fix what `review`'s Shipping area lists.

## Input scripts

Comma-separated segments that run back to back: `action[+action]:duration`.

- Actions: `left right up down jump action`, plus `wait` for no input. On a keyboard, `jump` is Space or Z and `action` is X or Enter (arrows or WASD move); a gamepad's A and B, and on-screen buttons on touch. Name them that way in a game's instructions.
- Durations: `1s`, `250ms`, `30f` (frames at 60 fps). No duration = 0.1s tap.
- `jump` triggers only on a new press. Put `wait:0.1s` between two segments that press the same thing.
- **The pointer** (mouse, finger, pen), in world px: `click:x,y`, `press:x,y`, `move:x,y`, `release`, `drag:x1,y1>x2,y2:0.3s`. Add `screen:` for canvas px, as `ui` elements are laid out (`click:screen:480,300`). Held actions go first: `right+move:200,100:1s`. Run `npx @ludra/cli components pointer`.
- **Looking** (first and third person): `look:dx,dy` turns the view by degrees in one frame, `look:90,0:0.5s` spreads it over the segment, `up+look:45,0:1s` walks while turning.

Example: `"right:0.55s, right+jump:0.45s, right:0.45s, right+jump:0.45s"`

## Tests

```json
{
  "tests": [
    {
      "name": "the level can be completed",
      "inputs": "right:0.55s, right+jump:0.45s, right:0.45s",
      "duration": "3s",
      "assert": ["won == true", "deaths == 0", "coin-1.exists == false"]
    }
  ]
}
```

Assertions: `<subject> <op> <value> [at <time|end>]`, with op one of `< <= > >= == !=`.

- **The run:** `score`, `deaths`, `won`, `lost`, `lives`, `events.<name>` (how many times an event fired so far, built in or a script's own).
- **Entities:** `<id>.x|y|z|vx|vy|vz|rotation|rotationX|rotationY|grounded|exists`, `<id>.state.<key>`.
- **Story:** `items.<name>`, `flags.<name>` (`flags.met == null`: never set; `<id>.state.<key> == null` too).
- **Combat:** `health.<id>` (0 once gone), `alive.<team>`, `wave`.
- **Pointer and grid:** `pile.<name>` (cards in it), `selected` (a count), `moves`, `turn`.
- **Races and rhythm:** `race.<id>.lap|place|best|finished`, `notes.perfect|good|miss|combo|maxCombo|hit|total`.
- A test runs the entry scene unless it says `"scene": "scenes/level-2.scene.json"`. A test for a later scene starts with what the player brings: `"carry": { "items": { "key": 1 }, "flags": { "quest": "done" } }`.
- `at` defaults to `end`. The run lasts the input script plus 1s unless `duration` is set.

Write at least one test that wins the game the way a person would (`"won == true"`). A room the player only passes through is proven by `"events.goto >= 1"`. Ask `"deaths == 0"` only of games where the player can die. Scenes only tests play (a drill, a fixture) go in `ludra.json`'s `"testScenes": ["scenes/drill.scene.json"]`, so `review` doesn't hold them to being levels. If you cannot find inputs that win, run `solve`; if it can't either, the level is probably impossible. Fix the level, not the test.

### Finding winning inputs

Build them section by section: get past one obstacle, print the timeline to see where the player is and when, then extend the script. Everything is deterministic, so you can compute where a lift, an enemy or a bullet will be. To try several timings, loop in the shell and grep the events:

```bash
for w in 0.4s 0.5s 0.6s; do npx @ludra/cli play --inputs "<prefix>, wait:$w, right+jump:0.45s" | grep -E "stomp|die|win"; done
```

Prefer routes with some slack: if only one exact timing works, a person will find it frustrating. Widen the platform, slow the enemy or thin the bullets.

When a route is long or reactive (a breakout level, an arena, a race), run `solve` first. It says plainly when it can't play a kind of game (pointer aim, pointer-only, flight, grid turn games). Then write a small autopilot, outside the project:

```ts
// autopilot.mts: node autopilot.mts
import { openGame } from "@ludra/cli/game";   // loads ludra.json, the scene, scripts, prefabs and Rapier like the CLI

const game = await openGame("my-game");         // or openGame("my-game", "scenes/level-2.scene.json")
const world = game.world();
const segments: string[] = [];
let last = "", run = 0;
for (let f = 0; f < 60 * 60 && !world.won && !world.lost; f++) {
  const ball = world.get("ball")!.transform, paddle = world.get("paddle")!.transform;   // entities as data: transform, body, state...
  const key = ball.x < paddle.x - 8 ? "left" : ball.x > paddle.x + 8 ? "right" : "wait";
  world.step(new Set(key === "wait" ? [] : [key as "left" | "right"]));
  if (key === last) run++; else { if (run) segments.push(`${last}:${run}f`); last = key; run = 1; }
}
segments.push(`${last}:${run}f`);
console.log(world.won, segments.join(", "));
```

This one wins the `breakout` template. It picks the input each frame from the world state and prints the run as segments with frame counts (`"left:24f, wait:71f"`): paste that into a test. Run it with `npm i -D @ludra/cli` in the project (or from the Ludra repo with `node --conditions=ludra-dev`).

## Determinism

Game state changes only in the simulation: components, and scripts' `start`, `update`, `touch`, `click` and `drop` hooks. Use `world.random()` (seeded) instead of `Math.random()`, `world.time` instead of `Date`, `world.math.sin/cos/atan2` instead of `Math.sin/cos/atan2` (machines round those differently, and a replay drifts apart), and keep data in `self.state`, not in module variables. Draw, sound and render hooks only paint and play. That is what makes `solve`, `fuzz`, tests and replays prove the real game.
