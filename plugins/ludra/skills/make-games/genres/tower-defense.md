# Tower defense

Start from `--template topdown`, then add the pointer (`genres/cards.md` covers `clickable` and `ui`) and combat (`genres/shooter.md`).

## The parts

- **The path**: a `track` with `"laps": 0` is a plain path (`"points": [[0, 300], [400, 300], [400, 100], [960, 100]]`, `"loop": false`). Draw the road along it.
- **Creeps** walk it: a prefab with `health` (`score` for gold, `team` "enemy"), a kinematic sensor body and `"follow": { "path": "lane", "speed": 60, "end": "remove" }`. A creep that reaches the end is removed and fires `arrive`.
- **Waves** send them: scene `"waves"` whose groups have `"path": "lane"`. Each wave stronger or faster, with a breather between.
- **The base**: an entity at the path's end with a body, `"health": { "max": 20, "team": "base", "lose": true }` (the game is over when it dies). Creeps carry `"damage": { "amount": 1, "to": ["base"], "once": true }`, so each one that gets through costs a life.
- **Towers**: a `shooter` with `"aim": "target"`, a `range` and `"target": "enemy"`, and a projectile prefab with `damage`. Towers lead moving creeps by themselves (`lead`, "auto"), so fast creeps get hit; a tower's script can upgrade it through `self.shooter` (`rate`, `range`, `projectile`). Different towers: fast and weak, slow and piercing (`pierce`), homing (`homing`), or anything a script can do on its own.
- **Building**: a `ui` panel of tower buttons with costs, and build spots as `clickable` entities. A click on a spot with enough gold spawns the tower there (`world.spawn({ prefab, components: { transform } })`) and takes gold (`world.items.take("gold", 50)` or the score). Gold comes from `health.score` or `item` drops.

## What makes it good

- **Choices, not a correct answer.** Each tower is good against something. Mixed waves (fast, armored, many) make the player plan.
- **Readable state.** Range circles while placing, health bars on creeps (a draw hook), gold and lives always on screen.
- **Speed control.** A button to send the next wave early (for bonus gold).

## Proof

- A test that places towers by clicks and wins every wave: `"won == true"`, `"health.base >= 1"`, `"events.waveclear == 5"`.
- A test with no towers that loses: `"lost == true"`, so you know the waves are a threat.
- `review` asks for a test that clears each wave and one that clicks each button.
- Wave creeps are named `wave<n>-<prefab>-<k>` (`wave2-runner-3`), or by a group's `"id"` (`"id": "queen"`, or `guard-1`, `guard-2`... when `count` > 1), so tests can assert on one: `"health.queen == 0"`.
- `fuzz` plays tower defense with random builds and says what the clicks did.
