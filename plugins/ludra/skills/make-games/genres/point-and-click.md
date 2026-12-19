# Point-and-click adventures, visual novels, hidden object

Start from `--template cards` for the pointer and screen UI (read `genres/cards.md`), and read the story section of `reference/structure.md`: items, flags and dialogue are what these games are made of.

## The parts

- **Scenes are rooms.** Each room is a scene with a painted backdrop (an SVG or a draw hook), and doors are `clickable` entities (or `ui` buttons with `goto`) that call `world.goto("scenes/hall.scene.json")`. Items and flags carry over between scenes.
- **Hotspots**: `clickable` entities over the backdrop. A click script looks, picks up (`world.items.add`), or uses the held item (`world.items.get`). `hover` events show the hotspot's name. `self.clickable.enabled = false` switches a hotspot off once it is used up. An invisible hotspot keeps a sprite for its size with `opacity: 0`; review doesn't count it as a flat shape.
- **Inventory**: a `ui` panel of `slot`s at the bottom, items as draggable entities; dropping an item on a hotspot is "use X on Y": the item's script gets `drop(ctx, { on, pile, from })` when it is let go, with `on` the entity under it. Put it back to refuse.
- **Conversations**: `dialogue` on characters, with choices that `set` flags and `give` or `take` items. A dialogue opens when a player character is within its `range` and presses action, so give the game a walking hero (`topdown` or `platformer`) that clicks walk to. In a game with no hero, a click script shows the lines itself in a `ui` text or a `drawUI` hook, and sets flags and items directly.
- **Puzzles**: flags and items gate progress, like locks and keys.

## Variants

- **Visual novel**: one scene per chapter, a background, character portraits drawn by `drawUI` from `world.talking`, and long `dialogue` trees whose choices set flags that change later chapters. A typewriter reveal uses `ctx.recent("say")` for when the line appeared.
- **Hidden object**: a busy painted scene, small `clickable` objects, a `ui` list of what to find, and a timer bar.

## What makes it good

- **Every click answers.** Even a useless hotspot says something, in the game's voice.
- **Logical puzzles.** The player should be able to explain why an item solves a puzzle. Hint at it in a line of dialogue.
- **Atmosphere.** Painted backdrops with light and depth, ambient sound per room, music that follows the story.

## Proof

- Tests that click through: `"items.key >= 1"`, `"flags.door == \"open\""`, `"flags.ghost == null"` (never set), `"events.talk >= 1"`, and finally `"won == true"`. A click on the very first frame lands on what the scene's `start` hooks placed.
- A room the player only passes through is proven by `"events.goto >= 1"`, not by winning it. `play --carry '{"items":{"key":1}}' --scene scenes/hall.scene.json` starts a room with what the player brings, and `play` follows `world.goto` into the next room.
- A test for a later scene starts with what the player brings: `"carry": { "items": { "key": 1 } }`.
- `review` flags dialogue no test talks to, and buttons no test clicks.
