# The scene format

A game is a folder: `ludra.json`, scenes in `scenes/*.scene.json`, scripts in `scripts/`, art and sounds in `assets/`, reusable things in `prefabs/`, tests in `tests/`. A scene is one JSON file: settings, then entities. Every scene on this page is checked by a test in this repo, the same way `ludra check` checks yours.

## The smallest scene

```json
{
  "entities": [
    { "id": "player", "components": {
      "transform": { "x": 100, "y": 400 },
      "body": { "type": "dynamic", "width": 28, "height": 40 },
      "platformer": {} } },
    { "id": "ground", "components": {
      "transform": { "x": 480, "y": 510 },
      "body": { "type": "static", "width": 960, "height": 60 } } }
  ]
}
```

An entity is an `id` and its `components`. Positions are the center of the entity, in pixels, +y down (3D scenes use metres, +y up). Everything else has defaults: [the components reference](../reference/components.md) lists every field.

## Scene settings

| Key | What it is |
| --- | --- |
| `name` | The scene's title. |
| `world` | `width`, `height` (px), `gravity` (px/s², 1800), `background`, `seed` (for `world.random()`), `lives`, `physics` (`"arcade"` or `"rapier"`), `dimensions` (2 or 3), `fallLimit` (3D), `respawnGrace` (seconds enemies spare a respawned player, 1), `save` (false: never offer Continue). `npx @ludra/cli components world` prints them all. |
| `effects` | Event name → a sound, particles and screen shake. Built-in events and any a script fires. |
| `sounds`, `music` | The game's own sounds (synthesized or files) and music written as notes. [Scene topics](../reference/scene-topics.md#sounds-and-music). |
| `fonts` | Font name → `"google"` or a file in `assets/`. |
| `postfx` | A GLSL shader over every frame, and its uniforms. |
| `environment` | 3D: sky, fog, tone mapping. |
| `prefabs` | Reusable entities by name (also `prefabs/<name>.prefab.json` files, shared by every scene). |
| `waves` | Enemies sent in waves. [Scene topics](../reference/scene-topics.md#waves). |
| `grid`, `turns` | A grid for `gridMove` things, and turn-by-turn play. [Scene topics](../reference/scene-topics.md#grid-and-turns). |
| `entities` | The things in the scene. |

## Prefabs and tilemaps

A prefab is an entity without an id or a place. An entity starts from one with `"prefab"`, and only says what differs; a tilemap places prefabs and tiles from rows of characters:

```json
{
  "world": { "width": 480, "height": 240 },
  "prefabs": {
    "coin": { "components": {
      "body": { "type": "static", "width": 16, "height": 16, "sensor": true },
      "sprite": { "width": 16, "height": 16, "color": "#ffd166" },
      "collectible": { "score": 1 } } }
  },
  "entities": [
    { "id": "level", "components": {
      "transform": { "x": 0, "y": 0 },
      "tilemap": {
        "tileSize": 40,
        "rows": [
          "............",
          "...c..c..c..",
          "............",
          ".@..........",
          "############"
        ],
        "legend": {
          "#": { "color": "#3a4170" },
          "c": "coin",
          "@": "hero"
        } } } },
    { "id": "bonus", "prefab": "coin", "components": { "transform": { "x": 440, "y": 40 } } }
  ]
}
```

Tiles join into one collider per run, so a long wall is one body. The tilemap's entities are named `<id>-<row>-<col>`; `"@": "hero"` places a prefab that must exist, here in `prefabs/hero.prefab.json`:

```json prefabs/hero.prefab.json
{
  "components": {
    "body": { "type": "dynamic", "width": 28, "height": 36 },
    "platformer": {}
  }
}
```

## Many scenes

A `goal` with `"next": "scenes/level-2.scene.json"` moves on when it is reached; a solved grid puzzle follows `grid.next`; a script calls `world.goto(path)`; a `ui` button has `goto`. Score, lives, items and flags carry over; `world.flags` holds story state across the whole game.

## When it's wrong

`npx @ludra/cli check` names every problem with its JSON path and a fix:

```text
✗ error E_INVALID_SOUND scenes/main.scene.json → effects.win.sound
  "win" is not one of the scene's "sounds", a preset or an audio file.
  fix: Did you mean "coin"? Presets: jump, coin, hit, explosion, powerup, blip, thud. ...
```
