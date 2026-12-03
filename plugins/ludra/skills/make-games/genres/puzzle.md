# Sokoban, sliding and ice puzzles, match-3, falling blocks

Start from `--template puzzle`: a push puzzle on a grid, with undo, a solver-proven solution and tests. Run `npx @ludra/cli components grid` for the scene's grid and turns.

## The parts

- **The grid**: `"grid": { "cell": 40, "undo": "action" }` at scene level. Things with `gridMove` snap to the cell their transform is in and move one cell at a time; their picture glides between cells (`speed`, cells per second).
- **A level is a tilemap**: `#` a wall tile, `@` the player prefab, `$` a crate prefab, `o` a target prefab. Walls are static solid bodies, so any tile that is solid blocks movement.
  - Player: `"gridMove": { "player": true, "push": true }` (the arrow keys move it a cell per press; holding repeats after `repeat` seconds).
  - Crate: `"gridMove": { "pushable": true }`.
  - Target: `"gridTarget": {}`. When every target holds a pushable mover, the level is won.
- **Ice**: `"slide": true` keeps a mover going until something stops it. `solve` can't search a level that mixes sliding and non-sliding pushables yet: keep each level one or the other.
- **More levels**: `"grid": { "cell": 40, "next": "scenes/level-2.scene.json" }` moves on once the puzzle is solved (a `goal`'s own `next` wins when the player reaches it). The `puzzle` template's `rules.ts` wins and moves on itself, because it also carries a move tally to the next level.
- **Undo**: `"undo": "action"` takes back a move, and `world.undo()` from a script. R restarts.
- **Match-3 and falling blocks** are scripts on top of the grid. What the helpers return:
  - `world.grid.matches(3)`: groups (arrays) of entities, each group a run of 3 or more of the same `gridMove.kind` in a row or column (touching runs are one group).
  - `world.grid.fall()`: how many things moved down; `world.grid.fullRows()`: row numbers, top to bottom.
  - `world.grid.cellOf(e)` and `toCell(x, y)`: `{ col, row }`; `center(col, row)`: `{ x, y }` in px; `at(col, row)`: the entities there; `free` and `wall`: booleans.
  - `world.grid.swap(a, b)`, `move(e, dx, dy)` (false when blocked) and `place(e, col, row)` change the board; `x`, `y` are the corner of cell 0,0, `columns`, `rows`, `cell` its size.
  - A swap by drag uses `clickable` (`genres/cards.md`).
- Tilemap tiles become entities named `<tilemap id>-<row>-<col>` (`level-3-7`), so tests and scripts can reach one.

## Numbers

- Cells of 32 to 64 px. A level fits on one screen.
- A first level solvable in under 10 moves; difficulty from the number of dead ends, not the board size.

## What makes it good

- **One idea per level**, introduced alone, then combined. A good puzzle has an "aha", not a long search.
- **Undo is a must.** Never make the player restart for one wrong move.
- **Clear state.** Targets visible under crates, a crate on a target lights up, the move counter on screen.
- **Satisfying moves.** A short glide, a thud when a crate stops, a chime when it lands on a target.

## Proof

- `npx @ludra/cli solve` searches a push or slide puzzle exactly, breadth-first over every arrangement: it prints the shortest solution, how many arrangements are dead ends and the quickest way into one, then plays the answer in the real game to prove it. "it can't be done" means every arrangement was tried. Paste its answer into a test.
- Tests: `"won == true"`, `"moves == 8"`, `"events.push == 3"`. Inputs are presses with the glide between: `"right:1f, wait:6f, right:1f, wait:6f"`.
- `review` flags a puzzle that can't be solved (`R_PUZZLE_UNSOLVABLE`); `fuzz` plays random moves and counts the dead ends it reaches.
