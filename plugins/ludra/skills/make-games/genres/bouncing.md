# Breakout, Pong, pinball and other bouncing balls

Start from `--template breakout`: a paddle, a ball and bricks, with every game rule in scripts and everything drawn in code.

## The parts

- **Bounce**: `body.bounce` is how much speed a dynamic body keeps when it hits a solid: `1` reflects it perfectly, `0.5` loses half on each hit, `0` (the default) stops it. Each hit fires `bounce`, good for a `blip`.
- **The ball**: `dynamic`, `"bounce": 1`, `"gravityScale": 0`. Keep its speed constant in a script, and never let it travel almost horizontally (clamp the angle).
- **The paddle**: `kinematic` with `topdown` and `"directions": "x"`. Player-steered kinematic bodies stop at walls and the ball rebounds off them. Aim the ball in the paddle's `touch` script by where it hit: the edge sends it wide.
- **Bricks**: `static` bodies with a script that scores and destroys itself on `touch`. Leave the bottom of the world open and treat a lost ball as a death (`world.kill(paddle)`).

## Variants

- **Pong**: two paddles (`"directions": "y"`), the second one steered by a script that follows the ball with a reaction delay and a top speed, so it can be beaten.
- **Pinball**: Rapier physics (`reference/physics.md`). Flippers are `revolute` joints with a motor driven by a script on `left`/`right`, bumpers are springy bodies or `spring` joints, the ball is a `circle` with `bullet: true` so it never passes through thin walls.
- **Bouncy platformers**: with gravity on and `bounce` below 1 you get rubber enemies, grenades and bouncing balls.

## What makes it good

- **Control over the angle.** Where the ball hits the paddle decides where it goes. This is the whole skill of the game.
- **Speed that builds.** Faster after each brick row or each rally, with a cap.
- **Juice on every hit.** A sound pitched by what it hit, a flash, particles, a small shake on bricks. `review` flags silent bounces.

## Proof

- An autopilot that steers the paddle under the ball proves a level can be cleared (see "Finding winning inputs" in `SKILL.md`). Paste its inputs into a test that asserts `"won == true"`.
- Assert the ball never stalls: `"ball.vy != 0"` at several times.
