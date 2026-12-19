# Shmups, bullet hell, twin-stick and run-and-gun

Start from `--template shmup`: a ship, enemy waves, a boss with a bullet pattern, and tests that win it. Run `npx @ludra/cli components shooter` and `npx @ludra/cli components waves` for every field.

## The parts

- **The ship**: `topdown` on a kinematic body (`"directions": "x"` for a fixed-axis shooter), `health` (`"max": 3`, `"invulnerable": 1.2` so a hit gives a moment to recover), and a `shooter`. A player fires while `action` is held.
- **Bullets** are prefabs (in `prefabs/` or the scene's `"prefabs"`) with `projectile` (`speed`, `life`, `pierce`, `bounce`, `homing`) and `damage` (`amount`, and `"to": ["enemy"]` or `["player"]`) on a small kinematic sensor body:
  ```json
  "bolt": { "components": {
    "body": { "type": "kinematic", "width": 4, "height": 14, "sensor": true },
    "projectile": { "speed": 720, "life": 1 },
    "damage": { "amount": 1, "to": ["enemy"] } } }
  ```
- **Aim**: `"aim": -90` (straight up), `"facing"` (where it moves), `"pointer"` (the mouse or a finger), `"stick"`, `"target"` (the nearest thing it can hurt; enemies aim at the player this way). With projectiles, `"lead": "auto"` (the default) shoots where a moving target will be, except at a player: turrets hit fast enemies, and enemy fire stays dodgeable. `"always"` leads the player too (a sniper), `"never"` doesn't lead.
- **Patterns**: `"pattern": { "count": 12, "spread": 360, "spin": 40 }` fires a ring that spirals. A fan is `"count": 5, "spread": 60`. Bullet hell is patterns layered on patterns.
- **Enemies**: `health` (with `score` for points and `drop` for a power-up), `damage` so ramming hurts, and a `shooter` with `range` or `delay`. They walk a `follow` path (`"path": [[240, 700]]` or a track's id), dive, or sit still.
- **Spawning from scripts**: `world.spawn({ prefab, components: { transform: { x, y } } })` makes any prefab, turrets that fire their own bullets included.
- **Waves**: the scene's `"waves"` list sends groups of enemies, each with `count`, `every`, a position or `from` an entity, an `area` to scatter in and a `path`. `"win": true` on the last wave (the boss) wins the level when it is cleared. Events `wave` and `waveclear`.
- **Teams**: `health.team` (players are `"player"`, everything else `"enemy"` by default). Damage never hurts its own team unless `to` names it.

## Variants

- **Vertical or horizontal shmup**: a narrow tall world (480 × 640) or a wide one, the ship clamped to it, enemies flowing in from the far side.
- **Twin-stick**: `topdown` with 8 directions, `"aim": "pointer"` (mouse) and `"trigger": "always"` or `action`. On a gamepad, aim with `"stick"`.
- **Run-and-gun**: a `platformer` with a `shooter` (`"aim": "facing"`), enemies with `health` on the ground, and `melee` for close range.
- **Arena survival**: endless waves (`"at"` times instead of one after another), enemies that `follow` with `"to": "player"`, and upgrades the player picks between waves (a `ui` button panel, `genres/strategy.md`).

## Numbers

- Player bullets fast (600 to 900 px/s), enemy bullets slow enough to read and dodge (120 to 220 px/s).
- The player's hitbox smaller than its sprite. Enemy bullets visible against every background.
- A wave every 10 to 20 seconds, a breather before the boss, a boss with phases. A phase is a script reading `self.health` and changing `self.shooter`: `self.shooter.pattern.count = 12`, `.spread`, `.spin`, `self.shooter.rate`, `self.shooter.projectile = "bigBolt"`. For two guns firing at once, give the boss extra cannon entities, each with its own `shooter` (the `shmup` template does this).

## What makes it good

- **Readable danger.** Bullets in one warning color, with a glow, on a calm background. Never hide a bullet behind an effect.
- **Every hit felt.** `hit`, `dead` and `shoot` need sound and feedback, and `review` says so: a flash on the hit enemy, sparks, a short shake, and a satisfying explosion on `dead`.
- **Power curve.** Drops that upgrade the gun: a script raising `self.shooter.rate` or `pattern.count` on `pickup`, or extra cannons (wing pods) that a script keeps next to the ship, each with its own `shooter`.

## Proof

- A test that holds fire and wins: `"won == true"`, `"events.waveclear == 3"`, `"alive.enemy == 0"`, `"health.ship >= 1"`.
- Wave enemies are named `wave<n>-<prefab>-<k>` (`wave1-drone-3`), or by a group's `"id"` (`"id": "boss"`; `"guard-1"`, `"guard-2"`... when `count` > 1): `"health.boss == 0"`, `"boss.exists == false"`.
- A test that doesn't fire and checks the ship takes hits and blinks: `"health.ship == 1"`, `"events.hit == 2"`.
- `fuzz` reports waves nothing can kill and how far random play gets. `review` asks for a test that clears each wave (`R_UNTESTED_WAVE`) and flags enemies nothing can hurt (`R_UNKILLABLE`).
