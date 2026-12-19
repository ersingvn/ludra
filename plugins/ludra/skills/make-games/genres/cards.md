# Card games, solitaire, deckbuilders, board games

Start from `--template cards`: a deck, a hand, a table, a Deal button, cards you drag, and tests that click and drag. This guide also covers the pointer and screen UI that strategy, point-and-click and tower-defense games use. Run `npx @ludra/cli components pointer`, `card`, `pile`, `clickable` and `ui`.

## The pointer

- The mouse, a finger and a pen are one pointer, in the browser and in tests. Scripts read `world.pointer` (`x`, `y` in the world, `screenX`, `screenY`, `down`, `pressed`, `released`, `over`: the entity under it, `present`).
- **`clickable`** makes an entity react: pressing and letting go on it fires `click` (and its script's `click` hook), the pointer coming over it fires `hover`. `"drag": true` lets the pointer drag it (`drag`, then `drop` with what it landed on), `"return": true` sends it back when dropped on nothing, `snap` lands it on a board's cells, `"select": true` makes it selectable (`genres/strategy.md`).
- Tests drive it: `click:x,y`, `drag:x1,y1>x2,y2:0.3s` in world px, `click:screen:x,y` in screen px.

## Screen UI

- **`ui`** entities are laid out on the screen by an `anchor` and stay put when the camera moves: `"button"` (fires `click`, its `emit` event, or `goto` a scene), `"panel"`, `"text"`, `"bar"` (a meter of `value` / `max`: `"score"`, `"lives"`, `"items.gold"`, `"pile.hand"`...) and `"slot"` (somewhere to drop dragged things).
- Text fills placeholders: `"Gold {items.gold}"`, `"Score {score}"`, `"{state.turn}"`.
- The engine draws them in a clean default look; a game's own `drawUI` (or the entity's draw hook) draws them in its style. Scripts change `self.ui.text`, `enabled` and `visible`.
- A scene with its own `ui` elements has its own interface, so the default score line goes away.

## Cards

- **`card`**: `face` (text like `"A♠"` or `"Fireball"`, or an image path), `back` (a color or an image), `up`, `suit`, `rank`, and the `pile` it starts in.
- **`pile`**: where a pile lies and how it lays its cards out: `dx`, `dy` (0, 0 is a stack; 24, 0 a fanned hand), `up` (turns its cards face up or down), `drop` (takes dropped cards), `shuffle` (shuffled at the start, seeded), `max`.
- **`world.deck("draw")`**: `size`, `cards()`, `top()`, `has(c)`, `shuffle()`, `draw("hand", 5)`, `put(c, at?)`, `pileOf(c)`. Every shuffle uses the world's seed, so the same game deals the same cards and tests stay valid.
- Rules are scripts: a button's `click` hook, a card's `drop` hook. A Deal button:
  ```ts
  export default {
    click({ world }) { if (world.deck("hand").size === 0) world.deck("draw").draw("hand", 3); },
    update({ self, world }) { self.ui!.enabled = world.deck("hand").size === 0; },
  } satisfies Script;
  ```

## Variants

- **Solitaire**: piles for the stock, the waste, the foundations and the tableau; rules are checked in the card's `drop` hook, which runs after the engine has moved it: `drop({ self, world }, { on, pile, from }) { if (!legal) world.deck(from!).put(self); }`. Only one card follows a drag, so moving a run of cards (Klondike, Spider) needs the `drop` hook to move the cards above it too.
- **Deckbuilder**: a draw pile, a hand, a discard pile and an energy `bar`; cards' `rank` is their cost; playing a card is a drop on the table or an enemy, and a script applies its effect (`world.damage`, `world.heal`, flags). End turn is a button.
- **Board games** (chess, checkers, ludo): pieces with `clickable` `"drag": true` and `snap` to the board's cells, or a scene `grid` (`genres/puzzle.md`); a script validates moves and plays the opponent.

## What makes it good

- **Cards that feel physical.** A lift on hover, a slight tilt while dragged, a snap and a sound when they land, a flip animation when they turn.
- **Clear rules on the card.** Cost, effect and type readable at a glance, with icons before words.
- **Every button tested.** `review` flags a button no test clicks (`R_UNCLICKED_BUTTON`).

## Proof

- Tests that click and drag: `"pile.hand == 3"`, `"pile.table == 1"`, `"events.drop == 1"`, `"won == true"`.
- `fuzz` plays random clicks and drags and reports crashes.
- The template's entry scene is its title: `play`, `fuzz` and `solve` the game itself with `--scene scenes/duel.scene.json`.
- Once a game is won or lost, only `ui` buttons still answer: a "Play again" button with `goto` the scene, or a "Menu" one. Cards no longer drag. R restarts.
- Screen positions in tests assume the 960 × 540 view; read where a ui element sits from its anchor and offset.
