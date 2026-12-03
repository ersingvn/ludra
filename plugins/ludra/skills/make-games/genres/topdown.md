# Top-down adventures, zelda-likes, stealth, dungeon crawlers

Start from `--template topdown`: the hero walks through a maze seen from above, with no gravity.

## The parts

- **The world**: `"world": { "gravity": 0 }`. Walls are `static` bodies or tilemap tiles. A floor is an entity with only a tiled `sprite` on `layer` -1, sized to the world.
- **The hero**: `topdown` (`speed`, `directions`: `"8"` by default, `"4"` for grid-feeling movement) on a `dynamic` body. `clampToWorld` (on by default) keeps it on screen. `"right+up:0.5s"` walks diagonally in tests.
- **Enemies that wander**: `patrol` + `hazard` on kinematic sensors, on either axis. Make them cross the hero's path, so getting past them takes timing.
- **Enemies that think**: `"chase": { "speed": 110, "sight": 220, "memory": 2 }` on a dynamic or kinematic body. It waits (or patrols, with a `patrol`), **spots** the hero when no wall is in between, hunts it **around walls**, searches where it last saw it for `memory` seconds, then **gives up** and walks home. Add `hazard` and a sensor body for a deadly touch, or `health` and `damage` for a fight. It fires `spot` and `giveup`. When the hero dies, hunters give up and go home, and for `world.respawnGrace` seconds (1) after a respawn enemies spare the hero, which blinks (`self.grace` reads what is left): an enemy camping the start can't kill it twice. Spikes and lava still kill.
- **Story**: items, locks, flags and dialogue with NPCs and signs are in `reference/structure.md`.
- **A sword and hearts** (zelda-like): `health` on the hero (`"max": 6`, `"invulnerable": 0.8`), `melee` on the hero for the sword (it swings on `action`), and `health` + `damage` on enemies. See `genres/brawler.md` for melee timing.

## Variants

- **Stealth**: guards with `chase` and `patrol`, and walls that break their line of sight: the walls *are* the level design. `seeThroughWalls: true` is a nose or a radar, and `target` can be any entity (a dog chasing a thrown bone). Being seen must be loud: give `spot` a sting sound and a "!" flash. A test for the stealth route asserts `"events.spot == 0"`.
- **Dungeon crawler**: rooms in a tilemap, `cameraZone` rooms, keys and locked doors, chests as `item`s, and `world.findPath(self, to, { size })` for anything a script steers (a companion, a fleeing thief). For step-by-step movement and turns, see `genres/roguelike.md` instead.

## What makes it good

- **Something to find in every corner.** Pickups, secrets and NPCs reward exploring. Make paths branch and loop back.
- **Readable threats.** Enemies are a warning color, and their sight or patrol is visible (a cone, footprints, a light).
- **Escape routes.** A chaser that can't be shaken is unfair. Leave loops around pillars and doors to close behind you.

## Proof

- A test that wins, walking the intended route, plus tests for each NPC conversation and lock.
- `"events.spot >= 1"` where the hero is meant to be seen, `"hunter.x"` to check where a chaser ended up.
- `fuzz` finds corners the hero gets stuck in, and `review` flags a silent `spot`, `talk` or `pickup`.
