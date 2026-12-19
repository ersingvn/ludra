import { InputScript } from "./input.ts";
import { defaultDuration, simulate } from "./simulate.ts";
import { FIXED_DT, parseDuration, secondsToFrames } from "./time.ts";
import { EVENT_TYPES, type SceneDef } from "./types.ts";
import { World, type GameEvent, type WorldOptions, type WorldSnapshot } from "./world.ts";

const OPERATORS = ["<=", ">=", "==", "!=", "<", ">"] as const;
type Operator = (typeof OPERATORS)[number];

const ENTITY_FIELDS = ["x", "y", "z", "vx", "vy", "vz", "grounded", "exists", "rotation", "rotationX", "rotationY"] as const;
type EntityField = (typeof ENTITY_FIELDS)[number];

const WORLD_FIELDS = ["score", "deaths", "won", "lost", "lives", "wave", "moves", "turn"] as const;
type WorldField = (typeof WORLD_FIELDS)[number];

type Subject =
  | { kind: "world"; field: WorldField }
  /** Built-in event types, or custom events fired by scripts with world.emit(name). */
  | { kind: "events"; name: string; builtin: boolean }
  | { kind: "entity"; id: string; field: EntityField }
  /** How many of an item the player carries, or a story flag. */
  | { kind: "items"; name: string }
  | { kind: "flags"; name: string }
  /** An entity's health left (0 once it is gone), and how many living things with health a team has. */
  | { kind: "health"; id: string }
  | { kind: "alive"; team: string }
  | { kind: "state"; id: string; key: string }
  /** v1.0 motion: a racer on the scene's track, or the rhythm chart's tally. */
  | { kind: "race"; id: string; field: (typeof RACE_FIELDS)[number] }
  | { kind: "notes"; field: (typeof NOTES_FIELDS)[number] }
  /** Cards in a pile, or what is selected (a count). */
  | { kind: "pile"; name: string }
  | { kind: "selected" };

const RACE_FIELDS = ["lap", "place", "best", "finished"] as const;
const NOTES_FIELDS = ["perfect", "good", "miss", "combo", "maxCombo", "hit", "total"] as const;

/** null: "not set" (flags and script state only). */
type Value = number | boolean | string | null;

export interface Assertion {
  source: string;
  subject: Subject;
  operator: Operator;
  expected: Value;
  /** Frame to check at, or "end" for the last frame of the run. */
  at: number | "end";
}

export class AssertionSyntaxError extends Error {}

const EXAMPLES =
  'Examples: "player.x > 400", "player.grounded == true at 1s", "score >= 3", "won == true", "deaths == 0", "events.jump == 1 at end", "coin1.exists == false", "door.state.open == true", "boss.state.phase == \\"angry\\"", "events.shoot >= 3", "items.key >= 1", "flags.helped == true", "flags.quest == null" (not set), "health.player >= 2", "alive.enemy == 0", "wave == 3", "race.player.place == 1", "notes.miss == 0".';

/** Parses `<subject> <op> <value> [at <time|end>]`. */
export function parseAssertion(source: string): Assertion {
  const match = /^\s*([\w.-]+)\s*(<=|>=|==|!=|<|>)\s*(\S+?)(?:\s+at\s+(\S+))?\s*$/.exec(source);
  if (!match) throw new AssertionSyntaxError(`Cannot parse assertion "${source}". ${EXAMPLES}`);
  const [, lhs = "", operator, rhs = "", at] = match;

  let subject: Subject;
  const stateMatch = /^(.+)\.state\.([\w-]+)$/.exec(lhs);
  if ((WORLD_FIELDS as readonly string[]).includes(lhs)) {
    subject = { kind: "world", field: lhs as WorldField };
  } else if (lhs.startsWith("events.") && lhs.length > "events.".length) {
    const name = lhs.slice("events.".length);
    subject = { kind: "events", name, builtin: (EVENT_TYPES as readonly string[]).includes(name) };
  } else if (/^health\.[\w-]+$/.test(lhs)) {
    subject = { kind: "health", id: lhs.slice("health.".length) };
  } else if (/^alive\.[\w-]+$/.test(lhs)) {
    subject = { kind: "alive", team: lhs.slice("alive.".length) };
  } else if (/^(items|flags)\.[\w-]+$/.test(lhs)) {
    const dot = lhs.indexOf(".");
    subject = { kind: lhs.slice(0, dot) as "items" | "flags", name: lhs.slice(dot + 1) };
  } else if (/^race\.[\w-]+\.\w+$/.test(lhs)) {
    const [, id = "", field = ""] = lhs.split(".");
    if (!(RACE_FIELDS as readonly string[]).includes(field)) throw new AssertionSyntaxError(`"${lhs}": a racer has ${RACE_FIELDS.join(", ")}, e.g. "race.player.place == 1".`);
    subject = { kind: "race", id, field: field as (typeof RACE_FIELDS)[number] };
  } else if (/^notes\.\w+$/.test(lhs)) {
    const field = lhs.slice("notes.".length);
    if (!(NOTES_FIELDS as readonly string[]).includes(field)) throw new AssertionSyntaxError(`"${lhs}": the chart has ${NOTES_FIELDS.join(", ")}, e.g. "notes.miss == 0".`);
    subject = { kind: "notes", field: field as (typeof NOTES_FIELDS)[number] };
  } else if (stateMatch) {
    subject = { kind: "state", id: stateMatch[1]!, key: stateMatch[2]! };
  } else if (/^pile\.[\w-]+$/.test(lhs)) {
    subject = { kind: "pile", name: lhs.slice("pile.".length) };
  } else if (lhs === "selected") {
    subject = { kind: "selected" };
  } else {
    const dot = lhs.lastIndexOf(".");
    const field = lhs.slice(dot + 1);
    if (dot <= 0 || !(ENTITY_FIELDS as readonly string[]).includes(field)) {
      throw new AssertionSyntaxError(
        `"${lhs}" is not something Ludra can check. Use ${WORLD_FIELDS.join(", ")}, events.<name>, items.<name>, flags.<name>, health.<entityId>, alive.<team>, pile.<name>, selected, <entityId>.<${ENTITY_FIELDS.join("|")}> or <entityId>.state.<key>.`,
      );
    }
    subject = { kind: "entity", id: lhs.slice(0, dot), field: field as EntityField };
  }

  let expected: Value;
  if (rhs === "null") {
    if (subject.kind !== "flags" && subject.kind !== "state") throw new AssertionSyntaxError(`"${lhs} ${operator} null": only flags.<name> and <id>.state.<key> can be unset, e.g. "flags.lampOil == null".`);
    if (operator !== "==" && operator !== "!=") throw new AssertionSyntaxError(`"${source}": null (not set) can only be compared with == or !=.`);
    expected = null;
  } else if (rhs === "true" || rhs === "false") expected = rhs === "true";
  else if (/^".*"$/.test(rhs)) expected = rhs.slice(1, -1);
  else if (Number.isFinite(Number(rhs))) expected = Number(rhs);
  else {
    throw new AssertionSyntaxError(`Expected a number, true/false, a "quoted string" or null (not set) after "${operator}" in "${source}", got ${rhs}.`);
  }

  let frame: number | "end" = "end";
  if (at !== undefined && at !== "end") {
    try {
      frame = secondsToFrames(parseDuration(at));
    } catch (err) {
      throw new AssertionSyntaxError(`${(err as Error).message} (in "${source}")`);
    }
  }

  return { source, subject, operator: operator as Operator, expected, at: frame };
}

export interface AssertionResult {
  source: string;
  pass: boolean;
  actual: unknown;
  time: number;
  message: string;
}

export function evaluateAssertion(assertion: Assertion, snapshot: WorldSnapshot, events: readonly GameEvent[]): AssertionResult {
  const { subject, operator, expected, source } = assertion;
  const time = snapshot.time;
  let actual: unknown;
  let label: string;

  // "flags.x == null", "door.state.open != null": whether it is set at all.
  if (expected === null && (subject.kind === "flags" || subject.kind === "state")) {
    label = subject.kind === "flags" ? `flags.${subject.name}` : `${subject.id}.state.${subject.key}`;
    if (subject.kind === "state" && !snapshot.entities[subject.id]) return { source, pass: false, actual: undefined, time, message: `entity "${subject.id}" does not exist at ${time.toFixed(2)}s.` };
    actual = subject.kind === "flags" ? snapshot.flags?.[subject.name] : snapshot.entities[subject.id]!.state?.[subject.key];
    const set = actual !== undefined && actual !== null;
    const pass = operator === "==" ? !set : set;
    return { source, pass, actual, time, message: `${label} is ${set ? `set (${JSON.stringify(actual)})` : "not set"} at ${time.toFixed(2)}s` };
  }

  switch (subject.kind) {
    case "world":
      actual = snapshot[subject.field];
      label = subject.field;
      if (actual === undefined && subject.field === "wave") {
        return { source, pass: false, actual, time, message: 'wave is not set: the scene has no "waves". Run `ludra components waves`.' };
      }
      if (actual === undefined) {
        const why =
          subject.field === "moves" ? 'the scene has no grid (add "grid" and gridMove things).' : subject.field === "turn" ? 'the scene has no "turns".' : 'the scene has unlimited retries. Add "lives" to "world" to count them.';
        return { source, pass: false, actual, time, message: `${label} is not set: ${why}` };
      }
      break;
    case "events": {
      // A script may emit a combat event's name itself (games from before v1.0): both count.
      const matches = (e: GameEvent) => (e.type === "custom" ? e.name === subject.name : subject.builtin && e.type === subject.name);
      actual = events.filter((e) => matches(e) && e.frame <= snapshot.frame).length;
      label = `events.${subject.name}`;
      break;
    }
    case "pile":
      actual = snapshot.piles?.[subject.name]?.length ?? 0;
      label = `pile.${subject.name}`;
      break;
    case "selected":
      actual = snapshot.selected?.length ?? 0;
      label = "selected";
      break;
    case "items":
      // An item the player never had counts as 0.
      actual = snapshot.items?.[subject.name] ?? 0;
      label = `items.${subject.name}`;
      break;
    case "flags":
      actual = snapshot.flags?.[subject.name];
      label = `flags.${subject.name}`;
      // A flag never set reads as false, as dialogue "when" sees it.
      if (actual === undefined && typeof expected === "boolean") actual = false;
      if (actual === undefined) {
        return { source, pass: false, actual, time, message: `${label} is not set at ${time.toFixed(2)}s. Dialogue "set" or a script (world.flags.${subject.name} = ...) sets it.` };
      }
      break;
    case "health": {
      const entity = snapshot.entities[subject.id];
      label = `health.${subject.id}`;
      if (entity && entity.health === undefined) {
        return { source, pass: false, actual: undefined, time, message: `entity "${subject.id}" has no "health" component.` };
      }
      // Gone (killed and removed) reads as 0.
      actual = entity?.health ?? 0;
      break;
    }
    case "alive":
      actual = snapshot.alive?.[subject.team] ?? 0;
      label = `alive.${subject.team}`;
      break;
    case "race": {
      label = `race.${subject.id}.${subject.field}`;
      const racer = snapshot.race?.[subject.id];
      if (!racer) {
        const why = snapshot.race ? `"${subject.id}" isn't racing (racers: ${Object.keys(snapshot.race).join(", ") || "none yet"})` : "the scene has no track with laps";
        return { source, pass: false, actual: undefined, time, message: `${label}: ${why} at ${time.toFixed(2)}s.` };
      }
      actual = racer[subject.field];
      break;
    }
    case "notes": {
      label = `notes.${subject.field}`;
      if (!snapshot.notes) return { source, pass: false, actual: undefined, time, message: `${label}: the scene has no beat with notes.` };
      actual = snapshot.notes[subject.field];
      break;
    }
    case "state": {
      const entity = snapshot.entities[subject.id];
      label = `${subject.id}.state.${subject.key}`;
      if (!entity) {
        return { source, pass: false, actual: undefined, time, message: `entity "${subject.id}" does not exist at ${time.toFixed(2)}s.` };
      }
      actual = entity.state?.[subject.key];
      if (actual === undefined) {
        return {
          source,
          pass: false,
          actual,
          time,
          message: `${label} is not set at ${time.toFixed(2)}s. Scripts set it with self.state.${subject.key} = ...`,
        };
      }
      break;
    }
    case "entity": {
      const entity = snapshot.entities[subject.id];
      label = `${subject.id}.${subject.field}`;
      if (subject.field === "exists") actual = entity !== undefined;
      // Left out of snapshots when 0 (rotations) or in 2D (z).
      else if (entity && ["rotation", "rotationX", "rotationY", "z", "vz"].includes(subject.field)) actual = entity[subject.field as "z"] ?? 0;
      else if (entity) actual = entity[subject.field];
      else {
        return {
          source,
          pass: false,
          actual: undefined,
          time,
          message: `entity "${subject.id}" does not exist at ${time.toFixed(2)}s (wrong id, or it was collected/removed).`,
        };
      }
    }
  }

  if (typeof actual !== typeof expected) {
    return {
      source,
      pass: false,
      actual,
      time,
      message: `${label} is ${JSON.stringify(actual)} (a ${typeof actual}), but it is compared with ${JSON.stringify(expected)}.`,
    };
  }
  if (typeof actual !== "number" && operator !== "==" && operator !== "!=") {
    return { source, pass: false, actual, time, message: `${label} is a ${typeof actual}, so only == and != can be used.` };
  }

  const pass = compare(actual as number, operator, expected as number);
  const shown = typeof actual === "number" ? round(actual) : JSON.stringify(actual);
  return { source, pass, actual, time, message: `${label} = ${shown} at ${time.toFixed(2)}s` };
}

function compare(a: number, operator: Operator, b: number): boolean {
  switch (operator) {
    case "<":
      return a < b;
    case "<=":
      return a <= b;
    case ">":
      return a > b;
    case ">=":
      return a >= b;
    case "==":
      return a === b;
    case "!=":
      return a !== b;
  }
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

/** One case in a `tests/*.test.json` file. */
export interface TestCase {
  name: string;
  /** Scene to run, relative to the project. Defaults to the entry scene in ludra.json. */
  scene?: string;
  /** Input script, see `InputScript`. */
  inputs?: string;
  /** Run length, e.g. "3s". Defaults to the inputs plus one second, or the latest `at`. */
  duration?: string | number;
  /** What the run starts with from the scene before, as a recorded take did. */
  carry?: { score?: number; deaths?: number; lives?: number; items?: Record<string, number>; flags?: Record<string, number | string | boolean> };
  /** The session this was recorded from: a person's run, not a route written to prove something. */
  recording?: string;
  assert: string[];
}

export interface TestResult {
  name: string;
  pass: boolean;
  duration: number;
  results: AssertionResult[];
  error?: string;
  /** Names of the events that fired during the run (built-in types and custom names). */
  events: string[];
  /** Entities the player talked to (`dialogue`), so review knows which conversations a test opens. */
  talked?: string[];
  /** Waves (numbers from 1) the run cleared, so review knows which waves a test plays through. */
  waves?: number[];
  /** Entities the pointer clicked (`clickable`, ui buttons), so review knows which buttons a test presses. */
  clicked?: string[];
}

export function runTest(scene: SceneDef, test: TestCase, options: WorldOptions = {}): TestResult {
  let script: InputScript;
  let assertions: Assertion[];
  let frames: number;
  try {
    if (!Array.isArray(test.assert) || test.assert.length === 0) {
      throw new AssertionSyntaxError(`Test "${test.name}" has no "assert" list. ${EXAMPLES}`);
    }
    script = InputScript.parse(test.inputs ?? "");
    assertions = test.assert.map(parseAssertion);
    const latestAt = Math.max(0, ...assertions.map((a) => (a.at === "end" ? 0 : a.at)));
    frames =
      test.duration !== undefined
        ? secondsToFrames(typeof test.duration === "number" ? test.duration : parseDuration(test.duration))
        : Math.max(secondsToFrames(defaultDuration(script)), latestAt);
  } catch (err) {
    return { name: test.name, pass: false, duration: 0, results: [], error: (err as Error).message, events: [] };
  }

  const wanted = new Set(assertions.map((a) => (a.at === "end" ? frames : Math.min(a.at, frames))));
  const snapshots = new Map<number, WorldSnapshot>();
  let world: World;
  try {
    world = new World(scene, test.carry ? { ...options, carry: test.carry } : options);
    simulate(world, script, frames, (w) => {
      if (wanted.has(w.frame)) snapshots.set(w.frame, w.snapshot());
    });
  } catch (err) {
    // A throwing script fails this test, not the whole run.
    return { name: test.name, pass: false, duration: frames * FIXED_DT, results: [], error: (err as Error).message, events: [] };
  }

  const results = assertions.map((a) => {
    const frame = a.at === "end" ? frames : Math.min(a.at, frames);
    return evaluateAssertion(a, snapshots.get(frame)!, world.events);
  });
  const events = [...new Set(world.events.map((e) => (e.type === "custom" ? e.name : e.type)))];
  const talked = [...new Set(world.events.flatMap((e) => (e.type === "talk" ? [e.entity] : [])))];
  const waves = [...new Set(world.events.flatMap((e) => (e.type === "waveclear" ? [e.wave] : [])))];
  const clicked = [...new Set(world.events.flatMap((e) => (e.type === "click" ? [e.entity] : [])))];
  return { name: test.name, pass: results.every((r) => r.pass), duration: frames * FIXED_DT, results, events, ...(talked.length > 0 ? { talked } : {}), ...(waves.length > 0 ? { waves } : {}), ...(clicked.length > 0 ? { clicked } : {}) };
}
