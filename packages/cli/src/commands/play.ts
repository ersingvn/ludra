import {
  defaultDuration,
  InputScript,
  parseDuration,
  raceView,
  renderAscii,
  ScriptError,
  secondsToFrames,
  World,
  type EntitySnapshot,
  type GameEvent,
} from "@ludra/core";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fixed, pad, padStart, paint } from "../format.ts";
import type { CameraView } from "@ludra/core/browser";
import { captureScreenshots, sheetLayout } from "../headless.ts";
import { CliError, listScenes, loadProject, requireGame, type Project } from "../project.ts";

export interface PlayOptions {
  scene?: string;
  inputs?: string;
  duration?: string;
  watch?: string;
  every?: string;
  ascii?: boolean;
  columns?: string;
  screenshot?: string;
  sheet?: string;
  /** Where the --sheet starts. */
  from?: string;
  /**
   * What the run starts with from the scene before: `--carry '{"items":{"oil":1}}'` (JSON: score,
   * deaths, lives, items, flags), or a recorded take's.
   */
  carry?: string | Carry;
  /** `--events dead,win`: list only these events (built-in types or custom names), every one of them. */
  events?: string;
  camera?: string;
  debug?: boolean;
  out?: string;
  json?: boolean;
}

type Carry = { score?: number; deaths?: number; lives?: number; items?: Record<string, number>; flags?: Record<string, number | string | boolean> };

/** Scenes followed through world.goto in one run, so a run can't loop between two forever. */
const MAX_SCENES = 20;

interface Row {
  time: number;
  input: string[];
  entities: Record<string, EntitySnapshot | null>;
}

const MAX_EVENTS_SHOWN = 40;

export async function play(dir: string, options: PlayOptions): Promise<number> {
  const project = loadProject(dir);
  const { scene, scripts } = await requireGame(project, options.scene);
  const script = parse(() => InputScript.parse(options.inputs ?? ""));
  const frames = secondsToFrames(options.duration ? parse(() => parseDuration(options.duration!)) : defaultDuration(script));
  const every = Math.max(1, secondsToFrames(parse(() => parseDuration(options.every ?? "0.25s"))));

  const carry = typeof options.carry === "string" ? parseCarry(options.carry) : options.carry;
  const firstLabel = (options.scene ?? project.entryLabel).replaceAll("\\", "/").replace(/^\.\//, "");
  let world = scriptErrors(() => new World(scene, { scripts, carry }));
  const camera = options.camera === undefined ? undefined : parseCamera(options.camera, world);
  if (camera && scene.world?.dimensions !== 3) throw new CliError("--camera only works on 3D scenes. A 2D scene's screenshots already show what its camera sees; use --debug to see colliders.");
  if (camera && !options.screenshot && !options.sheet) throw new CliError("--camera changes how frames are drawn, so it needs --screenshot or --sheet.");
  const watch = options.watch
    ? options.watch.split(",").map((id) => id.trim()).filter(Boolean)
    : world.entities.filter((e) => e.platformer || e.topdown || e.character || e.flight || (e.vehicle && !e.driver)).map((e) => e.id);
  for (const id of watch) {
    if (!world.get(id)) {
      throw new CliError(`--watch: no entity "${id}". Entities: ${world.entities.map((e) => e.id).join(", ")}.`);
    }
  }

  const rows: Row[] = [];
  // The run, followed through world.goto into the next scene as the browser does, carrying score,
  // lives, items and flags. Frames and times count from the start of the run.
  const scenes: { scene: string; from: number }[] = [{ scene: firstLabel, from: 0 }];
  let stopped: string | undefined;
  let offset = 0;
  const events: GameEvent[] = [];
  let eventsSeen = 0;
  const sample = (frame: number) => {
    if (frame % every !== 0 && frame !== frames) return;
    const snapshot = world.snapshot();
    const input = frame === 0 ? [] : [...script.at(frame - 1)];
    rows.push({ time: frame / 60, input, entities: Object.fromEntries(watch.map((id) => [id, snapshot.entities[id] ?? null])) });
  };
  const collect = () => {
    for (; eventsSeen < world.events.length; eventsSeen++) {
      const event = world.events[eventsSeen]!;
      events.push(offset === 0 ? event : { ...event, time: event.time + offset / 60 });
    }
  };
  sample(0);
  for (let frame = 0; frame < frames; frame++) {
    scriptErrors(() => world.step(script.at(frame)));
    collect();
    sample(frame + 1);
    if (world.exit === undefined || stopped || frame + 1 >= frames) continue;
    const next = world.exit.replaceAll("\\", "/").replace(/^\.\//, "");
    if (!listScenes(project).includes(next)) {
      stopped = `world.goto to ${next}, which isn't a scene of this game`;
      continue;
    }
    if (scenes.length >= MAX_SCENES) {
      stopped = `${MAX_SCENES} scenes in one run: is a scene sending the player straight back?`;
      continue;
    }
    const nextGame = await requireGame(project, next);
    const carried = carryOf(world);
    world = scriptErrors(() => new World(nextGame.scene, { scripts: nextGame.scripts, carry: carried }));
    offset = frame + 1;
    eventsSeen = 0;
    scenes.push({ scene: next, from: offset });
    if (!options.watch) for (const e of world.entities) if ((e.platformer || e.topdown || e.character || e.flight || (e.vehicle && !e.driver)) && !watch.includes(e.id)) watch.push(e.id);
  }
  const columns = Number(options.columns ?? 80);
  if (!Number.isInteger(columns) || columns < 10) throw new CliError(`--columns must be a whole number of at least 10, got "${options.columns}".`);
  const ascii = options.ascii ? renderAscii(world, { columns }) : undefined;
  const { screenshots, sheet } = options.screenshot || options.sheet ? await takeScreenshots(project, { ...options, carry }, frames, events, camera) : {};

  if (options.json) {
    console.log(
      JSON.stringify(
        { duration: frames / 60, frames, inputs: options.inputs ?? "", scenes: scenes.map((s) => ({ scene: s.scene, at: s.from / 60 })), ...(stopped ? { stopped } : {}), timeline: rows, events, final: world.snapshot(), ascii, screenshots, sheet },
        null,
        2,
      ),
    );
    return 0;
  }

  console.log(
    paint("bold", `▶ ${project.config.name}: simulated ${fixed(frames / 60, 2)}s (${frames} frames)`) +
      paint("dim", `  inputs: ${options.inputs?.trim() || "none"}`),
  );
  if (watch.length > 0) printTimeline(rows, watch);
  printEvents(events, options.events);
  if (scenes.length > 1 || stopped) {
    console.log(`
${paint("bold", "Scenes")}`);
    console.log(`  ${scenes[0]!.scene} at 0.00s`);
    for (const s of scenes.slice(1)) console.log(`  → ${s.scene} at ${fixed(s.from / 60, 2)}s`);
    if (stopped) console.log(paint("yellow", `  stopped: ${stopped}`));
  }
  if (scenes.length > 1 && (options.screenshot || options.sheet)) {
    console.log(paint("dim", `  Screenshots show ${scenes[0]!.scene} only. To see ${scenes[1]!.scene}, play it with --scene ${scenes[1]!.scene} --carry '${JSON.stringify(carryOf(world))}'.`));
  }
  printRace(world);
  const notes = world.snapshot().notes;
  if (notes) console.log(`\n${paint("bold", "Notes")} ${notes.perfect} perfect · ${notes.good} good · ${notes.miss} miss · ${notes.total - notes.perfect - notes.good - notes.miss} to come · best combo ${notes.maxCombo}`);
  const outcome = world.won ? paint("green", "level complete") : "level not complete";
  console.log(`\n${paint("bold", "Final:")} ${outcome} · score ${world.score} · deaths ${world.deaths} · ${world.entities.length} entities`);
  if (ascii) console.log(`\n${ascii}`);
  if (screenshots) {
    console.log(`\n${paint("bold", "Screenshots")} ${paint("dim", "(open these PNGs to see the frames)")}`);
    for (const shot of screenshots) console.log(`  ${pad(`${fixed(shot.time, 2)}s`, 7)} ${shot.file}`);
  }
  if (sheet) {
    console.log(`\n${paint("bold", "Contact sheet")} ${paint("dim", `(${sheet.cells.length} frames in one image, ${sheet.columns} per row)`)}`);
    console.log(`  ${sheet.file}`);
  }
  return 0;
}

interface Screenshot {
  time: number;
  frame: number;
  file: string;
}

interface Sheet {
  file: string;
  columns: number;
  cells: { time: number; frame: number; events: string[] }[];
}

/** Most frames on one contact sheet; past this the cells get too small to read. */
const MAX_SHEET_FRAMES = 48;

/**
 * Renders moments of the same run in a headless browser and writes them as
 * PNGs. `--screenshot` is a comma list of times and/or "end"; `--sheet` is an
 * interval, and lays every frame at it (and the last one) out in one image.
 */
async function takeScreenshots(
  project: Project,
  options: PlayOptions,
  lastFrame: number,
  events: readonly GameEvent[],
  camera: CameraView | undefined,
): Promise<{ screenshots?: Screenshot[]; sheet?: Sheet }> {
  const shots = options.screenshot ? screenshotFrames(options.screenshot, lastFrame) : [];
  const first = options.from ? secondsToFrames(parse(() => parseDuration(options.from!))) : 0;
  if (first >= lastFrame && options.sheet) throw new CliError(`--from ${options.from} is at or after the end of the run (${fixed(lastFrame / 60, 2)}s).`);
  const sheetFrames = options.sheet ? sheetFramesAt(options.sheet, first, lastFrame) : [];
  const sheetEvents = sheetFrames.map((frame, i) => eventsBetween(events, i === 0 ? first - 1 : sheetFrames[i - 1]!, frame));
  const frames = [...new Set([...shots, ...sheetFrames])].sort((a, b) => a - b);

  const outDir = resolve(project.dir, options.out ?? "screenshots");
  mkdirSync(outDir, { recursive: true });
  const captured = await captureScreenshots(project, {
    scene: options.scene,
    inputs: options.inputs ?? "",
    carry: typeof options.carry === "string" ? undefined : options.carry,
    frames,
    debug: options.debug,
    camera,
    sheet: options.sheet
      ? { frames: sheetFrames, labels: sheetFrames.map((frame, i) => `${fixed(frame / 60, 2)}s  ${sheetEvents[i]!.join(" ")}`.trimEnd()) }
      : undefined,
  });
  const write = (name: string, png: string) => {
    const path = join(outDir, name);
    writeFileSync(path, Buffer.from(png.slice(png.indexOf(",") + 1), "base64"));
    return relative(process.cwd(), path).replaceAll("\\", "/");
  };

  const screenshots = options.screenshot
    ? captured.frames.filter((shot) => shots.includes(shot.frame)).map((shot) => ({ time: shot.time, frame: shot.frame, file: write(`t-${fixed(shot.time, 2)}s.png`, shot.png) }))
    : undefined;
  const sheet = captured.sheet
    ? {
        file: write("sheet.png", captured.sheet),
        columns: sheetLayout(sheetFrames.length, project.config.window.width, project.config.window.height).columns,
        cells: sheetFrames.map((frame, i) => ({ time: frame / 60, frame, events: sheetEvents[i]! })),
      }
    : undefined;
  return { screenshots, sheet };
}

/** `map`, or `x,y,z@x,y,z` (from a point, at a point), or `x,y,z@id` (from a point, following an entity). */
function parseCamera(text: string, world: World): CameraView {
  const spec = text.trim();
  if (spec === "map") return { mode: "map" };
  const usage = `--camera "${text}" isn't a view. Use map (the whole level from above), x,y,z@x,y,z (from a point, looking at a point) or x,y,z@player (looking at an entity).`;
  const [from, at, ...rest] = spec.split("@").map((part) => part.trim());
  if (!from || !at || rest.length > 0) throw new CliError(usage);
  const point = (part: string) => {
    const values = part.split(",").map((n) => Number(n.trim()));
    if (values.length !== 3 || values.some((n) => !Number.isFinite(n))) return undefined;
    return { x: values[0]!, y: values[1]!, z: values[2]! };
  };
  const eye = point(from);
  if (!eye) throw new CliError(usage);
  const target = point(at);
  if (target) return { mode: "free", from: eye, at: target };
  if (!world.get(at)) throw new CliError(`--camera: no entity "${at}" to look at. Entities: ${world.entities.map((e) => e.id).join(", ")}.`);
  return { mode: "free", from: eye, at };
}

function screenshotFrames(list: string, lastFrame: number): number[] {
  return list.split(",").map((part) => {
    const token = part.trim();
    if (token === "end") return lastFrame;
    const frame = secondsToFrames(parse(() => parseDuration(token)));
    if (frame > lastFrame) {
      throw new CliError(`--screenshot ${token} is after the end of the run (${fixed(lastFrame / 60, 2)}s). Use a longer --duration.`);
    }
    return frame;
  });
}

/** The first frame, every interval after it, and the last frame. */
function sheetFramesAt(interval: string, first: number, lastFrame: number): number[] {
  const step = secondsToFrames(parse(() => parseDuration(interval)));
  if (step < 1) throw new CliError(`--sheet ${interval} is shorter than one frame. Use an interval like 0.5s.`);
  const frames: number[] = [];
  for (let frame = first; frame < lastFrame; frame += step) frames.push(frame);
  frames.push(lastFrame);
  if (frames.length > MAX_SHEET_FRAMES) {
    const fits = Math.ceil((lastFrame - first) / 60 / (MAX_SHEET_FRAMES - 1) / 0.05) * 0.05;
    throw new CliError(`--sheet ${interval} gives ${frames.length} frames; a sheet holds at most ${MAX_SHEET_FRAMES}. Use --sheet ${fixed(fits, 2)}s or longer, or a shorter --duration.`);
  }
  return frames;
}

/** Names of the events after frame `from` up to and including frame `to`, e.g. ["collect×2", "die"]. */
function eventsBetween(events: readonly GameEvent[], from: number, to: number): string[] {
  const counts = new Map<string, number>();
  for (const event of events) {
    const frame = secondsToFrames(event.time);
    if (frame <= from || frame > to) continue;
    const name = event.type === "custom" ? event.name : event.type;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].map(([name, count]) => (count > 1 ? `${name}×${count}` : name));
}

function printTimeline(rows: Row[], watch: string[]): void {
  const idWidth = Math.max(6, ...watch.map((id) => id.length));
  // 3D: the heading (turn around y), what a car or a first-person player steers by.
  const heads = rows.some((row) => watch.some((id) => row.entities[id]?.z !== undefined));
  /** The state last printed for each entity: printed again only when it changes. */
  const stateShown = new Map<string, string>();
  // A rotation column only when something watched turns (rapier physics).
  const turns = rows.some((row) => watch.some((id) => row.entities[id]?.rotation !== undefined));
  // 3D worlds put z in every snapshot.
  const deep = rows.some((row) => watch.some((id) => row.entities[id]?.z !== undefined));
  const z = (label: string) => (deep ? ` ${padStart(label, 8)}` : "");
  console.log(
    paint(
      "dim",
      `\n  ${pad("time", 7)} ${pad("input", 14)} ${pad("entity", idWidth)} ${padStart("x", 8)} ${padStart("y", 8)}${z("z")} ${padStart("vx", 8)} ${padStart("vy", 8)}${z("vz")}${turns ? ` ${padStart("rot°", 8)}` : ""}${heads ? ` ${padStart("yaw°", 8)}` : ""}  grounded`,
    ),
  );
  for (const row of rows) {
    watch.forEach((id, i) => {
      const e = row.entities[id];
      const time = i === 0 ? pad(`${fixed(row.time, 2)}s`, 7) : " ".repeat(7);
      const input = i === 0 ? pad(row.input.join("+") || "-", 14) : " ".repeat(14);
      const rotation = (turns ? ` ${padStart(fixed(e?.rotation ?? 0), 8)}` : "") + (heads ? ` ${padStart(fixed(e?.rotationY ?? 0), 8)}` : "");
      const state = e?.state ? JSON.stringify(e.state) : undefined;
      const changed = state !== undefined && state !== stateShown.get(id);
      if (state !== undefined) stateShown.set(id, state);
      const shownState = changed ? paint("dim", `  state ${state!.length > 100 ? `${state!.slice(0, 99)}…` : state}`) : "";
      const values = e
        ? `${padStart(fixed(e.x), 8)} ${padStart(fixed(e.y), 8)}${z(fixed(e.z ?? 0))} ${padStart(fixed(e.vx), 8)} ${padStart(fixed(e.vy), 8)}${z(fixed(e.vz ?? 0))}${rotation}  ${e.grounded ? "yes" : "no"}`
        : paint("dim", "(removed)");
      console.log(`  ${time} ${input} ${pad(id, idWidth)} ${values}${shownState}`);
    });
  }
}

/** Events too frequent to list one by one (every gate, every beat): counted instead. */
const COUNTED = new Set(["gate", "beat"]);

function printEvents(all: readonly GameEvent[], only?: string): void {
  const nameOf = (e: GameEvent) => (e.type === "custom" ? e.name : e.type);
  const wanted = only ? new Set(only.split(",").map((n) => n.trim()).filter(Boolean)) : undefined;
  const events = wanted ? all.filter((e) => wanted.has(nameOf(e))) : all.filter((e) => !COUNTED.has(e.type));
  const counted = wanted ? [] : [...COUNTED].map((type) => [type, all.filter((e) => e.type === type).length] as const).filter(([, n]) => n > 0);
  const title = wanted ? `Events ${paint("dim", `(only ${[...wanted].join(", ")})`)}` : "Events";
  console.log(`\n${paint("bold", title)}${events.length === 0 ? paint("dim", " (none)") : ""}${counted.length > 0 ? paint("dim", `  (not listed: ${counted.map(([t, n]) => `${n} ${t}`).join(", ")}; --events or --json has them)`) : ""}`);
  const shown = wanted ? events : events.slice(0, MAX_EVENTS_SHOWN);
  for (const event of shown) console.log(`  ${pad(`${fixed(event.time, 2)}s`, 7)} ${pad(nameOf(event), 9)} ${describeEvent(event)}`);
  if (events.length > shown.length) {
    const hidden = new Map<string, number>();
    for (const e of events.slice(shown.length)) hidden.set(nameOf(e), (hidden.get(nameOf(e)) ?? 0) + 1);
    const most = [...hidden].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n, c]) => `${n} ×${c}`).join(", ");
    console.log(paint("dim", `  … ${events.length - shown.length} more (use --events or --json for all; not shown: ${most})`));
  }
}

function describeEvent(event: GameEvent): string {
  switch (event.type) {
    case "collect":
      return `${event.entity} → ${event.item} (+${event.score})`;
    case "stomp":
      return `${event.entity} stomped ${event.enemy}${event.score ? ` (+${event.score})` : ""}`;
    case "die":
      return `${event.entity} ${event.cause === "fall" ? "fell out of the world" : `hit ${event.cause}`}`;
    case "win":
      return event.entity === event.goal ? `${event.entity} (script) completed the level` : `${event.entity} reached ${event.goal}`;
    case "bounce":
      return `${event.entity} bounced off ${event.other}`;
    case "checkpoint":
      return `${event.entity} reached ${event.checkpoint} (respawns there now)`;
    case "gameover":
      return event.cause === "script" ? `game over (from ${event.entity}'s script)` : `${event.entity} is out of lives: game over`;
    case "goto":
      return `${event.entity} → ${event.scene}`;
    case "spot":
      return `${event.entity} spotted its target and hunts it`;
    case "giveup":
      return `${event.entity} lost its target and gave up`;
    case "saved":
      return `${event.entity}'s script saved the player's progress`;
    case "cleared":
      return `${event.entity}'s script cleared the saved progress`;
    case "pickup":
      return `${event.entity} picked up ${event.item}: ${event.name}${event.count === 1 ? "" : ` ×${event.count}`}`;
    case "unlock":
      return `${event.entity} opened ${event.lock} with ${event.needs}`;
    case "locked":
      return `${event.lock} is locked (needs ${event.needs})`;
    case "talk":
      return `${event.player} talks to ${event.entity}`;
    case "say":
      return `${event.speaker || event.entity}: "${event.text}" (line ${event.line})`;
    case "choose":
      return `picked "${event.text}" (choice ${event.choice} on line ${event.line})`;
    case "endtalk":
      return `the talk with ${event.entity} ends`;
    case "hit":
      return `${event.entity} hit by ${event.from}${event.by !== event.from ? ` (${event.by}'s)` : ""}: -${event.amount}, ${event.health} left`;
    case "dead":
      return `${event.entity} (${event.team}) died to ${event.from}`;
    case "shoot":
      return `${event.entity} fired${event.count > 1 ? ` ${event.count} shots` : ""}${event.hit ? `, the ray hit ${event.hit}` : ""}`;
    case "swing":
      return `${event.entity} strikes`;
    case "spawn":
      return `${event.spawner} spawned ${event.entity} (${event.prefab})`;
    case "wave":
      return `wave ${event.wave}${event.name ? ` "${event.name}"` : ""} starts`;
    case "waveclear":
      return `wave ${event.wave} cleared${event.last ? " (the last one)" : ""}`;
    case "lap":
      return `${event.entity} lap ${event.lap} in ${fixed(event.lapTime, 2)}s${event.best && event.lap > 1 ? " (best)" : ""}`;
    case "finish":
      return `${event.entity} finished ${ordinal(event.place)} in ${fixed(event.raceTime, 2)}s`;
    case "boost":
      return `${event.entity} ${event.kind === "drift" ? "drift mini-turbo" : "boost"}`;
    case "arrive":
      return `${event.entity} reached the end of ${event.path}`;
    case "note":
      return `${event.lane} ${event.judge}${event.judge === "miss" ? "" : ` (${event.offset === 0 ? "on time" : `${Math.round(Math.abs(event.offset) * 1000)} ms ${event.offset < 0 ? "early" : "late"}`})`} (note ${event.note})`;
    case "custom":
      return `from ${event.entity}'s script${event.data === undefined ? "" : ` ${JSON.stringify(event.data)}`}`;
    default:
      return event.entity;
  }
}

/** The race on the scene's track: each racer's place, lap times and best lap. */
function printRace(world: World): void {
  const race = raceView(world.entities, world.frame);
  if (!race || race.racers.length === 0) return;
  console.log(`\n${paint("bold", "Race")} ${paint("dim", `(${race.laps} lap${race.laps === 1 ? "" : "s"})`)}`);
  for (const r of race.racers) {
    const laps = r.laps.length > 0 ? r.laps.map((t) => fixed(t, 2)).join(", ") : "no lap yet";
    const state = r.finished ? paint("green", `finished, ${fixed(r.laps.reduce((a, b) => a + b, 0), 2)}s`) : `lap ${r.lap + 1} of ${race.laps}`;
    console.log(`  ${pad(ordinal(r.place), 4)} ${pad(r.id, 12)} ${pad(`laps ${laps}`, 30)} ${r.best > 0 ? `best ${fixed(r.best, 2)}s  ` : ""}${state}`);
  }
}

function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th";
  return `${n}${suffix}`;
}

/** `--carry '{...}'`: what the scene before left the player with. */
function parseCarry(text: string): Carry {
  const example = `e.g. --carry '{"items":{"oil":1},"flags":{"lamp":true},"score":10,"lives":3}'`;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (err) {
    throw new CliError(`--carry is not JSON: ${(err as Error).message}. ${example}`);
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new CliError(`--carry must be a JSON object, ${example}`);
  const allowed = new Set(["score", "deaths", "lives", "items", "flags"]);
  const unknown = Object.keys(value).filter((k) => !allowed.has(k));
  if (unknown.length > 0) throw new CliError(`--carry: ${unknown.join(", ")} can't be carried; only score, deaths, lives, items and flags. ${example}`);
  return value as Carry;
}

/** What a scene passes on to the next: as the browser carries it. */
function carryOf(world: World): Carry {
  const carry: Carry = { score: world.score, deaths: world.deaths, items: { ...world.items }, flags: { ...world.flags } };
  if (world.lives !== undefined) carry.lives = world.lives;
  return carry;
}

/** Reports a failing script as a CLI error naming the file, entity, hook and frame. */
function scriptErrors<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    if (err instanceof ScriptError) throw new CliError(`Script error in ${err.message}`);
    throw err;
  }
}

/** Turns engine parse errors into user-facing CLI errors. */
function parse<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    throw new CliError((err as Error).message);
  }
}
