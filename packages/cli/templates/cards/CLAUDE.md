# {{name}}

A card game built with Ludra, a game engine designed for AI agents: a short duel by candlelight against a scripted opponent, played with the pointer (mouse, touch or pen). It is also the starting point for anything played by pointing and clicking: strategy, management, point-and-click and board games.

## Layout

- `game.md`: what this game means to be and look like
- `ludra.json`: project config (name, entry scene, window size)
- `scenes/title.scene.json`: the title card, with a Start button (`ui` `"goto"`) into the duel
- `scenes/duel.scene.json`: the duel. Piles (`pile`: `deck`, `hand`, `altar` (the lantern), `discard`), twelve cards (`card` + `clickable` `"drag": true`), the buttons (`ui`), the scene's own `sounds`, `music` and `effects`.
- `shaders/candle.frag`: the post-processing shader (soft bloom, warm grade, flicker, vignette, grain).
- `scripts/`: the game in TypeScript. Run `npx @ludra/cli components script` for the API.
  - `rules.ts` is the referee and the opponent (the Moth). It keeps the numbers in its `state` (`hp`, `foe`, `energy`, `turn`...), checks every card move against the rules, answers the buttons, plays the Moth's turn and draws the Moth.
  - `card.ts`: a click on a card in the hand plays it; the rest paints the card (face, back, lift, tilt, glide, flip).
  - `button.ts`: a button in the game's look; its click asks the rules for something (`world.flags.ask`).
  - `hud.ts` draws your side (life, shield, light), rising numbers, refusals and the end of the duel. `pile.ts`, `backdrop.ts` and `title.ts` only draw.
- `tests/*.test.json`: tests that click and drag, run headlessly

## How the rules work

- A card's `rank` is its cost, its `suit` what it does (`strike`, `ward`, `draw`), and `POWER` in `rules.ts` how much. Add a card: a new entity in the scene plus a line in `POWER` (and its icon in `card.ts`).
- Only the lantern takes dropped cards (`"drop": true`); the engine moves a card dropped on it. `rules.ts` remembers where every card was last frame: a move from the hand to the lantern that the rules allow is played, anything else is put back where it was with `world.deck(pile).put(card, index)` and fires `refuse`. (A card's own script can judge the move as it lands instead, in `drop(ctx, { on, pile, from })`.)
- Buttons don't change the game themselves: `button.ts` sets `world.flags.ask` and `rules.ts` answers on the same frame (interaction runs before scripts' `update`). Disable a button with `world.get(id).ui.enabled = false`.
- Every shuffle uses the world's `seed`, so the same duel deals the same cards and the tests stay valid. Change `"seed"` for another deal (and re-check the tests' card positions).
- After `win()` or `lose()` the pointer stops working: the player restarts with R (the end screen says so).

## Before any art

Decide the look in `game.md` first, and make it this game's own: what comes with a project is only an example, and the easy path gives a game that looks like every other. `## Promise` says what a player remembers; `## Look` has `- style:`, `- type:` and `- palette:`. Cards are the stars here: give their faces icons before words, cost and effect readable at a glance, and make them feel physical (a lift on hover, a tilt while dragged, a snap and a sound when they land).

## Loop

1. Edit a scene or a script. Run `npx @ludra/cli components` for every component and field (`pointer`, `card`, `pile`, `clickable` and `ui` matter most here).
2. Run `npx @ludra/cli check` after every edit. Each problem names the JSON path and a fix.
3. Run `npx @ludra/cli play --scene scenes/duel.scene.json --inputs "click:screen:99,490, wait:0.2s" --screenshot end` and look at the frame.
4. Write the behavior you want into `tests/*.test.json` and run `npx @ludra/cli test`. Inputs: `click:screen:x,y` for buttons (screen px, from their anchor), `drag:x1,y1>x2,y2:0.3s` and `click:x,y` for cards (world px). Assert `pile.<name>`, `events.<name>`, `rules.state.<key>`, `won`, `lost`.
5. Run `npx @ludra/cli review` and fix every issue it lists. It flags a button no test clicks.
6. Run `npx @ludra/cli fuzz --scene scenes/duel.scene.json`: random clicks and drags, looking for crashes.
7. Run `npx @ludra/cli dev` so a human can play it in the browser. Players mark moments with 1 too hard, 2 boring, 3 confusing, 4 love this, N their own words; afterwards `npx @ludra/cli feedback` shows what they felt.
8. To ship it, `npx @ludra/cli build` writes `build/index.html`, the whole game in one file.

Never call a change done until `ludra check`, `ludra test` and `ludra review` are all clean. Clean means it isn't broken, not that it's good: then look at the frames against `game.md` and keep making it better.

## Rules of thumb

- The view is 960 × 540. Cards are at their pile's place plus `dx`, `dy` per card: the hand's first card is at 320, 452 and each next one 80 px right. Buttons sit by their anchor: Deal (bottom-left, 24, -24, 150 × 52) is centred at 99, 490 on the screen.
- Card numbers live in `rules.ts`; card looks in `card.ts`. Keep them in step.
- Every event gets an answer: the scene's `effects` (a sound, particles, shake) or a draw hook reading `ctx.recent("<name>")`. Custom events come from `world.emit` in `rules.ts`: `scorch`, `shield-up`, `kindle`, `moth-bite`, `cocoon`, `refuse`, `reshuffle`, and the End turn button's `endturn`.
- Other games from this template: solitaire (piles for stock, waste, foundations and tableau, with rank and suit checks), a deckbuilder (a market pile and gold), a board game (pieces with `clickable` `"snap"`), a clicker or management game (big `ui` buttons and `items`), a point-and-click room (`clickable` hotspots and `goto` doors).
- Art and effects never change gameplay. Make it playable first, then dress it.

## Looks

Everything is drawn in code, no image files: each script has a `draw` or `drawUI` hook. A card with a `draw` hook replaces the engine's card look; a `ui` entity with a `drawUI` hook draws itself, and any `drawUI` in a scene replaces the default HUD. The scenes load the Cinzel font and run `shaders/candle.frag` over every frame (tune it with `postfx.uniforms`). After every visual change, look at real frames with `play --screenshot`.
