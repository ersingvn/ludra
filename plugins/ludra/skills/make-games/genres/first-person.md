# First-person, third-person action, walking sims

Start from `--template 3d` and read `reference/3d.md` first: worlds, meshes, lights, models and colliders. This guide adds looking around and shooting.

## The parts

- **Looking**: `"character": { "look": "pointer" }`. The mouse turns the view (pointer lock after a click; a finger drags on touch; the right stick on a gamepad), up/down walk forward and back where it faces, left/right strafe. `"look": "stick"` turns with left/right instead, for keyboard aiming. `pitchLimit`, `invertY`, `sensitivity`. The pitch is `character.pitch`.
- **The camera**: `"camera3d": { "mode": "firstPerson" }` looks from the character's eyes and tilts with the pitch. `"thirdPerson"` sits `distance` behind and `height` above where it faces and looks, and is pulled in front of walls so they never hide the player.
- **Tests look too**: `look:dx,dy` turns by degrees in one frame, `look:90,0:0.5s` over half a second, `up+look:45,0:1s` walks while turning.
- **Shooting**: a `shooter` with `"hitscan": true` is an instant ray (guns, lasers) that hurts the first thing with `health` on the line, up to `distance`; or projectiles that fly (rockets, arrows). Melee works in 3D too. Enemies with `health`, `chase` (metres and m/s in 3D) and their own `shooter` with `"aim": "target"`.
- **Hitscan and projectiles aim where the view looks** and leave from the eyes, so a crosshair in the middle of the screen is honest. The first-person camera hides the player's own mesh.
- **Interaction**: a script reads `self.look` on the player: `yaw` and `pitch` in degrees, `eye` (a point) and `dir` (a unit vector along the view). `world.raycast(self.look.eye, { x: eye.x + dir.x * 3, ... })` finds what the player looks at (a door, a switch, a note), and action uses it. Trigonometry in game logic is `world.math.sin/cos/atan2`, never `Math.sin`.

## Variants

- **FPS**: arenas, enemies, ammo and health pickups as `item`s, a crosshair and ammo count in `drawUI`, weapon models in a `render` hook attached to the camera.
- **Third-person action**: a character model with animations (`reference/3d.md`), a third-person camera, melee combos and dodges.
- **Walking sim**: no combat; atmosphere, light, sound, notes to read (dialogue on signs), a story told by the space.

## What makes it good

- **Smooth, responsive look.** Default sensitivity, no smoothing on the mouse, a clear crosshair.
- **Weapons with weight.** A recoil kick and a muzzle flash drawn in `render`, a hit marker and sound on `hit`, enemies that react.
- **Readable spaces.** Light leads the way, landmarks orient, and doors look like doors.

## Proof

- Tests that walk and look: `"player.z < -10"`, `"events.hit >= 3"`, `"alive.enemy == 0"`, `"won == true"`.
- `solve` can't aim and says so: write tests that turn with `look:dx,dy` (a bearing is plain trigonometry from the positions), or an autopilot (SKILL.md, "Finding winning inputs") for a long fight.
