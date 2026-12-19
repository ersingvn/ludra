# Strategy, RTS, management, idle and clickers

Start from `--template cards` for the pointer and screen UI (read `genres/cards.md` first), or `--template topdown` for a map with units.

## The parts

- **Selecting units**: `"clickable": { "select": true }`. A click selects one, a drag on empty ground draws a selection box. `world.selected` lists them (a unit that dies leaves it), `world.select(entities)` sets them, and the `select` event fires with their ids. `self.clickable.enabled = false` takes a unit out of selection for a while (stunned, building); `self.team` tells friend from foe.
- **Commands**: a click on the ground with something selected fires `command` (with the selected ids). A script on each unit (or one manager) answers it in `update` from `ctx.events` (`e.name === "command"`: `e.data.ids`, and `e.x`, `e.y` where it was given) and walks the selected units there with `world.findPath(self, { x, y }, { size })`, or gives them a `follow` with `"to"`.
- **Combat**: units with `health` and a `shooter` (`"aim": "target"`, a `range`) or a `melee`; teams by `health.team` (`genres/shooter.md`).
- **Economy**: resources are `item`s (`world.items.add("wood", 5)`), shown by `ui` text (`"Wood {items.wood}"`) and bars. Buildings are clickable entities whose script produces resources every few seconds and spends them on a button click to `world.spawn` a unit.
- **Time**: everything runs on the simulation clock (`world.time`), so production, cooldowns and timers are deterministic and testable.

## Variants

- **RTS**: real time, selection and commands, fog of war drawn in a draw hook, an enemy that builds and attacks from a script.
- **Management** (a shop, a farm, a city): no army, just production chains, customers that `follow` paths, and goals in `world.flags`.
- **Idle and clickers**: a big `ui` button that adds to a resource on `click`, upgrades as buttons that raise rates in `self.state`, and numbers that grow. Show big numbers compactly (1.2K, 3.4M).

## What makes it good

- **Readable at a glance.** Selected units ringed, health bars, resources always on screen, a clear goal.
- **Responsive commands.** A marker where the player clicked, a sound when units acknowledge.
- **A goal and a pace.** Even an idle game needs milestones that change what the player does.

## Proof

- Tests that select and command: `"selected == 3"`, `"events.command == 1"`, then where the units ended up (`"soldier-1.x > 600"`).
- Tests that click buttons and check resources: `"items.wood >= 10 at 30s"`. `review` flags buttons no test clicks.
