# Scripts: custom game logic

When no built-in component does what the user wants (an enemy that chases, a door that needs a key, a timer, shooting, a boss with phases, a switch, a jump pad), write a script. Prefer built-ins when they fit; they are already tested.

1. Run `npx @ludra/cli components script` for the full API. It is generated from the engine.
2. Write `scripts/<name>.ts`:

   ```ts
   import type { Script } from "@ludra/core";

   /** Runs toward the player once they come within params.range px. */
   export default {
     update({ self, world, params }) {
       const player = world.player();
       const distance = player ? player.x - self.x : Infinity;
       self.state.chasing = Math.abs(distance) < (params.range as number);
       self.vx = self.state.chasing ? Math.sign(distance) * (params.speed as number) : 0;
     },
   } satisfies Script;
   ```

3. Attach it: `"script": { "src": "scripts/chase.ts", "params": { "speed": 70, "range": 220 } }`. Give scripted movers a body (`kinematic` for things that move on their own).
4. Run `check`: it loads every script and reports syntax errors with the line and a caret, forbidden imports, and misspelled hooks.
5. Prove the behavior in tests. Scripts expose what they do through `self.state` and `world.emit`:
   - `"chaser.state.chasing == true"`, `"boss.state.phase == \"angry\""`
   - `"events.door-open == 1"` for `world.emit("door-open")`
   - plus everything else: `won`, `deaths`, `<id>.exists`, positions.

Rules:
- Only `import type` is allowed. Put helpers in the same file.
- Use `world.random()` (seeded) instead of `Math.random()`, `world.time` instead of `Date`, and `world.math` for trigonometry, so tests stay deterministic.
- Keep data in `self.state` (or another entity's `state`, e.g. `player.state.hasKey`), not in module variables: module variables are shared by every entity using the script and survive restarts.
- `touch` fires once when touching starts, including solids that only touch. For "while touching", use `self.touches(other)` in `update`.
- `click` runs when the pointer clicks the entity, `drop(ctx, { on, pile, from })` when a dragged entity is let go (already moved: put it back to refuse the move).
- A script can read and change its entity's components where it says so (`components script` lists each):
  - `self.shooter` (rate, pattern, projectile, aim, lead: boss phases, power-ups), `self.melee` (`phase` and `timer` of a swing: draw the wind-up; damage, reach written), `self.gridMove` (`col`, `row`; kind, ai, attack written), `self.flight` (`now`, the speed; tuning written), `self.vehicle` (speed and drift read, tuning written), `self.clickable` (`enabled`, drag, snap, select), `self.card`, `self.ui`.
  - Read only: `self.team` (its health team), `self.grace` (respawn grace left), `self.look` (`yaw`, `pitch`, `eye`, `dir`: where a first-person player or a plane looks), `self.track` (a track's points, width, gates).
  - Another entity's are the same: `world.get("boss").melee.phase`.
- React to what happened in `update` with `ctx.events`: every game event since this entity's last update (`bump` with `data.other`, `hit`, `dead`, `command` with `data.ids`, your own `emit`s), oldest first: `for (const e of ctx.events) if (e.name === "bump" && e.entity === self.id) ...`.
- Trigonometry in game logic is `world.math.sin`, `cos`, `atan2`, `atan`, `asin` (radians), never `Math.sin` and friends: those round differently per machine and replays drift. Draw and sound hooks may use `Math`.
- Custom event names can drive `effects` too: `"effects": { "door-open": { "sound": "explosion", "shake": 6 } }`.
- Scripts in `scripts/` load even if nothing uses them, so `world.spawn({ components: { ..., script: { src: "scripts/bullet.ts" } } })` works.
- A script error names the file, entity, hook and frame. Fix the script and rerun.

See `examples/key-quest` in the Ludra repo for a jump pad, a key, a locked door, a chasing enemy and a time limit, all with tests.

## Gameplay building blocks

- **Hazard** (spikes, lava): sensor body + `hazard`. Touching it kills the player, who respawns at its start position. Collected items stay collected.
- **Enemy**: kinematic sensor body + `patrol` + `hazard`. Add `"stompable": true` so landing on it from above destroys it and bounces the player.
- **Moving platform**: kinematic solid body + `patrol`. It carries players standing on it. `patrol` runs from the start position to `distance` px along +x (or +y) and back.
- **Pit**: a gap in the ground. Falling more than 100px below the world kills the player.
- **Goal**: sensor body + `goal`. Use `requireScore` to make collecting things mandatory. `ludra check` errors if the scene cannot offer enough points.
- Make the world wider than the window (for example `"width": 1920`) and the camera scrolls with the player.
