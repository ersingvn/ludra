# Testing a game

A Ludra game is proven, not eyeballed. The engine is deterministic: the same inputs give the same game on every machine, so a test is just inputs and what must be true afterwards. Every input and assertion on this page is parsed by a test in this repo.

## Test files

`tests/*.test.json` holds a list of tests:

```json
{
  "tests": [
    {
      "name": "jump to the spark, the door opens, run to the goal",
      "inputs": "right:0.55s, jump:0.3s&right:0.3s, right:3s",
      "assert": ["score == 1", "door.state.open == true", "won == true"]
    },
    {
      "name": "level 2 starts with the key from level 1",
      "scene": "scenes/level-2.scene.json",
      "carry": { "items": { "key": 1 } },
      "duration": "5s",
      "assert": ["items.key == 1", "deaths == 0"]
    }
  ]
}
```

- `inputs`: what the player does (below). Leave it out for a test where nobody touches anything.
- `duration`: how long to run; by default the inputs plus a second.
- `scene`: which scene (by default the entry scene); `carry`: what the run starts with from a scene before.
- `assert`: what must be true, checked at the end unless an assertion says `at`.

Run them with `npx @ludra/cli test`. Scenes only tests play (a drill, a fixture) are listed in `ludra.json` as `"testScenes": ["scenes/drill.scene.json"]`, so `review` doesn't hold them to being levels.

## Inputs

Actions held for a time, one segment after another. The actions are `left`, `right`, `up`, `down`, `jump`, `action`, and `wait` for nothing. Times are `s` or frames (`f`, 60 a second); a segment without one is a 0.1 s tap.

```inputs
right:1s
right:1s, jump:0.4s, wait:0.5s, left+jump:0.3s
right:0.55s, jump:0.3s&right:0.3s, right:3s
right:10f, jump, wait:6f, jump
```

`+` holds two actions together; `&` runs two segments side by side. A jump fires when it is newly pressed, so two jumps in a row need a `wait` between them.

The pointer (mouse, finger or pen), in world pixels, or screen pixels for `ui` elements:

```inputs
click:200,120
click:screen:480,500
drag:100,100>300,100:0.5s
press:10,20, wait:1s, release
right+move:200,100:1s
```

Mouse look in first- and third-person games turns the view by degrees: `look:dx,dy`.

```inputs
look:90,0:0.5s
up+look:1.5,0:1s
```

## Assertions

`<subject> <operator> <value>`, optionally `at <time>`. Operators: `==`, `!=`, `<`, `<=`, `>`, `>=`. Values: numbers, `true`/`false`, `"quoted strings"`.

The world and its events:

```assertions
won == true
deaths == 0
score >= 3
lives == 2
events.jump == 1 at end
events.door-open == 1
items.key >= 1
flags.helped == true
flags.betrayed == null
```

Entities, by id, and what scripts keep in `state`:

```assertions
player.x > 400
player.grounded == true at 1s
coin1.exists == false
door.state.open == true
boss.state.phase == "angry"
```

Combat, cards, grids, races and rhythm:

```assertions
health.ship >= 1
alive.enemy == 0
wave == 3
pile.hand == 5
selected == 2
moves == 8
turn == 4
race.player.place == 1
race.player.best < 32
notes.miss == 0
notes.perfect >= 30
```

## The tools that find the inputs for you

- `npx @ludra/cli solve` searches for a win and prints the route as a test. For grid puzzles it searches every arrangement exactly; for races it drives the track.
- `npx @ludra/cli fuzz` plays hundreds of random sessions: crashes, softlocks, death loops, where players die.
- When neither can play your game (pointer aim, flight), an autopilot steers from the world state each frame and prints the inputs: `openGame` from `@ludra/cli/game` loads the game the way the CLI does (the `make-games` skill has the recipe).
- `npx @ludra/cli review` checks the tests themselves: mechanics no test uses, jumps that need frame-perfect timing, buttons nobody presses, waves nobody clears.
- `npx @ludra/cli replay --test` turns a person's recorded play (from `ludra dev`) into tests.
