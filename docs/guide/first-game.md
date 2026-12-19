# Your first game, file by file

A one-screen platformer: collect the spark, the door opens, reach the goal. Five small files, every one shown whole. A test in this repo builds this exact project from this page and runs `check` and `test` on it, so what you read here works.

Usually you start from a template (`npx @ludra/cli new my-game --template platformer`) and an agent with the `make-games` skill does the rest. This page is for seeing what a game is made of.

## 1. The project

```json ludra.json
{ "name": "First Light", "entry": "scenes/main.scene.json", "window": { "width": 960, "height": 540 } }
```

`entry` is the scene the game starts in. `window` is the view in pixels: the world can be bigger, and the camera follows the player.

## 2. The scene

A scene is a JSON file of entities, each a bag of components. Run `npx @ludra/cli components <name>` (or read [the components reference](../reference/components.md)) for every field.

```json scenes/main.scene.json
{
  "name": "First Light",
  "world": { "width": 960, "height": 540, "gravity": 1800, "background": "#1b2140" },
  "effects": {
    "jump": { "sound": "jump" },
    "collect": { "sound": "coin", "particles": { "count": 12, "color": "#ffd166" } },
    "door-open": { "sound": "powerup", "shake": 4 },
    "win": { "sound": "powerup", "shake": 2 }
  },
  "entities": [
    { "id": "player", "components": {
      "transform": { "x": 80, "y": 440 },
      "body": { "type": "dynamic", "width": 28, "height": 40 },
      "sprite": { "width": 28, "height": 40, "color": "#7cf2c4" },
      "platformer": {} } },
    { "id": "ground", "components": {
      "transform": { "x": 480, "y": 510 },
      "body": { "type": "static", "width": 960, "height": 60 },
      "sprite": { "width": 960, "height": 60, "color": "#3a4170" } } },
    { "id": "ledge", "components": {
      "transform": { "x": 400, "y": 400 },
      "body": { "type": "static", "width": 160, "height": 20 },
      "sprite": { "width": 160, "height": 20, "color": "#3a4170" } } },
    { "id": "spark", "components": {
      "transform": { "x": 400, "y": 360 },
      "body": { "type": "static", "width": 20, "height": 20, "sensor": true },
      "sprite": { "width": 20, "height": 20, "color": "#ffd166" },
      "collectible": { "score": 1 } } },
    { "id": "door", "components": {
      "transform": { "x": 760, "y": 330 },
      "body": { "type": "static", "width": 24, "height": 300 },
      "sprite": { "width": 24, "height": 300, "color": "#b28dff" },
      "script": { "src": "scripts/door.ts", "params": { "needs": 1 } } } },
    { "id": "goal", "components": {
      "transform": { "x": 880, "y": 440 },
      "body": { "type": "static", "width": 40, "height": 80, "sensor": true },
      "sprite": { "width": 40, "height": 80, "color": "#ffb703" },
      "goal": {} } }
  ]
}
```

- `player` has a `platformer`: the arrow keys run, jump jumps, with coyote time and a jump buffer already in.
- `spark` is a `collectible` on a sensor body: touching it collects it and adds to the score.
- `goal` wins the level when the player touches it.
- `effects` give events their sound and feel. `door-open` is not a built-in event: the script below fires it.
- `door` has a `script`, with `params` the script reads.

## 3. A script

```ts scripts/door.ts
import type { Script } from "@ludra/core";

/** A door that slides up once the player has collected params.needs sparks. */
export default {
  start({ self }) {
    self.state.open = false;
  },
  update({ self, world, params }) {
    if (!self.state.open && world.score >= (params.needs as number)) {
      self.state.open = true;
      self.tween({ property: "y", by: -300, duration: 0.6, ease: "quadOut" });
      world.emit("door-open");
    }
  },
} satisfies Script;
```

Scripts are TypeScript, run by the engine without a build step. They change the game only in `start`, `update`, `touch`, `click` and `drop`, keep their data in `self.state`, and use `world.random()` and `world.time` (never `Math.random()` or `Date`), so every run with the same inputs is the same. [The script API](../reference/scripts.md) lists everything.

## 4. Tests

```json tests/door.test.json
{
  "tests": [
    {
      "name": "the door stays shut without the spark",
      "inputs": "right:4s",
      "assert": ["door.state.open == false", "won == false", "player.x < 760"]
    },
    {
      "name": "jump to the spark, the door opens, run to the goal",
      "inputs": "right:0.55s, jump:0.3s&right:0.3s, right:3s",
      "assert": ["score == 1", "door.state.open == true", "events.door-open == 1", "won == true"]
    }
  ]
}
```

A test is inputs and what must be true. Inputs are actions held for a time, one after another: `right:0.55s`, and `&` for two at once. [Testing](testing.md) has the whole language.

## 5. The loop

```text
npx @ludra/cli check      # every scene valid, every problem with a fix
npx @ludra/cli test       # 2 passed, 0 failed
npx @ludra/cli solve      # searches the inputs for a win and prints the route as a test
npx @ludra/cli dev        # play it in the browser, with live reload
npx @ludra/cli review     # what still makes it feel unfinished
```

`solve` is worth running early. In the first draft of this page the door was 80 px tall, and `solve` won by jumping over it, with no spark at all: the tests passed, but the puzzle didn't exist. A 300 px door fixed it, and now every route `solve` finds goes by the spark.

`review` then says what it would take to feel finished: art instead of flat shapes, a backdrop, its own HUD and win screen, a `game.md` that says what the game should feel like. The templates start with all of that done.
