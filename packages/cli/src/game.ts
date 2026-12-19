import { World } from "@ludra/core";
import { loadProject, requireGame, type Game, type Project } from "./project.ts";

/**
 * `@ludra/cli/game`: load a game the way the CLI does, for an autopilot or a tool of your own. It
 * reads ludra.json, the scene, its scripts and prefabs, and loads Rapier when the scene uses it;
 * then `world()` makes a fresh World to play, step by step:
 *
 *   import { openGame } from "@ludra/cli/game";
 *   const game = await openGame("my-game");
 *   const world = game.world();
 *   world.step(new Set(["right"]));
 */
export async function openGame(dir = ".", scene?: string): Promise<Game & { project: Project; world: () => World }> {
  const project = loadProject(dir);
  const game = await requireGame(project, scene);
  return { ...game, project, world: () => new World(game.scene, { scripts: game.scripts }) };
}

export { listScenes, loadGame, loadProject, requireGame, type Game, type Project } from "./project.ts";
export { InputScript, withInput, World, type Action, type FrameInput } from "@ludra/core";
