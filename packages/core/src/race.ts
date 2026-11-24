/**
 * `solve` on a race (v1.0 motion): the player's car around the track as fast as the search can
 * find. A beam search: from every kept situation try each way of driving for a tenth of a second,
 * keep the ones furthest along the track (one per place, heading and speed, so the beam doesn't
 * collapse onto one line), and go on until the player has finished the race. World.save lets each
 * try start from its situation instead of frame 0. What it returns is a real run: the inputs
 * replay it exactly, and its lap times are what a good player could drive.
 */
import { FPS } from "./time.ts";
import { raceDistance } from "./track.ts";
import type { Action } from "./types.ts";
import type { Entity, World, WorldSave } from "./world.ts";

export interface RaceSolveOptions {
  budget?: number;
  deadline?: () => boolean;
  maxSeconds?: number;
  allowDeaths?: boolean;
  /** Situations kept each step. Default 48. */
  width?: number;
  goal?: (world: World) => boolean;
}

export interface RaceSolveResult {
  solved: boolean;
  /** The player finished every lap (solved also needs the scene won, or the goal). */
  finished: boolean;
  inputs?: string;
  frame?: number;
  /** Each lap's time in seconds, and the best. */
  laps: number[];
  best?: number;
  place?: number;
  explored: number;
  /** How far along the race the furthest try got, px (m), when it didn't finish. */
  furthest: number;
}

/** Ways to drive: gas with and without steering, steering while rolling, braking into a turn, drifting. */
export const RACE_CHOICES: Action[][] = [
  ["up"],
  ["up", "left"],
  ["up", "right"],
  ["left"],
  ["right"],
  ["down", "left"],
  ["down", "right"],
  ["up", "action", "left"],
  ["up", "action", "right"],
];

const HOLD = 6;

interface Node {
  save: WorldSave;
  path: [number, number][];
  distance: number;
}

/** The player's car racing on a track, when the scene has both. */
export function racePlayer(world: World): { player: Entity; track: Entity } | undefined {
  const track = world.entities.find((e) => e.track && e.track.laps > 0 && e.track.points.length >= 2);
  const player = world.entities.find((e) => e.vehicle && !e.driver && e.body);
  return track && player ? { player, track } : undefined;
}

export function solveRace(make: () => World, options: RaceSolveOptions = {}): RaceSolveResult {
  const budget = options.budget ?? 2_000_000;
  const width = options.width ?? 48;
  const maxFrames = Math.round((options.maxSeconds ?? 180) * FPS);
  const world = make();
  const found = racePlayer(world);
  if (!found) throw new Error("solve on a race needs a track (laps > 0) and a player vehicle (one without a driver).");
  if (!world.canSave) throw new Error(`The "${world.physics.name}" physics engine can't save its state, which racing search needs.`);
  const is3D = world.dimensions === 3;
  const sets = RACE_CHOICES.map((c) => new Set<Action>(c));
  const startDeaths = world.deaths;
  let explored = 0;
  let furthest = 0;
  let beam: Node[] = [{ save: world.save(), path: [], distance: 0 }];
  const doneOf = (w: World): boolean => {
    const { player, track } = racePlayer(w)!;
    return (track.track!.racers[player.id]?.finished ?? -1) >= 0 || w.over;
  };

  while (beam.length > 0 && explored < budget && !(options.deadline?.() ?? false) && world.frame < maxFrames) {
    const next = new Map<string, Node>();
    let finishers: { node: Node; frame: number; distance: number }[] = [];
    for (const node of beam) {
      for (let c = 0; c < sets.length; c++) {
        world.restore(node.save);
        let finishedAt = -1;
        for (let i = 0; i < HOLD; i++) {
          world.step(sets[c]!);
          explored++;
          if (doneOf(world) || (options.goal?.(world) ?? false)) {
            finishedAt = world.frame;
            break;
          }
        }
        if (!options.allowDeaths && world.deaths > startDeaths) continue;
        const { player, track } = racePlayer(world)!;
        const distance = raceDistance(track.track!, player.id, player, is3D);
        furthest = Math.max(furthest, distance);
        const path = node.path.slice();
        const frames = finishedAt >= 0 ? HOLD - (world.frame - finishedAt) : HOLD;
        extendPath(path, c, finishedAt >= 0 ? frames : HOLD);
        const child: Node = { save: world.save(), path, distance };
        if (finishedAt >= 0) {
          finishers.push({ node: child, frame: finishedAt, distance });
          continue;
        }
        const t = player.transform;
        const cell = is3D ? 2 : 24;
        const heading = Math.round((is3D ? t.rotationY : t.rotation) / 30);
        const speed = Math.round((player.vehicle?.speed ?? 0) / ((player.vehicle?.maxSpeed ?? 1) / 6));
        const key = `${Math.floor(t.x / cell)},${Math.floor((is3D ? t.z : t.y) / cell)},${heading},${speed}`;
        const known = next.get(key);
        if (!known || known.distance < distance) next.set(key, child);
      }
    }
    if (finishers.length > 0) {
      finishers = finishers.sort((a, b) => a.frame - b.frame || b.distance - a.distance);
      const best = finishers[0]!;
      world.restore(best.node.save);
      const { player, track } = racePlayer(world)!;
      const r = track.track!.racers[player.id];
      const laps = r ? [...r.laps] : [];
      const finished = (r?.finished ?? -1) >= 0;
      const solved = options.goal ? options.goal(world) : world.won;
      return {
        solved,
        finished,
        inputs: formatPath(best.node.path),
        frame: best.frame,
        laps,
        best: laps.length > 0 ? Math.min(...laps) : undefined,
        place: r?.place,
        explored,
        furthest,
      };
    }
    beam = [...next.values()].sort((a, b) => b.distance - a.distance).slice(0, width);
    // Restore to a live node so world.frame (the loop's clock) moves on.
    if (beam[0]) world.restore(beam[0].save);
  }
  return { solved: false, finished: false, laps: [], explored, furthest };
}

function extendPath(path: [number, number][], choice: number, frames: number): void {
  const last = path[path.length - 1];
  if (last && last[0] === choice) path[path.length - 1] = [choice, last[1] + frames];
  else path.push([choice, frames]);
}

function formatPath(path: [number, number][]): string {
  return path
    .map(([choice, frames]) => `${RACE_CHOICES[choice]!.join("+")}:${frames % 6 === 0 ? `${frames / FPS}s` : `${frames}f`}`)
    .join(", ");
}
