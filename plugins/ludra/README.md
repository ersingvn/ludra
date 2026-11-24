# Ludra plugin for Claude Code

Teaches Claude to build games with [Ludra](https://github.com/ersingvn/ludra), the game engine built for AI agents.

## Install

```
/plugin marketplace add ersingvn/ludra
/plugin install ludra@ludra
```

Then ask Claude something like *"make me a shmup with three waves and a boss"*.

## What it adds

The `make-games` skill (listed as `ludra:make-games`). Claude uses it whenever you ask to make, change, test or polish a game, of any genre: platformers, top-down adventures, shooters, brawlers, tower defense, puzzles, roguelikes, card and board games, strategy, point-and-click, racing, first-person, flight and rhythm games, in 2D or 3D. It teaches Claude to:

- pick the template and the genre guide closest to what you asked for, and read the design guide
- create a game with `npx @ludra/cli new` and edit its JSON scenes and TypeScript scripts
- run `ludra check` after every edit and apply the fixes it suggests
- watch the game with `ludra play` and real screenshots, prove it works with `ludra test`, and let `ludra solve` and `ludra fuzz` prove a level can be won and find crashes and softlocks
- fix everything `ludra review` says makes it feel unfinished: art drawn in code, the game's own sounds and music, feedback on every event
- hand off with `ludra dev` so you can play it in the browser, and read what you felt from your recorded session

The old name, `make-2d-platformer-games`, still points to it for one release.

It needs Node.js 22.18 or newer. Claude runs the engine through `npx @ludra/cli`, which downloads it from npm on first use.
