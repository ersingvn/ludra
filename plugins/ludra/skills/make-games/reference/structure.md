# Game structure, story and worlds

## Game structure: lives, checkpoints, prefabs, scenes

- **Lives**: `"world": { "lives": 3 }`. Each death costs one; the last ends the game (`lost`, a `gameover` event, the simulation stops). Leave it out for unlimited retries. Scripts read and write `world.lives` (an extra life) and call `world.lose()` (a time limit ran out).
- **Checkpoints**: a sensor body with `checkpoint: {}`. The first touch makes it the player's respawn point (standing on its bottom edge) and fires `checkpoint` once. Put them before hard parts, where the player naturally stands, and light them up when reached (`ctx.recent("checkpoint", 1e9)`; the event's `data.checkpoint` is its id).
- **Prefabs**: `prefabs/<name>.prefab.json` holds `{ "components": { ... } }`. An entity uses one with `"prefab": "slime"` and only the components that differ: `"components": { "transform": { "x": 400, "y": 487 }, "patrol": { "speed": 120 } }` (merged field by field; `null` removes a component). Scripts spawn them: `world.spawn({ prefab: "bullet", components: { transform: { x, y } } })`. Use prefabs for anything placed more than once, so a change to the slime changes every slime.
- **Scenes**: more scenes live in `scenes/`. A goal's `"next": "scenes/level-2.scene.json"` moves on after the win screen; `world.goto("scenes/level-1.scene.json")` moves on from anything (a title screen, a door). Score, deaths and lives carry over; R restarts the current scene, and after game over the whole run. Each scene is checked by `check` and tested on its own (`"scene"` in a test); `world.exit` tells draw hooks whether a win leads on.
- **Saving the player's game** needs nothing: in the browser (`ludra dev`, `ludra build`) progress is saved each time a scene other than the entry starts and at each checkpoint. Next visit, the entry scene shows **Continue / New game**; Continue starts the saved scene again with what the player had when it began (score, lives, items, flags), at the last checkpoint. Studio and recorded sessions never save.
  - `"world": { "save": false }` on a scene: never saved there, no Continue (an arcade game that always starts fresh).
  - Scripts: `world.progress.save()` saves what the run has right now (fires `saved`, so tests assert `"events.saved >= 1"`), `world.progress.clear()` (fires `cleared`), `world.progress.exists`, and `world.progress.continue()` (goes to the saved game, for a title that offers it in its own way).
- **Pause menu**: Esc, P, Start on a gamepad or the Ⅱ touch button pause the game (the simulation clock stops) and show Resume, Restart, Sound and Quit to title (from any scene but the entry). Menus are drawn in the scene's first font. A script's `drawMenu(ctx)` hook draws both menus instead, in the game's own look, from `ctx.menu` (`title`, `items`, `selected`); the engine still handles keys, pad and taps (taps hit the default layout: centred rows 300 × 50 px).

## Story: items, locks, flags and dialogue

Adventures, RPGs and anything with a story, without a script. Run `npx @ludra/cli components dialogue` for every field.

- **Items**: `"item": { "name": "key" }` on a sensor body. A player touching it takes it into `world.items` (no score) and fires `pickup`. `"count": 30` for a pile of gold. Items and flags carry over to the next scene like score.
- **Locks**: `"lock": { "needs": "key" }` on a solid. A player carrying the key opens it (the entity is removed, the key used up unless `"take": false`) and `unlock` fires; without one, `locked` fires once per touch: give it a sound and a "locked" flash so the player knows why. A goal can wait for items too: `"goal": { "requires": { "gem": 3 } }`. `check` warns when something needs an item no entity or dialogue gives (`W_ITEM_NOWHERE`).
- **Dialogue**: an NPC or a sign gets `"dialogue": { "lines": [ ... ] }`. The player presses **action** within `range` (default 48 px gap) to talk; action or jump goes on, up/down pick a choice, and the player stands still meanwhile.
  ```json
  "dialogue": [
    { "when": { "quest": "done" }, "lines": [{ "speaker": "Smith", "text": "The bridge stands again." }] },
    { "has": { "hammer": 1 }, "lines": [{ "speaker": "Smith", "text": "My hammer!", "take": { "hammer": 1 }, "set": { "quest": "done" }, "give": { "key": 1 } }] },
    { "lines": [
      { "speaker": "Smith", "text": "The bridge is out." },
      { "text": "Will you fetch my hammer?", "choices": [
        { "text": "Yes", "set": { "quest": "hammer" }, "next": "thanks" },
        { "text": "No", "end": true } ] },
      { "id": "thanks", "text": "Thank you! It's in the old mine." } ] }
  ]
  ```
  A list of dialogues uses the **first** whose `when` (flags) and `has` (items) hold, so put the later story first. A line's `set`/`give`/`take` happen when it is shown, a choice's when picked; a choice with `when`/`has` shows only when they hold (a shop: `{ "text": "Sword", "has": { "gold": 30 }, "take": { "gold": 30 }, "give": { "sword": 1 } }`). `next` is a line index or a line's `id`; without `next` or `end` it goes to the line after.
- **Flags**: `world.flags` is the story so far, name → number, string or true/false. Dialogue `set` writes them; scripts read and write them (`world.flags.metSmith = true`) and use `world.items.get/add/take/all()`.
- **Test the story**: walk up and talk with inputs (`"right:0.4s, action:2f, wait:0.2s, action:2f, down:2f, action:2f"`), then assert `"flags.quest == \"hammer\""`, `"items.key >= 1"`, `"events.unlock == 1"`, `"events.talk >= 1"`. A test for a later scene starts with what the player brings: `"carry": { "items": { "key": 1 }, "flags": { "quest": "done" } }`. `ludra play` prints every line said and choice made. `review` flags a dialogue no test talks to, and silent `talk` and `pickup` events.
- **The box**: the engine draws a calm box at the bottom with the speaker, the text and the choices. With your own `drawUI`, draw it yourself from `world.talking` (`{ entity, line, choice, text, speaker, choices }`, undefined when nobody talks): portraits, a typewriter reveal (`ctx.recent("say")` gives the time the line appeared), the game's font.

## Worlds: tilemaps, camera zones, tweens

- **Tilemap**: draw a level as text. `"tilemap": { "tileSize": 40, "rows": ["#....c...#", "##########"], "legend": { ... } }` on an entity whose transform is the map's top-left corner.
  - A legend entry is a tile: `{ "image": "assets/stone.svg" }` (solid by default), with `"sensor": true` and `"components": { "hazard": {} }` for spikes, `"solid": false` for decoration. Or a prefab name: `"c": "coin"` places a coin centered in each `c` cell. `" "` and `"."` are empty.
  - Neighboring cells of the same tile merge into one body (wide rows first, then identical rows stacked), so walls and floors are a few colliders. Every cell becomes an ordinary entity named `<id>-<row>-<col>`: tests, `play --watch` and scripts can use them.
  - Mix freely: build the structure with a tilemap and place moving parts, checkpoints and the goal as entities. Multiple tilemaps (a background layer with `"solid": false`, a foreground) are fine.
- **Camera zones**: `"cameraZone": { "width", "height", "mode", "zoom", "blend", "priority" }` on an entity (no body).
  - While the followed entity is inside, `"room"` keeps the view inside the area (rooms, floors, an arena), `"fixed"` holds the view on its center (a boss fight, a vista), and `zoom` changes the zoom (0.5 shows twice as much).
  - Changes ease over `blend` seconds; overlapping zones go by `priority`. Zones are presentation only and show in `--debug` screenshots as violet frames.
- **Tweens**: `"tween": { "property": "y", "by": -120, "duration": 1, "ease": "quadOut", "repeat": "once", "delay": 0, "on": "" }`, or a list.
  - Properties: `x`, `y`, `rotation`, and `scale`/`opacity` (needs a sprite). `to` is a fixed target, `by` is relative.
  - Eases: `linear`, `sineInOut` (glide), `quadIn`, `quadOut`, `quadInOut`, `cubicInOut`, `backOut` (snap with overshoot), `elasticOut`, `bounceOut`. `repeat`: `once`, `loop`, `pingpong`; `delay` waits before every pass, so a pingpong lift rests at each end.
  - `on` starts it when an event fires (`"checkpoint"`, or a name a script emits). Scripts call `self.tween({ property: "y", by: -120, duration: 0.6, ease: "quadOut" })`.
  - Tweens run in the simulation, so tests see them (`"gate.y == 200"`). Tweened kinematic bodies move by velocity and carry riders; give moving solids a kinematic body.
  - Use them for lifts that pause, doors and gates, bobbing pickups, swinging signs, pop-in scale on spawn, fades.

See `examples/clockwork-keep` for all three together, with a test for each moving part.
