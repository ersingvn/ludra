# Platformers, metroidvanias, auto-runners, one-button games

Start from `--template platformer`. The player has a `platformer` component and a `dynamic` body, and gravity pulls everything down.

## The parts

- **Player**: `platformer` (`speed`, `jumpSpeed`, `coyoteTime`, `jumpBuffer`, `variableJump`) on a `dynamic` body. Holding jump longer jumps higher, until the apex.
- **Ground and walls**: `static` bodies, or a `tilemap` (see `reference/structure.md`). Add static walls just outside the world edges so the player can't leave.
- **Hazards** (spikes, lava): a sensor body with `hazard`. Touching one kills the player, who respawns at the last checkpoint or at the start.
- **Enemies**: a kinematic sensor body with `patrol` and `hazard`. Add `"stompable": true` so landing on one destroys it and bounces the player. `chase` makes one hunt the player along the ground, stopping at ledges.
- **Moving platforms**: a kinematic solid body with `patrol`, or a `tween` that pauses at each end. Both carry riders.
- **Pickups and the exit**: `collectible` (score) on sensors, and a sensor `goal`. `"requireScore"` or `"requires": { "key": 1 }` makes collecting mandatory.
- **Pits**: a gap in the ground. Falling more than 100 px below the world kills.
- **Structure**: lives, checkpoints, prefabs and more levels are in `reference/structure.md`. The blocks (`npx @ludra/cli blocks`) have jump pads, falling platforms, keys and doors, turrets and teleporters.

## Numbers

- Coordinates are entity centers in px, +y is down. The world defaults to 960 × 540. Make it wider (`"width": 3840`) and the camera scrolls with the player.
- An entity resting on a surface has `y = surfaceTop - height / 2`.
- Jump height = `jumpSpeed² / (2 · gravity)`. The defaults (680, 1800) give about 128 px, so keep rises at or below about 100 px.
- Reach of a full running jump ≈ `speed · 2 · jumpSpeed / gravity`, about 180 px with the defaults. Design gaps at 60 to 80% of it, and save the long ones for a twist.
- Collectibles, hazards and goals need `"sensor": true`. Players need a `dynamic` body, patrols a `kinematic` one.

## Variants

- **Metroidvania**: rooms joined by `cameraZone`s in `"room"` mode, `item`s that open `lock`s and gate the map, checkpoints that save, and combat: `health` on the player (hearts on the HUD), `melee` or a `shooter` for a weapon, `health` on enemies (`genres/brawler.md`, `genres/shooter.md`). Read `reference/structure.md`.
- **Auto-runner**: the level slides past the player. A script sets the player's `vx` every frame in `update` (the platformer component keeps steering it, so keep the speed in the script), and the player only jumps. Spawn obstacles ahead with a `spawner` or a script. Speed up over time and keep jumps readable at the top speed.
- **One-button**: one action does everything (jump, or flip gravity, or dash). Use `jump` for it, so keyboard, gamepad and touch all work.

## What makes it good

- **Teach, test, twist.** Show each mechanic safely, then make the player use it, then combine it with something else. Read `DESIGN.md`.
- **Fair jumps.** `npx @ludra/cli solve` measures every press: a window of 0.1 s or less is "tight". Keep tight jumps rare and deliberate.
- **Feel.** Dust on jump and land, squash on landing, a sound and a burst on every pickup, a shake on death. Coyote time and jump buffering are on by default: leave them on.
- **Rhythm of the level.** Alternate tension and rest. Put checkpoints before hard parts, where the player naturally stands.

## Proof

- A test that wins with `"deaths == 0"`, and `solve` to find the timing windows.
- `fuzz` for softlocks (a ledge the player gets onto but never off).
- Assertions like `"player.grounded == true"`, `"slime-2.exists == false"` (stomped), `"lives == 3"`.
