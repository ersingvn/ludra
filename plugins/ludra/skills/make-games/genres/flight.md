# Flight and space

Start from `--template 3d` and read `reference/3d.md`. Run `npx @ludra/cli components flight`.

## The parts

- **`flight`** on a dynamic body in a 3D world.
  - `"mode": "plane"`: up/down pitch the nose (`invertY` for a stick pulled back), left/right roll, and the bank turns it. Jump speeds up and action slows down; climbing costs speed and diving gains it, never below `minSpeed`. Let go and it levels its wings.
  - `"mode": "ship"`: turns flat (space, hovercraft).
  - `speed` (cruise), `minSpeed`, `maxSpeed`, `accel`, `pitchRate`, `rollRate`, `yawRate`. With `crash` (on by default), flying into something solid kills it.
- **Scripts** read `self.flight.now` (the forward speed this frame: warn of a stall as it nears `minSpeed`) and `self.look` (`yaw`, `pitch`, `eye`, `dir`: where the nose points, for a gun or a target lock), and tune `speed`, `maxSpeed`, `pitchRate`... (a boost ring, damage).
- **The camera**: `camera3d` `"thirdPerson"` behind the craft, or `"firstPerson"` for a cockpit. The mouse and right stick steer too.
- **Goals**: rings to fly through (sensor `checkpoint`s or a script counting touches), a `track` in 3D for air races, targets with `health` and a `shooter` on the craft for dogfights.

## What makes it good

- **A sense of speed and scale.** Clouds, terrain and objects passing close; fog for depth; wind sound that rises with speed.
- **Forgiving controls.** Auto-levelling, generous rings, a stall that warns before it happens.
- **A horizon.** A sky and ground you can always read, so the player knows which way is up.

## Proof

- Tests that fly a route: inputs that pitch and roll for set times, then `"events.checkpoint >= 3"` or `"won == true"`.
- `solve` doesn't fly and says so; `fuzz` flies at random for crashes. Build routes section by section with `play --watch` and the timeline, or write an autopilot that steers toward the next ring (SKILL.md, "Finding winning inputs").
