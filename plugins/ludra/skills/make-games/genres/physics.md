# Physics puzzles, stacking, destruction, contraptions

Start from `--template physics`: a working Rapier level with a crate pushed to climb a cliff, a rope bridge of jointed planks and a spiked pendulum, each with tests. Read `reference/physics.md` first: it has every shape, joint and force.

## The parts

- `"world": { "physics": "rapier" }`. Bodies rotate, roll, stack and topple, and the simulation is still deterministic on every machine.
- **Shapes**: `box`, `circle`, `capsule`, `polygon` (wedges, rocks), `polyline` (hills).
- **Joints**: hinges for doors, wheels, seesaws and pendulums, sliders for pistons, welds for compound objects, ropes and springs.
- **Forces from scripts**: `self.applyImpulse` for a kick, `self.applyForce` for thrusters and wind, `world.raycast` for lasers and line of sight.
- **The player** walks up slopes, steps onto ledges, pushes crates and rides moving platforms, with the same jump as arcade physics. Ground is only what is under it and no steeper than `maxSlope`, so it can't climb the side of a crate or pillar it pushes. It presses down on what it stands on with `weight` (1 = its own weight; `platformer.weight`, `character.weight` in 3D): a seesaw tips under it, a scale sinks.

## Variants

- **Stack and topple** (an Angry-Birds-like): a launcher (a script that applies an impulse from a drag: `world.pointer` gives where the drag ends, see `genres/cards.md` for the pointer), structures of boxes and planks, and targets with `health` that a hard enough hit hurts. Read the impact in `touch` from the bodies' velocities.
- **Contraptions**: the player places parts (ramps, fans, springs) with the pointer, then presses Go and watches. Placement uses `clickable` with `"drag": true` and `snap`.
- **Vehicles of joints**: a chassis with two wheels on motorized `revolute` joints. For a car that drives like a car, use `vehicle` instead (`genres/racing.md`).

## What makes it good

- **Physics is the game.** If a puzzle has one exact solution, it is a guessing game. Make it work with sloppy solutions and reward clever ones.
- **Stable at rest.** Tall thin stacks topple on their own. Prove every level stands still for 2 seconds with no input.
- **Weight you can feel.** A thud sound scaled by impact speed, dust where things land, a shake when something heavy falls.

## Proof

- A no-input test where everything still stands after 2 s (`"crate-top.y < 400"`).
- Positions are fractional: assert ranges, not exact values.
- `play --watch crate,ball --every 0.1s` adds a rotation column; `--screenshot 1s --debug` draws every collider and joint.
