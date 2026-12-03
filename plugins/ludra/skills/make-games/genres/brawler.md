# Beat-'em-ups, hack-and-slash, arena survival

Start from `--template topdown` (a brawl seen from above or at an angle) or `--template platformer` (a side-view brawler). Read `genres/shooter.md` for health, damage, teams and waves; this guide adds close combat.

## The parts

- **The fighter**: `health` (`"invulnerable": 0.6`) and `melee`. A player swings when it presses `action` (presses during a swing are buffered). Run `npx @ludra/cli components melee`.
- **A swing has three beats**: `windup` (anticipation, 0.05 to 0.15 s), `active` (the strike box hurts, 0.08 to 0.15 s), `recovery` (the opening, 0.15 to 0.35 s). The strike box is `width` × `height`, `reach` ahead of the fighter's facing. `knockback` pushes the target away for a moment its controls can't override.
- **Enemies**: `health`, a `melee` that swings when the player is in reach, and `chase` to come for the player. Give each type a different reach and timing, so the player reads them apart.
- **Waves** lock the player in: a `cameraZone` in `"room"` mode around the arena, and scene `"waves"` (one after another, or `"at"` times). The last wave can `"win": true`.
- **Wind-ups are readable from scripts**: `self.melee.phase` is `"ready"`, `"windup"`, `"active"` or `"recovery"` and `timer` the seconds left in it, so a draw hook can grow a red ring through an enemy's wind-up. A script can retune the swing (`damage`, `reach`, `windup`...).
- **Combos and specials** are scripts: count presses in `self.state` and switch the melee's damage or reach, or `world.damage(e, n, { knockback })` for a special that hits everything around.

## Variants

- **Hack-and-slash** in a dungeon: the topdown hero with a sword, enemies with `drop` (hearts, coins), and locked rooms that open on `waveclear`.
- **Arena survival** (vampire-like): automatic attacks (`"trigger": "always"` on a `melee` or `shooter`), hundreds of weak enemies from `spawner`s with `max`, `follow` `"to": "player"`, experience as `item`s, and a level-up choice between waves.

## What makes it good

- **Impact.** On `hit`: a white flash on the target and a held hit pose for a few frames (a draw hook reads `ctx.recent("hit", 0.08)`), a sound, sparks, a small shake and knockback. This is most of what makes a hit feel heavy.
- **Readable wind-ups.** Enemies telegraph their attacks: a flash, a pose, a sound during `windup`. The player should always have time to react.
- **Crowd control.** Never more attackers at once than the player can read. Stagger them.

## Proof

- A test that fights through every wave: `"events.waveclear == 3"`, `"won == true"`, `"health.player >= 1"`.
- A test that stands still and checks enemies do come and hurt: `"events.hit >= 1"`.
- `review` flags silent hits and untested waves.
- Wave enemies are named `wave<n>-<prefab>-<k>`, or by a group's `"id"` (`"id": "oni"`), so a test can assert on the boss: `"health.oni == 0"`.
- A respawned player has `world.respawnGrace` seconds (1) when enemies spare it; `fuzz` calls dying again and again in one place a death loop and fails.
