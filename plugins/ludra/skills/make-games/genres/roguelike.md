# Roguelikes and tactics: turn by turn on a grid

Start from `--template puzzle` for the grid, and read `genres/puzzle.md` first. Combat parts are in `genres/shooter.md` and `genres/brawler.md`.

## The parts

- **Turns**: `"turns": { "steps": 1, "wait": "action" }` at scene level. The player's move ends its turn, then every `gridMove` with `ai` takes `steps` steps. `wait` is a key that passes the turn. Scripts read `world.turn` and call `world.endTurn()`; the `turn` event fires each turn.
- **Monsters**: `gridMove` with `"ai": "chase"` (walks the shortest way to the player and `bump`s it when next to it), `"flee"` or `"wander"` (seeded). A script on the monster turns a bump into an attack (`world.damage`).
- **The hero**: `"gridMove": { "player": true }` and `health`. Bumping into a monster is an attack: listen for it in the hero's script by checking what is in the next cell (`world.grid.at(col, row)`).
- **Dungeons**: generate them in a script with `world.random()` (seeded, so a seed is a level you can test) and place walls, monsters and loot with `world.grid.place` and `world.spawn`. Or write each floor as a tilemap.
- **Loot and doors**: `item`s, `lock`s and the inventory, from `reference/structure.md`.

## Variants

- **Tactics**: the player selects a unit (`clickable` `"select": true`), clicks a cell to move it (`command` event; `world.grid.move` or `place`), then attacks; enemies take their turn in a script. Show movement range and attack range on the grid.
- **Roguelite runs**: a seed per run, permanent upgrades in `world.flags` (saved with the player's progress), and a death that starts a new run.

## What makes it good

- **Every turn a decision.** Monsters with different moves (fast, ranged, splitting) make positioning matter.
- **Information.** Show what a monster will do next turn, health numbers, and a log of what just happened.
- **Fair randomness.** Seeds make levels reproducible; never generate a level the player can't finish (prove it in a test with that seed).

## Proof

- Tests that play a fixed seed: `"turn >= 10"`, `"health.hero >= 1"`, `"alive.enemy == 0"`, `"events.bump == 2"`.
- `fuzz` plays random moves for crashes and dead ends.
