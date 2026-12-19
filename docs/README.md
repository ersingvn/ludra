# Ludra docs

Ludra is a deterministic game engine built for AI agents: games are JSON scenes and small TypeScript scripts, and every game can be checked, tested, solved, fuzzed and reviewed from the command line. Most people never write a scene by hand: an agent with the `make-games` skill does (see the [README](../README.md)). These pages are for seeing how it works, and for agents and people going deeper.

## Guides

- [Your first game, file by file](guide/first-game.md): a whole small game, every file shown.
- [The scene format](guide/scene.md): settings, entities, prefabs, tilemaps, many scenes.
- [Testing a game](guide/testing.md): inputs, assertions, and the tools that find inputs for you.

## Reference

Generated from the engine's source by `npm run docs`, so it never drifts from the code.

- [Components](reference/components.md): every component and field, and `effects`.
- [The script API](reference/scripts.md): hooks, `self`, `world`, drawing and sound.
- [Scene topics](reference/scene-topics.md): waves, grid and turns, the pointer, dialogue lines, sounds and music.
- [The CLI](reference/cli.md): every command and option.

## Genres

How each kind of game is built in Ludra: the template to start from, the components, the numbers that make levels work, what makes it feel good, and how to prove it. These are the `make-games` skill's own guides.

| Genre | Template |
| --- | --- |
| [Platformers, metroidvanias, auto-runners, one-button games](../plugins/ludra/skills/make-games/genres/platformer.md) | `platformer` |
| [Top-down adventures, zelda-likes, stealth, dungeon crawlers](../plugins/ludra/skills/make-games/genres/topdown.md) | `topdown` |
| [Breakout, Pong, pinball and other bouncing balls](../plugins/ludra/skills/make-games/genres/bouncing.md) | `breakout` |
| [Physics puzzles, stacking, destruction, contraptions](../plugins/ludra/skills/make-games/genres/physics.md) | `physics` |
| [Shmups, bullet hell, twin-stick and run-and-gun](../plugins/ludra/skills/make-games/genres/shooter.md) | `shmup` |
| [Beat-'em-ups, hack-and-slash, arena survival](../plugins/ludra/skills/make-games/genres/brawler.md) | `topdown` or `platformer` |
| [Tower defense](../plugins/ludra/skills/make-games/genres/tower-defense.md) | `topdown` |
| [Sokoban, sliding and ice puzzles, match-3, falling blocks](../plugins/ludra/skills/make-games/genres/puzzle.md) | `puzzle` |
| [Roguelikes and tactics: turn by turn on a grid](../plugins/ludra/skills/make-games/genres/roguelike.md) | `puzzle` |
| [Card games, solitaire, deckbuilders, board games](../plugins/ludra/skills/make-games/genres/cards.md) | `cards` |
| [Strategy, RTS, management, idle and clickers](../plugins/ludra/skills/make-games/genres/strategy.md) | `cards` or `topdown` |
| [Point-and-click adventures, visual novels, hidden object](../plugins/ludra/skills/make-games/genres/point-and-click.md) | `cards` |
| [Racing, karts, time trials (2D top-down and 3D)](../plugins/ludra/skills/make-games/genres/racing.md) | `racing` |
| [First-person, third-person action, walking sims](../plugins/ludra/skills/make-games/genres/first-person.md) | `3d` |
| [Flight and space](../plugins/ludra/skills/make-games/genres/flight.md) | `3d` |
| [Rhythm games](../plugins/ludra/skills/make-games/genres/rhythm.md) | the nearest: `platformer`, `breakout` |

## Design notes

- [Architecture](ARCHITECTURE.md): how the engine, the CLI and the browser runtime fit together.
- [Ludra Studio](studio.md) and [the editor](editor.md).
- [v1.0 plan](v1.md) and [v0.98 systems](systems.md): how the big releases were split and built.
- [Release notes](releases/).
