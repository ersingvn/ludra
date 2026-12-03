import { racePlayer, solveRace } from "./race.ts";
import { FPS } from "./time.ts";
import { gridInputs, gridPuzzle, solveGridPuzzle, type GridPuzzle } from "./grid.ts";
import { InputScript, lookOf, pointerOf, withInput } from "./input.ts";
import { interactive } from "./ui.ts";
import type { Action } from "./types.ts";
import type { Entity, World, WorldSave } from "./world.ts";

/**
 * `solve` searches the inputs for a way to win, so the engine (not the agent) answers "can this
 * level be beaten, how, and how tight is it". The search is Go-Explore: remember every distinct
 * situation the player reaches (a "cell": where it is, on the ground or not, the score, what the
 * scripts hold), keep the earliest way to get there, and keep exploring from the cells tried least
 * and closest to the goal. Each try starts from a saved moment (`World.save`), not from frame 0.
 * Engines that can't save fall back to replaying the inputs that led to the cell.
 *
 * On long levels the cells multiply (every platform's state, every coin's score, at every place)
 * faster than the search can push on, so when it stops getting closer to the goal it switches to a
 * beam: keep the situations nearest the goal, one per place, and move them all forward together.
 * A jump only counts if pressing it a little late lands as well, as a person might. When the beam
 * runs dry its furthest situations become cells and exploring carries on from them.
 */

export interface SolveOptions {
  /** Most frames simulated across the whole search. Default 2,000,000. */
  budget?: number;
  /** Returns true when time is up (wall clock lives with the caller, never in the simulation). */
  deadline?: () => boolean;
  /** Longest run considered, in seconds. Default 120. */
  maxSeconds?: number;
  /** Count a win that cost lives. Default false: a solution never dies. */
  allowDeaths?: boolean;
  /** What counts as done. Default: the world is won. */
  goal?: (world: World) => boolean;
  /** Frames each decision holds its actions. Default 6 (0.1 s). */
  hold?: number;
  /** The action sets to try. Default: from the player's controller. */
  choices?: readonly (readonly Action[])[];
  /** Seeds the search's own choices, so a search is repeatable. Default 1. */
  seed?: number;
  /** Measure how far each jump's timing can move and still win. Default true. */
  windows?: boolean;
  /** Stop at the first win: no faster route, no simplifying, no windows. For "can it still be won from here?". */
  quick?: boolean;
  /** Filled with every place the search reached, as "x,y,z" cells of `placeSize` (fuzz uses it to know a trap's extent). */
  places?: Set<string>;
  placeSize?: number;
}

export interface TimingWindow {
  /** Frame the action is first pressed in the solution. */
  frame: number;
  action: Action;
  /** How many frames earlier and later the press still wins. */
  early: number;
  late: number;
  /** early + late + 1, in frames. 6 (0.1 s) or fewer is tight for a person. */
  width: number;
  /** When a press a frame late (or early) fails: what went wrong, e.g. "the player died at 12.30s". */
  why?: string;
}

export interface SolveResult {
  solved: boolean;
  /** The winning inputs, in `ludra play --inputs` form. */
  inputs?: string;
  /** Frame the goal was reached. */
  frame?: number;
  /** The search ran out of new places at this resolution: unsolved means unsolvable, as far as it can tell. */
  exhausted: boolean;
  /** Frames simulated, and distinct situations found. */
  explored: number;
  cells: number;
  /** How the search went back in time: "save" (World.save) or "replay" (from frame 0); "grid": an exact breadth-first search over a grid puzzle's cells. */
  method: "save" | "replay" | "grid" | "chart";
  /**
   * What the search can't do in this game, so more time won't help: "this game aims with the
   * pointer, and solve only presses keys". Set before the search, whatever it finds.
   */
  limits?: string;
  /** A rhythm chart played note by note: how many notes the inputs press. */
  chart?: { notes: number };
  /**
   * Grid puzzles (gridMove): what the exact search proved. `moves` is the shortest solution's length;
   * `states` every arrangement reached; `deadEnds` how many of those can't be solved any more, and
   * `firstDeadEnd` the shortest way into one (known when every state was reached). `why` says why
   * the grid search wasn't used, when the scene has a grid but the frame search ran instead.
   */
  grid?: { moves?: number; states?: number; deadEnds?: number; firstDeadEnd?: string; why?: string };
  /** Which search found the win: exploring from cells, or the beam that pushes on along long levels. */
  strategy?: "explore" | "beam";
  /** The closest the player came to a goal standing on something (or at all, if it never stood), when there is one. */
  closest?: { frame: number; distance: number; x: number; y: number; z?: number; inputs: string };
  /** Timing windows of each press in the solution (jumps and actions). */
  windows?: TimingWindow[];
  /** A race (a player vehicle on a track): the lap times driven, the best, the place. */
  race?: { laps: number[]; best?: number; place?: number; finished: boolean };
}

interface Cell {
  key: string;
  frame: number;
  /** Decisions from frame 0: index into choices, frames held. */
  path: [number, number][];
  save?: WorldSave;
  chosen: number;
  distance: number;
}

const DEFAULT_BUDGET = 2_000_000;
/** Decisions in one exploration from a cell, and how often the last one is kept. */
const EXPLORE_DECISIONS = 12;
const REPEAT_CHANCE = 0.75;
/** Explorations without a new cell before the search calls the level exhausted. */
const EXHAUSTED_AFTER = 400;
const WINDOW_REACH = 30;
/** Frames the search spends at least on looking for a faster win after the first. */
const REFINE_MIN = 100_000;
/** Frames of exploring without getting closer to the goal before the beam takes a turn. */
const STALL = 40_000;
/** Cells there have to be before the beam takes a turn: few cells and no progress is a small level, or a pit, for exploring to finish. */
const BEAM_CELLS = 1_000;
/** Situations the beam keeps, frames each of its moves lasts, and moves without getting closer before it stops. */
const BEAM_WIDTH = 100;
const BEAM_MOVE = 12;
const BEAM_PATIENCE = 40;
/** A person presses late: a jump from the beam counts only if pressing it this many frames later lands too. */
const SLACK = 6;
/** Frames a jump has to land in. */
const LANDING = 90;

export function solve(make: () => World, options: SolveOptions = {}): SolveResult {
  // A grid puzzle is searched exactly, over cells, not frames.
  const world = make();
  if (!world.gridDef) return solveFrames(make, options);
  const found = gridPuzzle(world.entities, world.gridDef, world.turns);
  let why = options.goal ? "a --goal other than winning" : found.why;
  if (found.puzzle && !options.goal) {
    const answer = solveOnGrid(make, found.puzzle, options);
    if (answer.result) return answer.result;
    why = answer.why;
  }
  if (!findPlayer(world)) throw new Error(cannotPlay(world, why));
  return { ...solveFrames(make, options), grid: { why } };
}

function solveFrames(make: () => World, options: SolveOptions): SolveResult {
  const budget = options.budget ?? DEFAULT_BUDGET;
  const hold = options.hold ?? 6;
  const maxFrames = Math.round((options.maxSeconds ?? 120) * FPS);
  const isGoal = options.goal ?? ((w: World) => w.won);
  const random = mulberry32(options.seed ?? 1);

  let world = make();
  // A race is driven, not explored: a beam along the track (race.ts).
  if (!options.choices && world.canSave && racePlayer(world)) {
    const r = solveRace(make, { budget, deadline: options.deadline, maxSeconds: options.maxSeconds, allowDeaths: options.allowDeaths, goal: options.goal });
    return {
      solved: r.solved,
      inputs: r.inputs,
      frame: r.frame,
      exhausted: false,
      explored: r.explored,
      cells: 0,
      method: "save",
      strategy: "beam",
      windows: [],
      race: { laps: r.laps, best: r.best, place: r.place, finished: r.finished },
    };
  }
  const method = world.canSave ? "save" : "replay";
  const player = findPlayer(world);
  if (!player) {
    // A rhythm chart is its own route: press each note on its beat.
    if (!options.choices && world.entities.some((e) => e.beat && e.beat.chartNotes.length > 0)) return solveChart(make, options);
    throw new Error(cannotPlay(world));
  }
  const playerId = player.id;
  const choices = options.choices ?? defaultChoices(player);
  const startDeaths = world.deaths;
  // Cells about half a player wide: 2D px, 3D metres.
  const quantum = world.dimensions === 3 ? 1 : 16;

  let explored = 0;
  const step = (input: ReadonlySet<Action>) => {
    world.step(input);
    explored++;
  };
  const sets = choices.map((c) => new Set(c) as ReadonlySet<Action>);
  const failed = () => world.lost || (!options.allowDeaths && world.deaths > startDeaths) || !world.get(playerId);

  const cells = new Map<string, Cell>();
  let closest: Cell | undefined;
  let closestGrounded = false;
  /** Frames explored when the search last came closer to the goal. */
  let improved = 0;
  /** The nearest the search had come to the goal then: getting closer counts once it is by a cell. */
  let mark = Infinity;
  /** Records where the player is now. True only for a place never reached before (a faster way to a known one is kept, but isn't new). */
  const enter = (path: [number, number][]): boolean => {
    const p = world.get(playerId);
    if (!p) return false;
    const key = cellKey(world, p, quantum);
    const distance = goalDistance(world, p);
    const known = cells.get(key);
    if (known && known.frame <= world.frame) return false;
    const cell: Cell = { key, frame: world.frame, path: path.slice(), save: method === "save" ? world.save() : undefined, chosen: known?.chosen ?? 0, distance };
    cells.set(key, cell);
    if (options.places) options.places.add(placeKey(p, options.placeSize ?? quantum));
    const grounded = !!p.body?.grounded;
    if (distance < mark - quantum) [improved, mark] = [explored, distance];
    if (!closest || (grounded && !closestGrounded) || (grounded === closestGrounded && distance < closest.distance)) {
      closest = cell;
      closestGrounded = grounded;
    }
    return !known;
  };
  /** Puts the world back at a cell: restore its save, or replay its path on a fresh world. */
  const goTo = (cell: Cell) => {
    if (cell.save) return world.restore(cell.save);
    world = make();
    for (const [choice, frames] of cell.path) for (let i = 0; i < frames; i++) step(sets[choice]!);
  };

  enter([]);
  let win: { path: [number, number][]; frame: number } | undefined;
  /** After the first win, the search goes on this long for a faster one. */
  let refineUntil = Infinity;
  let sinceNew = 0;
  const startDistance = Math.max(1e-9, closest!.distance);
  let strategy: "explore" | "beam" = "explore";
  /** The beam needs saves and a goal to head for. */
  const canBeam = method === "save" && Number.isFinite(closest!.distance);
  let beamReady = canBeam;

  /**
   * Pushes the situations nearest the goal forward together, one per place, keeping `BEAM_WIDTH` of
   * them. Returns the win, if there is one; otherwise its furthest situations become cells.
   */
  const beam = (): { path: [number, number][]; frame: number } | undefined => {
    type State = { save: WorldSave; path: [number, number][]; distance: number; frame: number };
    const placeSize = quantum * 1.5;
    /** For each choice, the same choice without the jump (-1 if there is none). */
    const jumpless = sets.map((set) => {
      const without = new Set(set);
      without.delete("jump");
      return sets.findIndex((other) => other.size === without.size && [...without].every((a) => other.has(a)));
    });
    /** Whether pressing `choice` `late` frames after `save` (holding the rest of it meanwhile) lands safely. */
    const lands = (save: WorldSave, choice: number, late: number): boolean => {
      world.restore(save);
      const rest = jumpless[choice]! >= 0 ? sets[jumpless[choice]!]! : NOTHING;
      for (let f = 0; f < late + LANDING; f++) {
        step(f < late || f >= late + BEAM_MOVE ? rest : sets[choice]!);
        if (isGoal(world)) return true;
        if (failed()) return false;
        if (f >= late + BEAM_MOVE && world.get(playerId)?.body?.grounded) return true;
      }
      return false;
    };
    const start = closest!;
    let states: State[] = [{ save: start.save!, path: start.path.slice(), distance: start.distance, frame: start.frame }];
    let best = start.distance;
    let since = 0;
    while (states.length > 0 && since < BEAM_PATIENCE && explored < budget && !options.deadline?.()) {
      /** Where each move led, kept without a save: saving copies the world, so only the moves kept are saved, played again from their state. */
      const next = new Map<string, { from: State; choice: number; path: [number, number][]; distance: number; frame: number }>();
      for (const state of states) {
        for (let choice = 0; choice < sets.length && explored < budget; choice++) {
          world.restore(state.save);
          // A press from the ground has to work a little late too.
          if (sets[choice]!.has("jump") && world.get(playerId)?.body?.grounded) {
            if (!lands(state.save, choice, SLACK)) continue;
            world.restore(state.save);
          }
          const path = state.path.slice();
          let dead = false;
          for (let f = 0; f < BEAM_MOVE; f++) {
            step(sets[choice]!);
            if (isGoal(world)) {
              extend(path, choice, f + 1);
              return { path, frame: world.frame };
            }
            if (failed()) {
              dead = true;
              break;
            }
          }
          if (dead || world.frame >= maxFrames) continue;
          extend(path, choice, BEAM_MOVE);
          const e = world.get(playerId)!;
          if (options.places) options.places.add(placeKey(e, options.placeSize ?? quantum));
          const rising = Math.sign(Math.round((e.body?.vy ?? 0) / 60));
          const key = `${placeKey(e, placeSize)}|${e.body?.grounded ? 1 : 0}|${rising}`;
          const distance = goalDistance(world, e);
          const known = next.get(key);
          if (known && (known.distance < distance || (known.distance === distance && known.frame <= world.frame))) continue;
          next.set(key, { from: state, choice, path, distance, frame: world.frame });
        }
      }
      states = [...next.values()]
        .sort((a, b) => a.distance - b.distance || a.frame - b.frame)
        .slice(0, BEAM_WIDTH)
        .map((move) => {
          world.restore(move.from.save);
          for (let f = 0; f < BEAM_MOVE; f++) step(sets[move.choice]!);
          return { save: world.save(), path: move.path, distance: move.distance, frame: move.frame };
        });
      const nearest = states[0]?.distance ?? Infinity;
      if (nearest < best - 1e-6) [best, since] = [nearest, 0];
      else since++;
    }
    // Exploring carries on from where the beam got to.
    let grew = false;
    for (const state of states.slice(0, 20)) {
      world.restore(state.save);
      if (enter(state.path)) grew = true;
    }
    if (grew) sinceNew = 0;
    improved = explored;
    return undefined;
  };

  while (explored < Math.min(budget, refineUntil) && !options.deadline?.()) {
    if (beamReady && !win && explored - improved >= STALL && cells.size >= BEAM_CELLS) {
      beamReady = false;
      const found = beam();
      if (found) {
        win = found;
        strategy = "beam";
        break;
      }
      continue;
    }
    // Another turn for the beam once exploring has come closer again.
    if (!beamReady && explored - improved < STALL / 4) beamReady = canBeam;
    const cell = pick([...cells.values()], startDistance, random);
    if (win && cell.frame >= win.frame) {
      cell.chosen++;
      continue;
    }
    cell.chosen++;
    goTo(cell);
    const path = cell.path.slice();
    const weights = towardGoal(world, world.get(playerId)!, choices);
    let choice = weighted(weights, random);
    let grew = false;
    explore: for (let d = 0; d < EXPLORE_DECISIONS && world.frame < Math.min(maxFrames, win?.frame ?? Infinity); d++) {
      if (d > 0 && random() > REPEAT_CHANCE) choice = weighted(weights, random);
      for (let f = 0; f < hold; f++) {
        step(sets[choice]!);
        if (isGoal(world)) {
          extend(path, choice, f + 1);
          if (!win || world.frame < win.frame) {
            if (!win) refineUntil = options.quick ? explored : explored + Math.max(REFINE_MIN, explored);
            win = { path, frame: world.frame };
          }
          break explore;
        }
        if (failed()) break explore;
      }
      extend(path, choice, hold);
      if (enter(path)) grew = true;
    }
    sinceNew = grew ? 0 : sinceNew + 1;
    if (sinceNew >= EXHAUSTED_AFTER) break;
  }

  const limits = keyLimits(player);
  const result: SolveResult = { solved: !!win, exhausted: !win && sinceNew >= EXHAUSTED_AFTER, explored, cells: cells.size, method, ...(limits ? { limits } : {}) };
  if (win) result.strategy = strategy;
  if (closest && Number.isFinite(closest.distance)) {
    goTo(closest);
    const p = world.get(playerId)!;
    result.closest = { frame: closest.frame, distance: round(closest.distance), x: round(p.transform.x), y: round(p.transform.y), ...(world.dimensions === 3 ? { z: round(p.transform.z) } : {}), inputs: format(closest.path, choices) };
  }
  if (!win) return result;
  if (options.quick) {
    result.inputs = format(win.path, choices);
    result.frame = win.frame;
    return result;
  }

  const lost = (w: World) => w.lost || (!options.allowDeaths && w.deaths > startDeaths);
  const simple = simplify(make, win.path, sets, isGoal, lost, win.frame);
  const frames = expand(simple.path, sets);
  // Proof: the solution wins from a fresh world, with nothing but its inputs.
  const proof = make();
  for (const input of frames) proof.step(input);
  if (!isGoal(proof)) throw new Error("solve found inputs that didn't win when replayed: the simulation isn't deterministic.");
  result.inputs = format(simple.path, choices);
  result.frame = simple.frame;
  if (options.windows ?? true) result.windows = measureWindows(make, frames, isGoal, startDeaths, !!options.allowDeaths);
  return result;
}

/** Plays inputs on a world from a save near `from`, and says on which frame they won, if they did. */
class Trial {
  private readonly world: World;
  private readonly saves = new Map<number, WorldSave>();
  private readonly make: () => World;
  private readonly isGoal: (w: World) => boolean;
  private readonly lost: (w: World) => boolean;

  constructor(make: () => World, isGoal: (w: World) => boolean, lost: (w: World) => boolean) {
    this.make = make;
    this.isGoal = isGoal;
    this.lost = lost;
    this.world = make();
    this.initial = this.world.canSave ? this.world.save() : undefined;
  }

  private readonly initial: WorldSave | undefined;

  /** Saves along `frames` every 10 frames, so later trials of variations start close to them. */
  prepare(frames: readonly ReadonlySet<Action>[]): void {
    this.saves.clear();
    if (!this.initial) return;
    const w = this.world;
    w.restore(this.initial);
    this.saves.set(0, this.initial);
    for (let f = 0; f < frames.length; f++) {
      w.step(frames[f]!);
      if ((f + 1) % 10 === 0) this.saves.set(f + 1, w.save());
    }
  }

  /** The win frame of `frames`, which match the prepared inputs before `from`; undefined if they don't win by `limit`. */
  run(frames: readonly ReadonlySet<Action>[], from: number, limit: number): number | undefined {
    let w = this.world;
    let start = Math.floor(Math.max(0, from - 1) / 10) * 10;
    while (start > 0 && !this.saves.has(start)) start -= 10;
    const save = this.saves.get(start);
    if (save) w.restore(save);
    else {
      w = this.make();
      start = 0;
    }
    for (let f = start; f < limit; f++) {
      w.step(frames[f] ?? NOTHING);
      if (this.isGoal(w)) return w.frame;
      if (this.lost(w)) return undefined;
    }
    return undefined;
  }
}

/**
 * Makes a found solution read like a person's: each stretch tries the stretch before or after it,
 * or itself without the jump, and keeps the change when the run still wins as early. Fewer, longer
 * presses are easier to understand and to turn into a test.
 */
function simplify(make: () => World, path: [number, number][], sets: readonly ReadonlySet<Action>[], isGoal: (w: World) => boolean, lost: (w: World) => boolean, frame: number): { path: [number, number][]; frame: number } {
  const trial = new Trial(make, isGoal, lost);
  let best = path.slice();
  let bestFrame = frame;
  trial.prepare(expand(best, sets));
  const without = (choice: number, action: Action) => {
    const wanted = [...sets[choice]!].filter((a) => a !== action).sort().join("+");
    return sets.findIndex((s) => [...s].sort().join("+") === wanted);
  };
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (let i = 0; i < best.length; i++) {
      const [choice] = best[i]!;
      // The same stretch done like its neighbours, like most of the run, with one action fewer, or not at all.
      const candidates = [best[i - 1]?.[0], best[i + 1]?.[0], dominant(best), ...[...sets[choice]!].map((a) => without(choice, a)), -1].filter((c): c is number => c !== undefined && c !== choice && (c >= 0 || c === -1));
      const from = best.slice(0, i).reduce((sum, [, n]) => sum + n, 0);
      for (const candidate of new Set(candidates)) {
        const next = candidate === -1 ? best.filter((_, k) => k !== i) : best.map((s, k) => (k === i ? ([candidate, s[1]] as [number, number]) : s));
        if (next.length === 0) continue;
        const won = trial.run(expand(next, sets), from, bestFrame + 1);
        if (won === undefined || won > bestFrame) continue;
        const merged = merge(next);
        best = merged.slice(0, cut(merged, won));
        bestFrame = won;
        trial.prepare(expand(best, sets));
        changed = true;
        break;
      }
    }
    if (!changed) break;
  }
  return { path: best, frame: bestFrame };
}

/** The choice held for the most frames, ignoring jumps: the run's main direction. */
function dominant(path: [number, number][]): number | undefined {
  const frames = new Map<number, number>();
  for (const [choice, n] of path) frames.set(choice, (frames.get(choice) ?? 0) + n);
  return [...frames].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** Joins neighbouring steps with the same choice. */
function merge(path: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [choice, n] of path) extend(out, choice, n);
  return out;
}

/** How many steps of `path` are needed to reach `frames`, the last one shortened to fit. */
function cut(path: [number, number][], frames: number): number {
  let total = 0;
  for (let i = 0; i < path.length; i++) {
    total += path[i]![1];
    if (total >= frames) {
      path[i] = [path[i]![0], path[i]![1] - (total - frames)];
      return i + 1;
    }
  }
  return path.length;
}

/**
 * For each press in a solution, how many frames earlier or later it can come and still win, all
 * else equal. Uses saves along the solution, so each variation replays only from just before it.
 */
export function measureWindows(make: () => World, frames: readonly ReadonlySet<Action>[], isGoal: (w: World) => boolean, startDeaths = 0, allowDeaths = false): TimingWindow[] {
  const presses: { frame: number; action: Action; end: number }[] = [];
  for (let f = 0; f < frames.length; f++) {
    for (const action of frames[f]!) {
      if (action !== "jump" && action !== "action") continue;
      if (f > 0 && frames[f - 1]!.has(action)) continue;
      let end = f;
      while (end < frames.length && frames[end]!.has(action)) end++;
      presses.push({ frame: f, action, end });
    }
  }
  if (presses.length === 0) return [];
  const base = make();
  const canSave = base.canSave;
  const playerId = findPlayer(base)?.id;
  const limit = frames.length + 3 * FPS;

  // The run as it is: a save every 10 frames, and where the player landed and what it picked up.
  const saves = new Map<number, WorldSave>();
  const landings: { frame: number; on: string | undefined; y: number }[] = [];
  const pickups: { frame: number; item: string }[] = [];
  const progress: { frame: number; kind: string }[] = [];
  let wonAt = Infinity;
  for (let f = 0; f < limit && !base.over; f++) {
    if (canSave && f % 10 === 0) saves.set(f, base.save());
    const seen = base.events.length;
    base.step(frames[f] ?? NOTHING);
    for (const event of base.events.slice(seen)) {
      if (event.type === "land" && event.entity === playerId) {
        const p = base.get(playerId)!;
        landings.push({ frame: base.frame, on: p.body?.standingOn?.id, y: p.transform.y });
      }
      if (event.type === "collect" && event.entity === playerId) pickups.push({ frame: base.frame, item: event.item });
      const kind = progressKind(event, playerId);
      if (kind) progress.push({ frame: base.frame, kind });
    }
    if (isGoal(base) && wonAt === Infinity) wonAt = base.frame;
  }

  /**
   * What a press achieved, judged the way a person would: a jump worked if it lands on the same
   * thing, picking up the same things on the way, without dying. Being a frame off shouldn't count
   * against a press just because the rest of a recorded route no longer lines up: a person adjusts.
   * A press whose run reaches the goal before landing is judged by the goal.
   */
  const outcome = (press: { frame: number; end: number }) => {
    const landing = landings.find((l) => l.frame > press.frame + 1);
    if (!landing || landing.frame >= wonAt) return undefined;
    const items = pickups.filter((p) => p.frame > press.frame && p.frame <= landing.frame).map((p) => p.item);
    return { landing, items };
  };
  /** The kinds of progress the run as it is made in these frames: what a press there was for. */
  const madeBetween = (from: number, to: number) => new Set(progress.filter((p) => p.frame >= from && p.frame <= to).map((p) => p.kind));

  /** Undefined when the variant still works; otherwise why it doesn't. */
  const succeeds = (variant: readonly ReadonlySet<Action>[], from: number, press: { frame: number; end: number }, by: number): string | undefined => {
    const goal = outcome(press);
    let world: World;
    let start = 0;
    if (canSave) {
      start = Math.floor(Math.max(0, from - 1) / 10) * 10;
      world = base;
      world.restore(saves.get(start)!);
    } else {
      world = make();
    }
    const deaths = world.deaths;
    // A press that doesn't jump onto something (a shot, a swing, a talk) is judged by what follows it
    // for a moment: a person reacts to what they see, so a replay that drifts later proves nothing.
    const horizon = Math.max(press.frame, press.frame + by) + REACTION;
    const wantedKinds = goal ? undefined : madeBetween(Math.min(press.frame, press.frame + by), horizon);
    const until = goal ? goal.landing.frame + FPS : Math.min(limit, horizon + 1);
    const wanted = new Set(goal?.items);
    const madeKinds = new Set<string>();
    for (let f = start; f < until; f++) {
      const seen = world.events.length;
      world.step(variant[f] ?? NOTHING);
      if (isGoal(world)) return undefined;
      if (world.lost) return `the game was lost at ${seconds(world.frame)}`;
      if (!allowDeaths && world.deaths > Math.max(deaths, startDeaths)) return `the player died at ${seconds(world.frame)}`;
      for (const event of world.events.slice(seen)) {
        const kind = progressKind(event, playerId);
        if (kind && world.frame >= Math.min(press.frame, press.frame + by)) madeKinds.add(kind);
      }
      if (!goal || world.frame <= press.frame + by + 1) continue;
      for (const event of world.events.slice(seen)) {
        if (event.type === "collect" && event.entity === playerId) wanted.delete(event.item);
        if (event.type === "land" && event.entity === playerId) {
          const p = world.get(playerId!)!;
          // The same thing, or (when either stood on an edge the ground probe missed) the same height.
          const on = p.body?.standingOn?.id;
          const same = on !== undefined && goal.landing.on !== undefined ? on === goal.landing.on : Math.abs(p.transform.y - goal.landing.y) < (p.body?.height ?? 0) / 4;
          if (wanted.size > 0) return `it missed ${[...wanted].join(", ")} on the way`;
          return same ? undefined : `it landed somewhere else at ${seconds(world.frame)}`;
        }
      }
    }
    if (goal) return "it never landed where the route did";
    if (!wantedKinds) return "it didn't reach the goal";
    // Reached the end of the moment alive: it worked if it did what the press was there to do.
    const missed = [...wantedKinds].filter((k) => !madeKinds.has(k));
    return missed.length > 0 ? `no ${missed.join(", ")} followed it` : undefined;
  };

  // Presses after the win changed nothing (and have no save to start from).
  return presses.filter((press) => press.frame < wonAt).map((press) => {
    const { frame, action, end } = press;
    // This press moved by `by` frames; every other press stays where it was. The pointer and the look
    // stay on every frame: moving a press doesn't move the aim.
    const shifted = (by: number) => {
      const variant = frames.map((set, f) => {
        const copy = withInput(set, { pointer: pointerOf(set), look: lookOf(set) }) as Set<Action>;
        if (f >= frame && f < end) copy.delete(action);
        return copy;
      });
      for (let f = frame + by; f < end + by; f++) if (f >= 0) ((variant[f] as Set<Action> | undefined) ?? (variant[f] = new Set())).add(action);
      return variant;
    };
    let why: string | undefined;
    // A press on the very first frame can't be earlier: holding it before the start is the same press.
    let early = frame === 0 ? WINDOW_REACH : 0;
    while (early < WINDOW_REACH && frame - early - 1 >= 0) {
      const failed = succeeds(shifted(-(early + 1)), frame - early - 1, press, -(early + 1));
      if (failed) {
        if (early === 0) why = `pressed 1 frame early, ${failed}`;
        break;
      }
      early++;
    }
    let late = 0;
    while (late < WINDOW_REACH) {
      const failed = succeeds(shifted(late + 1), frame, press, late + 1);
      if (failed) {
        if (late === 0) why = `pressed 1 frame late, ${failed}`;
        break;
      }
      late++;
    }
    const width = early + late + 1;
    return { frame, action, early, late, width, ...(why && width <= 6 ? { why } : {}) };
  });
}

/** Frames after a press (a shot, a swing) in which it has to do what it did in the route: 1.5 s. */
const REACTION = 90;

/** Progress a press can be for: something picked up, talked to, opened, beaten, cleared. */
function progressKind(event: World["events"][number], playerId: string | undefined): string | undefined {
  switch (event.type) {
    case "collect":
    case "pickup":
    case "talk":
    case "unlock":
    case "checkpoint":
    case "waveclear":
    case "lap":
      return event.type;
    case "dead":
      return event.entity === playerId ? undefined : "kill";
    case "custom":
      return event.name;
    default:
      return undefined;
  }
}

function seconds(frame: number): string {
  return `${(frame / FPS).toFixed(2)}s`;
}

const NOTHING: ReadonlySet<Action> = new Set();

/**
 * The exact grid search, then the proof: its inputs played in the real world must win. Scripts can
 * change the rules, so a scene whose scripts run every frame or on clicks only trusts a win it saw.
 */
function solveOnGrid(make: () => World, puzzle: GridPuzzle, options: SolveOptions): { result?: SolveResult; why?: string } {
  const found = solveGridPuzzle(puzzle, { budget: options.budget, deadline: options.deadline });
  const grid: NonNullable<SolveResult["grid"]> = {
    ...(found.moves ? { moves: found.moves.length } : {}),
    states: found.states,
    ...(found.deadEnds !== undefined ? { deadEnds: found.deadEnds } : {}),
    ...(found.firstDeadEnd && found.firstDeadEnd.length > 0 ? { firstDeadEnd: found.firstDeadEnd.join(", ") } : {}),
  };
  const world = make();
  const scripted = world.entities.some((e) => e.script && (e.script.module.update || e.script.module.touch || e.script.module.click));
  if (!found.solved) {
    if (scripted) return { why: "the exact search found no solution, but scripts may change the rules" };
    return { result: { solved: false, exhausted: found.exhausted, explored: found.states, cells: found.states, method: "grid", grid } };
  }
  const inputs = gridInputs(found.moves!, puzzle);
  const script = InputScript.parse(inputs);
  for (let f = 0; f < script.totalFrames + 120 && !world.over; f++) world.step(script.at(f));
  if (!world.won) return { why: "the exact search's solution didn't win when played (scripts change the rules?)" };
  return { result: { solved: true, inputs, frame: world.frame, exhausted: found.exhausted, explored: found.states, cells: found.states, method: "grid", grid, windows: [] } };
}

/** What to do instead, for every kind of game solve can't search. */
const INSTEAD =
  'Prove a win with an autopilot instead: a small Node script that plays the scene (openGame from "@ludra/cli/game" loads it, scripts and physics included, and makes Worlds), decides the inputs as it goes and prints them, pasted into a test that asserts "won == true" (see "Finding winning inputs" in the make-games skill). `ludra fuzz` still plays it at random, and `ludra play --json` shows the state to plan from.';

/** Why solve can't search this scene, by the kind of game it is, and what to do instead. */
export function cannotPlay(world: World, gridWhy?: string): string {
  const es = world.entities;
  if (es.some((e) => e.flight && e.body)) return `solve can't fly a plane yet (flight): its search steers walkers, characters and cars. ${INSTEAD}`;
  if (es.some((e) => e.gridMove?.player) && gridWhy) {
    const turns = /on their own|turns/.test(gridWhy);
    return `solve can't search this grid game: ${gridWhy}.${turns ? " A turn-based game whose monsters move (ai or turns) needs a plan that reacts to them, or a route computed by the game's own rules." : ""} ${INSTEAD}`;
  }
  if (es.some((e) => interactive(e))) return `solve can't play a game played with the pointer yet (clicks and drags: cards, match-3, tower defense, strategy, point-and-click): it presses keys. ${INSTEAD}`;
  return `solve needs something to steer: an entity with platformer, topdown, character, a vehicle, a gridMove player, or a beat chart. ${INSTEAD}`;
}

/** What a player that aims with the pointer or the mouse look can't do in a key-only search. */
function keyLimits(player: Entity): string | undefined {
  if (player.shooter?.aim === "pointer") return "this game aims with the pointer, and solve only presses keys, so it can't aim: more time won't help. Write an autopilot that moves the pointer (see the skill's \"Finding winning inputs\"), or try --goal for a part that needs no aiming";
  if (player.character?.look === "pointer") return "this player turns with the mouse (look: pointer), and solve only presses keys: it can't turn. Use \"look\": \"stick\" while searching, or an autopilot that writes look: inputs";
  return undefined;
}

/**
 * A rhythm chart, solved: each note pressed on its own frame, notes on the same frame together.
 * The proof is the same as any route's: played from the start, the chart must be cleared (or the goal met).
 */
function solveChart(make: () => World, options: SolveOptions): SolveResult {
  const isGoal = options.goal ?? ((w: World) => w.won);
  const world = make();
  const chart = world.entities.find((e) => e.beat && e.beat.chartNotes.length > 0)!.beat!;
  // A note's time is judged against the world's time after the step that presses it.
  const tries = [0, -1, 1];
  for (const shift of tries) {
    const byFrame = new Map<number, Set<Action>>();
    for (const n of chart.chartNotes) {
      const frame = Math.max(0, Math.round(n.time * FPS) - 1 + shift);
      const set = byFrame.get(frame) ?? new Set<Action>();
      set.add(n.lane);
      byFrame.set(frame, set);
    }
    const parts: string[] = [];
    let at = 0;
    for (const frame of [...byFrame.keys()].sort((a, b) => a - b)) {
      if (frame > at) parts.push(`wait:${frame - at}f`);
      parts.push(`${[...byFrame.get(frame)!].join("+")}:1f`);
      at = frame + 1;
    }
    const inputs = parts.join(", ");
    const proof = make();
    const script = InputScript.parse(inputs);
    const last = Math.round((chart.chartNotes[chart.chartNotes.length - 1]!.time + 3) * FPS);
    let explored = 0;
    for (let f = 0; f < last && !proof.over && !isGoal(proof); f++) {
      proof.step(script.at(f));
      explored++;
    }
    const tally = proof.entities.find((e) => e.beat)?.beat?.tally;
    if (isGoal(proof) && tally && tally.miss === 0) {
      return { solved: true, inputs, frame: proof.frame, exhausted: false, explored, cells: 0, method: "chart", windows: [], chart: { notes: chart.chartNotes.length } };
    }
  }
  return { solved: false, exhausted: false, explored: 0, cells: 0, method: "chart", chart: { notes: chart.chartNotes.length }, limits: "pressing every note on its beat didn't clear the chart: does the chart's \"clear\" ask for more than every note, or does a script decide the win?" };
}

export function findPlayer(world: World): Entity | undefined {
  return world.entities.find((e) => e.platformer || e.character || (e.topdown && e.body?.type !== "static") || (e.vehicle && !e.driver && e.body));
}

/** What a player can do at once, by how it is controlled. */
export function defaultChoices(player: Entity): Action[][] {
  // A player that fights (shooter, melee) presses its trigger too, alone and on the move.
  const triggers = [player.shooter?.trigger, player.melee?.trigger].flatMap((t) => (t === undefined || t === "always" ? [] : [(t || "action") as Action]));
  const trigger = triggers.find((t) => t !== "jump");
  if (player.platformer) {
    const moves: Action[][] = [[], ["right"], ["left"], ["jump"], ["right", "jump"], ["left", "jump"]];
    return trigger ? [...moves, [trigger], ["right", trigger], ["left", trigger]] : moves;
  }
  const moves: Action[][] = [[], ["up"], ["down"], ["left"], ["right"], ["up", "left"], ["up", "right"], ["down", "left"], ["down", "right"]];
  if (player.character) return [...moves, ...moves.map((m) => [...m, "jump" as Action]), ...(trigger ? moves.map((m) => [...m, trigger]) : [])];
  // A plane: pitch and bank, with the throttle (jump) open or eased.
  if (player.flight) return [[], ["up"], ["down"], ["left"], ["right"], ["up", "left"], ["up", "right"], ["down", "left"], ["down", "right"], ["jump"], ["jump", "left"], ["jump", "right"], ["jump", "up"], ["action"]];
  if (player.vehicle) return [[], ["up"], ["up", "left"], ["up", "right"], ["down"], ["down", "left"], ["down", "right"], ["up", "action", "left"], ["up", "action", "right"], ["up", "jump"]];
  if (trigger) return [...moves, ...moves.slice(1).map((m) => [...m, trigger]), [trigger]];
  return [...moves, ["action"]];
}

function cellKey(world: World, p: Entity, q: number): string {
  const t = p.transform;
  const parts = [Math.floor(t.x / q), Math.floor(t.y / q)];
  if (world.dimensions === 3) parts.push(Math.floor(t.z / q));
  let states = "";
  for (const e of world.entities) if (Object.keys(e.state).length > 0) states += `${e.id}=${JSON.stringify(e.state)};`;
  // Health is part of where a fight is: the same place with less of it is not the same place.
  for (const e of world.entities) if (e.health) states += `${e.id}♥${e.health.current};`;
  return `${parts.join(",")}|${p.body?.grounded ? 1 : 0}|${world.score}|${world.entities.length}|${hash(states)}`;
}

function goalDistance(world: World, p: Entity): number {
  let best = Infinity;
  for (const e of world.entities) {
    if (!e.goal) continue;
    const dx = e.transform.x - p.transform.x;
    const dy = e.transform.y - p.transform.y;
    const dz = e.transform.z - p.transform.z;
    best = Math.min(best, Math.sqrt(dx * dx + dy * dy + dz * dz));
  }
  return best;
}

/**
 * How likely each choice is: every one stays possible (a key may lie behind the player), but
 * moving toward the nearest goal is picked about three times as often as moving away.
 */
function towardGoal(world: World, p: Entity, choices: readonly (readonly Action[])[]): number[] {
  let goal: Entity | undefined;
  let best = Infinity;
  for (const e of world.entities) {
    if (!e.goal) continue;
    const d = Math.hypot(e.transform.x - p.transform.x, e.transform.y - p.transform.y, e.transform.z - p.transform.z);
    if (d < best) [best, goal] = [d, e];
  }
  if (!goal || best === 0) return choices.map(() => 1);
  // Screen directions: 2D +x right; 3D up walks to -z.
  const dx = (goal.transform.x - p.transform.x) / best;
  const dz = world.dimensions === 3 ? (goal.transform.z - p.transform.z) / best : 0;
  return choices.map((actions) => {
    const mx = (actions.includes("right") ? 1 : 0) - (actions.includes("left") ? 1 : 0);
    const mz = world.dimensions === 3 ? (actions.includes("down") ? 1 : 0) - (actions.includes("up") ? 1 : 0) : 0;
    const length = Math.hypot(mx, mz);
    const along = length === 0 ? 0 : (mx * dx + mz * dz) / length;
    return 2 + 1.5 * along;
  });
}

function weighted(weights: readonly number[], random: () => number): number {
  let r = random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i]!;
    if (r <= 0) return i;
  }
  return weights.length - 1;
}

/** Cells tried less, and closer to a goal, are picked more often. */
function pick(cells: Cell[], startDistance: number, random: () => number): Cell {
  let total = 0;
  const weights = cells.map((c) => {
    const progress = Number.isFinite(c.distance) ? Math.max(0, 1 - c.distance / startDistance) : 0;
    const w = (1 / Math.sqrt(1 + c.chosen)) * (1 + 4 * progress * progress);
    total += w;
    return w;
  });
  let r = random() * total;
  for (let i = 0; i < cells.length; i++) {
    r -= weights[i]!;
    if (r <= 0) return cells[i]!;
  }
  return cells[cells.length - 1]!;
}

/** Adds frames to a path. Steps are replaced, never changed: cells share them. */
export function extend(path: [number, number][], choice: number, frames: number): void {
  const last = path[path.length - 1];
  if (last && last[0] === choice) path[path.length - 1] = [choice, last[1] + frames];
  else path.push([choice, frames]);
}

function expand(path: [number, number][], sets: readonly ReadonlySet<Action>[]): ReadonlySet<Action>[] {
  const frames: ReadonlySet<Action>[] = [];
  for (const [choice, n] of path) for (let i = 0; i < n; i++) frames.push(sets[choice]!);
  return frames;
}

/** A path as `--inputs` text: seconds when they are exact tenths, frames ("7f") otherwise. */
export function format(path: [number, number][], choices: readonly (readonly Action[])[]): string {
  return path
    .map(([choice, frames]) => {
      const name = choices[choice]!.length > 0 ? choices[choice]!.join("+") : "wait";
      const duration = frames % 6 === 0 ? `${frames / FPS}s` : `${frames}f`;
      return `${name}:${duration}`;
    })
    .join(", ");
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}

/** A place as "x,y,z" cells of `size`. */
export function placeKey(p: Entity, size: number): string {
  return `${Math.floor(p.transform.x / size)},${Math.floor(p.transform.y / size)},${Math.floor(p.transform.z / size)}`;
}
