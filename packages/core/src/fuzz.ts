import { InputScript } from "./input.ts";
import { ScriptError } from "./script.ts";
import { defaultChoices, extend, findPlayer, mulberry32, placeKey, solve } from "./solve.ts";
import { FPS } from "./time.ts";
import type { Action } from "./types.ts";
import type { Entity, World } from "./world.ts";
import { DIRECTIONS, framesPerCell, gridPuzzle, isMover, solveGridPuzzle } from "./grid.ts";
import { interactive, uiBox } from "./ui.ts";

/**
 * `fuzz` plays a game many times with random inputs, the way a careless player would, and reports
 * what goes wrong: scripts that crash (with the inputs that make them), places the player can get
 * into but never out of (softlocks), and where and how players die. Every session is seeded, so a
 * finding comes with inputs that reproduce it exactly.
 */

export interface FuzzOptions {
  /** Random sessions to play. Default 200. */
  sessions?: number;
  /** Longest session, in seconds. Default 60. */
  seconds?: number;
  /**
   * Most frames simulated in all, counting random sessions and the searches behind the softlock
   * checks. Unlike a deadline, it stops at the same place on a busy machine as on an idle one, so
   * the findings don't depend on load. Default: no limit.
   */
  work?: number;
  /** Returns true when time is up. Results then depend on how fast the machine is: prefer `work`. */
  deadline?: () => boolean;
  /** Seeds the random inputs. Default 1. */
  seed?: number;
  /** Look for softlocks: from each new place, can the game still be won? Default true when the scene has a goal. */
  softlocks?: boolean;
  /** Frames the softlock check may search from one place before it gives up (and reports nothing). Default 60,000. */
  checkBudget?: number;
  /** Frames the first search for a win may take (softlocks are only looked for once a win is found). Default 5 × checkBudget. */
  startBudget?: number;
  /** Returns true when the first search for a win must stop, leaving time to play. Default: `deadline`. */
  startDeadline?: () => boolean;
  /** The action sets to press. Default: from the player's controller. */
  choices?: readonly (readonly Action[])[];
}

export interface FuzzFinding {
  /** Inputs from frame 0 that reproduce it. */
  inputs: string;
  frame: number;
  x: number;
  y: number;
  z?: number;
}

export interface FuzzResult {
  sessions: number;
  frames: number;
  /** Sessions that reached a goal by chance. */
  wins: number;
  /** Distinct places the player reached. */
  cells: number;
  /** Script errors, one per distinct message. */
  crashes: (FuzzFinding & { message: string })[];
  /** Places from which no way to win exists (the search ran out of new places), one per area. */
  softlocks: FuzzFinding[];
  /**
   * Deaths by cause, with the places they happen most. Things spawned during play (a wave's wasps)
   * are counted together by name: "wave2-wasp (spawned)".
   */
  deaths: { cause: string; count: number; places: { x: number; y: number; z?: number; count: number }[] }[];
  /**
   * Death loops: the player died again and again at one place, each death soon after the last (a
   * respawn inside a hazard, a chaser camping the start). A trap, not difficulty: one per cause and place.
   */
  deathLoops: (FuzzFinding & { cause: string; deaths: number })[];
  /**
   * Whether the level can be won from the start at all (a quick solve first): false means it can't,
   * and softlocks aren't looked for. Undefined when that search ran out of budget.
   */
  winnable?: boolean;
  /** True when the deadline cut the sessions short. */
  outOfTime: boolean;
  /** True when the `work` budget ran out before every session was played. */
  outOfWork: boolean;
  /** Frames simulated in all: sessions plus softlock searches. */
  work: number;
  /** Scenes with "waves": how many sessions reached each wave (from 1) and how many cleared it. */
  waves?: { wave: number; reached: number; cleared: number }[];
  /**
   * Pointer and grid games (no platformer or topdown player): how random clicks, drags and grid
   * moves went. `deadEnds`: grid puzzle arrangements random play reached that can't be solved any
   * more (normal in a push puzzle with undo and restart; a bug in one without), with one example.
   */
  pointer?: { clicks: number; drags: number; moves: number; deadEnds: number; deadEnd?: FuzzFinding; events: Record<string, number> };
  /**
   * Rhythm games (a beat chart and no one to steer): random mashing of the chart's lanes. `hit`: the
   * share of notes it hit (perfect or good) on average, and in its best session.
   */
  chart?: { notes: number; lanes: string[]; hit: number; best: number; wins: number };
  /** The game's goal is a `goal` entity (so a win means reaching a place). False: a script decides it. */
  hasGoal: boolean;
}

/** Deaths in a row, each this soon after the last, at one place: a death loop. */
const LOOP_DEATHS = 5;
const LOOP_GAP = 30;

export function fuzz(make: () => World, options: FuzzOptions = {}): FuzzResult {
  const sessions = options.sessions ?? 200;
  const maxFrames = Math.round((options.seconds ?? 60) * FPS);
  const random = mulberry32(options.seed ?? 1);
  const probe = make();
  // A plane is steered like any player, though solve can't fly it (and so can't check softlocks).
  const searchable = findPlayer(probe);
  const player = searchable ?? probe.entities.find((e) => e.flight && e.body);
  if (!player) {
    if (probe.entities.some((e) => interactive(e) || e.gridMove?.player)) return fuzzByPointer(make, options);
    if (probe.entities.some((e) => e.beat && e.beat.chartNotes.length > 0)) return fuzzByChart(make, options);
    throw new Error("fuzz needs something to play: a player (platformer, topdown, character, flight or a vehicle), a gridMove player, things the pointer clicks (clickable, ui buttons), or a beat chart with notes.");
  }
  const playerId = player.id;
  const choices = options.choices ?? defaultChoices(player);
  const sets = choices.map((c) => new Set(c) as ReadonlySet<Action>);
  const hasGoal = probe.entities.some((e) => e.goal);
  let checkSoftlocks = (options.softlocks ?? hasGoal) && probe.canSave && !!searchable;
  let winnable: boolean | undefined;
  const work = options.work ?? Infinity;
  let spent = 0;
  /** A search's budget: its own, or what is left of `work` if that is less. */
  const allow = (budget: number) => Math.max(0, Math.min(budget, work - spent));
  if (checkSoftlocks) {
    // A softlock is a place the game can't be won from: that only means something if it can be won at all.
    const start = solve(make, { quick: true, budget: allow(options.startBudget ?? (options.checkBudget ?? 60_000) * 5), deadline: options.startDeadline ?? options.deadline });
    spent += start.explored;
    winnable = start.solved ? true : start.exhausted ? false : undefined;
    checkSoftlocks = start.solved;
  }
  const quantum = probe.dimensions === 3 ? 1 : 16;

  const result: FuzzResult = { sessions: 0, frames: 0, wins: 0, cells: 0, crashes: [], softlocks: [], deaths: [], deathLoops: [], hasGoal, ...(winnable !== undefined ? { winnable } : {}), outOfTime: false, outOfWork: false, work: 0 };
  const waves = probe.waveDefs.map((_, i) => ({ wave: i + 1, reached: 0, cleared: 0 }));
  const causeOf = causeNames(probe);
  /** Death loops found, by cause and place, so one trap is reported once. */
  const loops = new Set<string>();
  const seen = new Set<string>();
  const checked = new Set<string>();
  /** Every place inside a softlock found so far, so one trap is reported once. */
  const trapped = new Set<string>();
  /** Places a win was found from (by a check or a lucky session): no need to check them again. */
  const free = new Set<string>();
  const crashMessages = new Set<string>();
  const deaths = new Map<string, Map<string, { x: number; y: number; z?: number; count: number }>>();

  for (let s = 0; s < sessions; s++) {
    if (options.deadline?.()) {
      result.outOfTime = true;
      break;
    }
    if (spent >= work) {
      result.outOfWork = true;
      break;
    }
    result.sessions++;
    const world = make();
    const path: [number, number][] = [];
    let eventsSeen = 0;
    /** This session's deaths in a row at one place, each soon after the last. */
    let streak: { frame: number; x: number; y: number; z?: number; cause: string; count: number } | undefined;
    try {
      while (world.frame < maxFrames && !world.over && spent < work && !options.deadline?.()) {
        // Hold one choice for 0.05 to 0.5 s, like someone mashing keys.
        const choice = Math.floor(random() * sets.length);
        const hold = 3 + Math.floor(random() * 28);
        // Recorded before it is played, so a crash halfway through still has the inputs that led to it.
        extend(path, choice, hold);
        for (let f = 0; f < hold && !world.over; f++) {
          world.step(sets[choice]!);
          result.frames++;
          spent++;
        }
        for (; eventsSeen < world.events.length; eventsSeen++) {
          const event = world.events[eventsSeen]!;
          if (event.type === "wave") waves[event.wave - 1]!.reached++;
          if (event.type === "waveclear") waves[event.wave - 1]!.cleared++;
          if (event.type !== "die") continue;
          const cause = causeOf(event.cause);
          const at = { x: snap(event.x, quantum), y: snap(event.y, quantum), ...(world.dimensions === 3 ? { z: snap(event.z ?? 0, quantum) } : {}) };
          const byPlace = deaths.get(cause) ?? new Map();
          const key = `${at.x},${at.y},${at.z ?? ""}`;
          byPlace.set(key, { ...at, count: (byPlace.get(key)?.count ?? 0) + 1 });
          deaths.set(cause, byPlace);
          const frame = Math.round(event.time * FPS);
          const near = streak && frame - streak.frame <= LOOP_GAP && Math.abs(event.x - streak.x) <= 2 * quantum && Math.abs(event.y - streak.y) <= 2 * quantum && Math.abs((event.z ?? 0) - (streak.z ?? 0)) <= 2 * quantum;
          streak = near ? { ...streak!, frame, count: streak!.count + 1 } : { frame, x: event.x, y: event.y, ...(event.z !== undefined ? { z: event.z } : {}), cause, count: 1 };
          const loopKey = `${cause}|${key}`;
          if (streak.count === LOOP_DEATHS && !loops.has(loopKey)) {
            loops.add(loopKey);
            const p = world.get(playerId) ?? player;
            result.deathLoops.push({ ...finding(world, p, path, choices), x: Math.round(event.x * 100) / 100, y: Math.round(event.y * 100) / 100, cause, deaths: streak.count });
          }
        }
        if (world.won) result.wins++;
        const p = world.get(playerId);
        if (!p || world.over) break;
        const key = cellOf(world, p, quantum);
        seen.add(key);
        if (!checkSoftlocks || checked.has(key) || !p.body?.grounded) continue;
        checked.add(key);
        const place = placeKey(p, quantum);
        if (trapped.has(place) || free.has(place)) continue;
        const check = isStuck(make, world, allow(options.checkBudget ?? 60_000), trapped, free, quantum, options.deadline);
        spent += check.explored;
        if (check.stuck) result.softlocks.push(finding(world, p, path, choices));
      }
    } catch (err) {
      if (!(err instanceof ScriptError)) throw err;
      const cause = err.cause instanceof Error ? err.cause.message : err.message.replace(/frame \d+/, "");
      const crashKey = `${err.src}|${err.hook}|${cause}`;
      if (!crashMessages.has(crashKey)) {
        crashMessages.add(crashKey);
        const p = world.get(playerId) ?? player;
        result.crashes.push({ ...finding(world, p, path, choices), message: err.message });
      }
    }
  }

  result.cells = seen.size;
  result.work = spent;
  if (waves.length > 0) result.waves = waves;
  result.deaths = [...deaths]
    .map(([cause, places]) => ({ cause, count: [...places.values()].reduce((sum, p) => sum + p.count, 0), places: [...places.values()].sort((a, b) => b.count - a.count).slice(0, 5) }))
    .sort((a, b) => b.count - a.count);
  return result;
}

/**
 * Random play for games played with the pointer or on a grid: click what can be clicked (and
 * sometimes nothing), drag what can be dragged onto what takes it (or anywhere), press the grid's
 * directions. Every step is an input-script segment, so a finding's inputs replay it exactly.
 */
function fuzzByPointer(make: () => World, options: FuzzOptions): FuzzResult {
  const sessions = options.sessions ?? 200;
  const maxFrames = Math.round((options.seconds ?? 60) * FPS);
  const random = mulberry32(options.seed ?? 1);
  const work = options.work ?? Infinity;
  const probe = make();
  const result: FuzzResult = { sessions: 0, frames: 0, wins: 0, cells: 0, crashes: [], softlocks: [], deaths: [], deathLoops: [], hasGoal: probe.entities.some((e) => e.goal), outOfTime: false, outOfWork: false, work: 0 };
  const stats = { clicks: 0, drags: 0, moves: 0, deadEnds: 0, events: {} } as NonNullable<FuzzResult["pointer"]>;
  const waves = probe.waveDefs.map((_, i) => ({ wave: i + 1, reached: 0, cleared: 0 }));
  const puzzle = gridPuzzle(probe.entities, probe.gridDef, probe.turns).puzzle;
  const start = puzzle ? solveGridPuzzle(puzzle, { budget: 200_000, deadline: options.deadline }) : undefined;
  const solvable = start?.solved ?? false;
  const seen = new Set<string>();
  const judged = new Map<string, boolean>();
  const crashes = new Set<string>();
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const r = (v: number) => Math.round(v);

  /** The next random thing to do, as an input-script segment. */
  const next = (world: World): string => {
    const options: (() => string)[] = [];
    const player = world.entities.find((e) => e.gridMove?.player && !e.removed);
    if (player) {
      const slides = world.entities.some((e) => e.gridMove?.slide);
      const wait = framesPerCell(player.gridMove!) * (slides ? Math.max(world.gridDef?.columns ?? 1, world.gridDef?.rows ?? 1) : 1) + 1;
      options.push(() => {
        stats.moves++;
        return `${pick(DIRECTIONS).action}:1f, wait:${wait}f`;
      });
    }
    const targets = world.entities.filter(interactive);
    const placeOf = (e: Entity) => {
      if (e.ui) {
        const b = uiBox(e.ui, world.view);
        return `screen:${r(b.x + b.w / 2)},${r(b.y + b.h / 2)}`;
      }
      return `${r(e.transform.x)},${r(e.transform.y)}`;
    };
    if (targets.length > 0) {
      options.push(() => {
        stats.clicks++;
        return `click:${placeOf(pick(targets))}, wait:3f`;
      });
      // Strategy games select by drawing a box round units: drag across one, from corner to corner.
      const selectable = targets.filter((e) => e.clickable?.select && !e.ui);
      if (selectable.length > 0) {
        options.push(() => {
          stats.drags++;
          const e = pick(selectable);
          const reach = 30 + random() * 90;
          return `drag:${r(e.transform.x - reach)},${r(e.transform.y - reach)}>${r(e.transform.x + reach)},${r(e.transform.y + reach)}:0.2s, wait:2f`;
        });
      }
      const draggable = targets.filter((e) => e.clickable?.drag && !e.ui);
      if (draggable.length > 0) {
        options.push(() => {
          stats.drags++;
          const e = pick(draggable);
          const onto = world.entities.filter((t) => t !== e && !t.ui && (t.pile || interactive(t)));
          const view = world.screenView();
          const to = onto.length > 0 && random() < 0.8 ? pick(onto) : undefined;
          const x = to ? to.transform.x : view.x + random() * (world.view.width / view.zoom);
          const y = to ? to.transform.y : view.y + random() * (world.view.height / view.zoom);
          return `drag:${r(e.transform.x)},${r(e.transform.y)}>${r(x)},${r(y)}:0.2s, wait:2f`;
        });
      }
    }
    // Sometimes a click on nothing in particular: the ground, a gap between buttons (in games the pointer plays).
    if (targets.length > 0 || !player) options.push(() => {
      stats.clicks++;
      const view = world.screenView();
      return `click:${r(view.x + random() * (world.view.width / view.zoom))},${r(view.y + random() * (world.view.height / view.zoom))}, wait:3f`;
    });
    return pick(options)();
  };

  const keyOf = (world: World) =>
    JSON.stringify([world.entities.filter(isMover).map((e) => [e.id, e.gridMove.col, e.gridMove.row]), world.interaction.piles, world.interaction.selected, world.score]);
  const where = (world: World): { x: number; y: number } => {
    const p = world.entities.find((e) => e.gridMove?.player);
    return p ? { x: p.transform.x, y: p.transform.y } : { x: world.pointer.x, y: world.pointer.y };
  };

  for (let s = 0; s < sessions; s++) {
    if (options.deadline?.()) {
      result.outOfTime = true;
      break;
    }
    if (result.work >= work) {
      result.outOfWork = true;
      break;
    }
    result.sessions++;
    const world = make();
    const played: string[] = [];
    try {
      while (world.frame < maxFrames && !world.over && result.work < work && !options.deadline?.()) {
        const segment = next(world);
        played.push(segment);
        const script = InputScript.parse(segment);
        const before = world.events.length;
        for (let f = 0; f < script.totalFrames && !world.over; f++) {
          world.step(script.at(f));
          result.frames++;
          result.work++;
        }
        // What random clicking did: built, selected, dealt, ordered.
        for (const event of world.events.slice(before)) {
          const name = event.type === "custom" ? event.name : event.type;
          stats.events[name] = (stats.events[name] ?? 0) + 1;
          if (event.type === "wave") waves[event.wave - 1]!.reached++;
          if (event.type === "waveclear") waves[event.wave - 1]!.cleared++;
        }
        if (world.won) result.wins++;
        const key = keyOf(world);
        seen.add(key);
        if (!puzzle || !solvable || judged.has(key)) continue;
        const now = gridPuzzle(world.entities, world.gridDef, world.turns).puzzle;
        const dead = now ? !solveGridPuzzle(now, { budget: 50_000 }).solved : false;
        judged.set(key, dead);
        if (dead) {
          stats.deadEnds++;
          stats.deadEnd ??= { inputs: played.join(", "), frame: world.frame, ...where(world) };
        }
      }
    } catch (err) {
      if (!(err instanceof ScriptError)) throw err;
      const cause = err.cause instanceof Error ? err.cause.message : err.message.replace(/frame \d+/, "");
      const crashKey = `${err.src}|${err.hook}|${cause}`;
      if (!crashes.has(crashKey)) {
        crashes.add(crashKey);
        result.crashes.push({ inputs: played.join(", "), frame: world.frame, ...where(world), message: err.message });
      }
    }
  }
  result.cells = seen.size;
  if (start && (start.solved || start.exhausted)) result.winnable = start.solved;
  if (waves.length > 0) result.waves = waves;
  result.pointer = stats;
  return result;
}

/**
 * Random play for a rhythm game: mash the chart's lanes (one, two at once, or none) for a moment
 * at a time, and see how much of the chart that hits. If mashing clears it, the chart is too easy.
 */
function fuzzByChart(make: () => World, options: FuzzOptions): FuzzResult {
  const sessions = options.sessions ?? 200;
  const maxFrames = Math.round((options.seconds ?? 60) * FPS);
  const random = mulberry32(options.seed ?? 1);
  const work = options.work ?? Infinity;
  const probe = make();
  const chart = probe.entities.find((e) => e.beat && e.beat.chartNotes.length > 0)!.beat!;
  const lanes = [...new Set(chart.chartNotes.map((n) => n.lane))];
  const choices: Action[][] = [[], ...lanes.map((l) => [l]), ...lanes.flatMap((a, i) => lanes.slice(i + 1).map((b) => [a, b]))];
  const sets = choices.map((c) => new Set(c) as ReadonlySet<Action>);
  const result: FuzzResult = { sessions: 0, frames: 0, wins: 0, cells: 0, crashes: [], softlocks: [], deaths: [], deathLoops: [], hasGoal: false, outOfTime: false, outOfWork: false, work: 0 };
  const crashes = new Set<string>();
  let hitSum = 0;
  let best = 0;
  for (let s = 0; s < sessions; s++) {
    if (options.deadline?.()) {
      result.outOfTime = true;
      break;
    }
    if (result.work >= work) {
      result.outOfWork = true;
      break;
    }
    result.sessions++;
    const world = make();
    const path: [number, number][] = [];
    try {
      while (world.frame < maxFrames && !world.over && result.work < work) {
        const choice = Math.floor(random() * sets.length);
        // A tap or a short hold: mashing, not playing.
        const hold = 1 + Math.floor(random() * 8);
        extend(path, choice, hold);
        for (let f = 0; f < hold && !world.over; f++) {
          world.step(sets[choice]!);
          result.frames++;
          result.work++;
        }
        const b = world.entities.find((e) => e.beat)?.beat;
        if (b?.ended) break;
      }
    } catch (err) {
      if (!(err instanceof ScriptError)) throw err;
      const cause = err.cause instanceof Error ? err.cause.message : err.message.replace(/frame \d+/, "");
      if (!crashes.has(cause)) {
        crashes.add(cause);
        result.crashes.push({ inputs: path.map(([c, n]) => `${choices[c]!.length > 0 ? choices[c]!.join("+") : "wait"}:${n}f`).join(", "), frame: world.frame, x: 0, y: 0, message: err.message });
      }
    }
    if (world.won) result.wins++;
    const tally = world.entities.find((e) => e.beat)?.beat?.tally;
    const hit = tally && tally.total > 0 ? (tally.perfect + tally.good) / tally.total : 0;
    hitSum += hit;
    best = Math.max(best, hit);
  }
  result.chart = { notes: chart.chartNotes.length, lanes, hit: result.sessions > 0 ? Math.round((hitSum / result.sessions) * 1000) / 1000 : 0, best: Math.round(best * 1000) / 1000, wins: result.wins };
  return result;
}

/**
 * Names deaths by what caused them. Things that were in the scene keep their id; things spawned
 * during play (ids like "wave2-wasp-304" or "wave2-spitter-141-404") are counted together.
 */
export function causeNames(probe: World): (cause: string) => string {
  const ids = new Set(probe.entities.map((e) => e.id));
  return (cause) => {
    if (cause === "fall" || cause === "crash" || ids.has(cause)) return cause;
    const base = cause.replace(/(-\d+)+$/, "");
    return base === cause ? cause : `${base} (spawned)`;
  };
}

/**
 * True when the game can't be won from this moment: a quick search from a save of it runs out of
 * new places without a win. A search that runs out of budget proves nothing, so it says false.
 */
function isStuck(make: () => World, world: World, budget: number, trapped: Set<string>, free: Set<string>, quantum: number, deadline?: () => boolean): { stuck: boolean; explored: number } {
  if (budget <= 0) return { stuck: false, explored: 0 };
  const save = world.save();
  const from = () => {
    const w = make();
    w.restore(save);
    return w;
  };
  const places = new Set<string>();
  const answer = solve(from, { quick: true, budget, places, placeSize: quantum, deadline });
  if (answer.solved && answer.inputs) {
    // Every place on the way to that win can reach it too.
    const w = from();
    const script = InputScript.parse(answer.inputs);
    const id = findPlayer(w)?.id;
    while (w.frame - world.frame < script.totalFrames && !w.over) {
      w.step(script.at(w.frame - world.frame));
      const p = id ? w.get(id) : undefined;
      if (p) free.add(placeKey(p, quantum));
    }
  }
  if (answer.solved || !answer.exhausted) return { stuck: false, explored: answer.explored };
  for (const place of places) trapped.add(place);
  return { stuck: true, explored: answer.explored };
}

function finding(world: World, p: Entity, path: [number, number][], choices: readonly (readonly Action[])[]): FuzzFinding {
  const round = (v: number) => Math.round(v * 100) / 100;
  // Only the inputs that were played: the last stretch may have been cut short by the event.
  const inputs: [number, number][] = [];
  let left = world.frame;
  for (const [choice, n] of path) {
    if (left <= 0) break;
    inputs.push([choice, Math.min(n, left)]);
    left -= n;
  }
  return {
    inputs: inputs.map(([c, n]) => `${choices[c]!.length > 0 ? choices[c]!.join("+") : "wait"}:${n % 6 === 0 ? `${n / FPS}s` : `${n}f`}`).join(", "),
    frame: world.frame,
    x: round(p.transform.x),
    y: round(p.transform.y),
    ...(world.dimensions === 3 ? { z: round(p.transform.z) } : {}),
  };
}

function cellOf(world: World, p: Entity, q: number): string {
  const t = p.transform;
  return [Math.floor(t.x / q), Math.floor(t.y / q), world.dimensions === 3 ? Math.floor(t.z / q) : "", world.score, world.entities.length].join(",");
}

function snap(v: number, q: number): number {
  return Math.round(v / q) * q;
}
