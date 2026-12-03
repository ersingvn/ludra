# Racing, karts, time trials (2D top-down and 3D)

Start from `--template racing`: a top-down circuit, a car you drive, two opponents, laps and tests. Run `npx @ludra/cli components vehicle`, `track` and `driver`.

## The parts

- **The car**: `vehicle` on a dynamic body. Up = gas, down = brake then reverse, left/right = steer, action = drift (hold it through a corner; a long drift gives a short boost when it ends), jump = boost (`boosts` of them, -1 = unlimited). Tune `maxSpeed`, `accel`, `turn`, `grip` (1 = on rails, 0.1 = a loose rally car) and `drift`. `autoGas` for one-button and touch racers.
  - 2D: a top-down car. Its heading is `transform.rotation` (0 faces right), so draw the sprite facing right.
  - 3D: Rapier's raycast vehicle under a dynamic box, with `wheelRadius`, `suspension` and `stiffness`; heading is `rotationY` in degrees (0 faces -z, 90 faces -x); speeds in m/s. The defaults drive well: start from them. A car left on its roof or side rights itself after `selfRight` seconds (1).
- **The track**: `track` with `points` in driving order. Point 0 is the start and finish line, every `every`-th point a gate the car must cross within `width` / 2 of it. `laps`, `"loop": false` for a sprint, `countdown`, and `winPlace` (finish in this place or better to win; worse is game over). Off the road (beyond half the width) the car's top speed drops to `offroad` × `maxSpeed`. Draw the road along the points.
- **Opponents**: a `vehicle` with a `driver`: it aims at the road ahead, slows for corners, `skill` 0..1, and `rubberBand` keeps races close (faster when far behind the player, slower ahead).
- **Events**: `gate`, `lap` (`lapTime`, `best`), `finish` (`place`, `raceTime`), `boost`. Scripts read `world.race`: `laps`, `countdown`, and `racers` (best place first) with `id`, `lap`, `place`, `best`, `finished`, `laps` (each lap's time) and `next` (the index into the track's points of the gate it must pass next: highlight it, point an arrow at it).
- **The camera** follows the player's car in 2D; in 3D use `camera3d` `"thirdPerson"` behind it.

## 3D racing

- Lay the track as `points` of `[x, y, z]` in metres on the ground; a `mesh` road (or a `render` hook building a ribbon along the points) is the looks, a static ground body underneath is what the wheels touch.
- Give the car a `mesh` (a glTF kart, or boxes and cylinders) and the player a `camera3d` `"thirdPerson"` behind it. `countdown` holds every car on the grid until the lights go out.
- Drivers that miss a gate turn back and drive through it, so a 3D race always finishes; walls along the edges keep them on the road.
- Items on karts are scripts: an `item` sensor box sets `self.state.item`, and the action key (or a pickup) fires it by spawning a prefab or tuning `self.vehicle`.

## Variants

- **Kart**: drift boosts, item boxes (`item` sensors on the track) and items used with a script, bumpers between cars, short colorful tracks.
- **Time trial**: no opponents, a ghost of the best lap drawn from a recording or a script's stored positions, and medals by lap time.
- **Traffic and endless roads**: a `spawner` with a `path` along the road sends cars that `follow` it.

## Numbers

- A lap of 15 to 30 seconds, 3 laps: `solve` drives every frame of the race, so long races take minutes (give it `--time 10m`). Gates close enough together that a shortcut across the infield misses one.
- Smooth tracks race well: square hairpins make drivers run wide (`review` says so).
- Opponent `skill` 0.7 to 0.9 with `rubberBand` 0.1 to 0.2 for a close race. Keep drivers' `maxSpeed` at or below the player's: rubber-banding on faster cars makes races unwinnable.
- Scripts read `self.vehicle` (`speed`, `drifting`, `driftTime`, `boostLeft`, `offTrack`) and tune it (`maxSpeed`, `accel`, `turn`, `grip`, `boostsLeft`...: a mushroom, an oil slick); a track's points, width and gates are `world.get("<the track's id>").track` (`self.track` on the track's own script): draw the road from them, never from a copy.
- `effects` for `lap`, `boost` and `finish` fire for every racer. Feedback meant for the player goes in a hook that checks the event's entity.

## What makes it good

- **Speed you feel.** Screen shake at top speed, speed lines, a rising engine tone (a `sound` hook reading the car's speed), skid marks while drifting.
- **Drifting with a reward.** The mini-turbo after a long drift is the skill ceiling: make it worth chasing.
- **Readable track.** Kerbs and arrows before corners, the next gate highlighted, positions and lap on the HUD.

## Proof

- `npx @ludra/cli solve` drives the race with a search along the track and prints the lap times a good player reaches, the route as inputs and as a test. If it can't win, the opponents are faster than the best line.
- `review`'s fairness check nudges each press by a frame and replays, which a drifting route can't survive: make the first winning test a clean gas-and-steer line, and keep `solve`'s route as a second test.
- Tests: `"race.player.finished == true"`, `"race.player.place == 1"`, `"race.player.best < 32"`, `"won == true"`.
- `review` runs the race with nobody at the player's wheel and flags a track no opponent finishes, drivers that get stuck, and a race no test wins. `lap`, `finish` and `boost` need feedback.
