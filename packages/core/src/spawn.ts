import { resolveComponent } from "./components.ts";
import { frames, knocked, unkillableTeams, type CombatHost } from "./combat.ts";
import { atan2 } from "./dmath.ts";
import { FPS } from "./time.ts";
import type { Entity } from "./world.ts";

/**
 * Spawning (v1.0 part A): `spawner` entities, `follow` paths and the scene's `waves`. Like combat it
 * counts in whole frames and draws positions from the world's seeded random, so the same run spawns
 * the same enemies in the same places. Spawner and follow state live on their entities; the waves'
 * state is the world's, saved with it.
 */

export interface Spawner {
  prefab: string;
  every: number;
  count: number;
  max: number;
  delay: number;
  area: { width?: number; height?: number; depth?: number };
  path: string | number[][];
}

export interface SpawnerState extends Spawner {
  /** Frames until the next one. */
  timer: number;
  spawned: number;
  /** Ids it made that are still alive. */
  alive: string[];
}

/** One group a wave spawns. */
export interface WaveSpawn {
  prefab: string;
  /** How many. Default 1. */
  count?: number;
  /** Seconds between them. Default 0.5; 0 = all at once. */
  every?: number;
  /** Seconds into the wave before the first. Default 0. */
  delay?: number;
  /** Where: an entity's position (a cave, a portal, the start of a road). */
  from?: string;
  /** Or a point. */
  x?: number;
  y?: number;
  z?: number;
  /** Anywhere in this box around that point. */
  area?: { width?: number; height?: number; depth?: number };
  /** What it spawns walks (it gets a `follow`): a track's id, or points. */
  path?: string | number[][];
  /** Names what it spawns, for tests: "queen" for one, "queen-1", "queen-2"... for more. Default wave<n>-<prefab>-<k>. */
  id?: string;
}

/** A wave in the scene's `waves` list. */
export interface WaveDef {
  name?: string;
  /** Starts at this many seconds into the scene (once the wave before it has started). */
  at?: number;
  /** Without `at`: seconds after the wave before it is cleared. Default 2 (0 for the first wave). */
  delay?: number;
  /** Clearing this wave wins the level. */
  win?: boolean;
  spawn: WaveSpawn[];
}

/** Where the waves are: saved with the world. */
export interface WavesState {
  /** The next wave to start (0-based). */
  next: number;
  /** Frame each wave started, or -1. */
  started: number[];
  /** Frame each wave was cleared, or -1. */
  cleared: number[];
  /** Waves under way: what each still has to spawn, and who it spawned that is alive. */
  active: { wave: number; groups: { left: number; timer: number }[]; alive: string[] }[];
}

/** Sets up an entity's spawner from its definition. */
export function createSpawn(entity: Entity, c: Record<string, Record<string, unknown> | undefined>, dimensions: 2 | 3): void {
  if (c.spawner) {
    const s = resolveComponent<Spawner>("spawner", c.spawner);
    entity.spawner = { ...s, area: { ...s.area }, path: typeof s.path === "string" ? s.path : s.path.map((p) => [...p]), timer: frames(s.delay), spawned: 0, alive: [] };
  }
}

export function createWaves(defs: readonly WaveDef[] | undefined): WavesState | undefined {
  if (!defs || defs.length === 0) return undefined;
  return { next: 0, started: defs.map(() => -1), cleared: defs.map(() => -1), active: [] };
}

/** A deep copy, for saving and restoring. */
export function copyWaves(state: WavesState | undefined): WavesState | undefined {
  return state && { next: state.next, started: [...state.started], cleared: [...state.cleared], active: state.active.map((a) => ({ wave: a.wave, groups: a.groups.map((g) => ({ ...g })), alive: [...a.alive] })) };
}

/** Gone, or dead and waiting on a script (onZero "event"): no longer holding a wave or a spawner's place. */
function gone(host: CombatHost, id: string): boolean {
  const e = host.entities.find((x) => x.id === id);
  return !e || !!e.removed || (!!e.health && e.health.current <= 0);
}

/** One spawn: at `base`, anywhere in `area` around it, walking `path` if there is one. */
function spawnOne(host: CombatHost, owner: string, tag: string, prefab: string, base: { x: number; y: number; z: number }, area: WaveSpawn["area"], path: string | number[][] | undefined, id?: string): Entity {
  const three = host.dimensions === 3;
  const spread = (size: number | undefined) => (size && size > 0 ? (host.random() - 0.5) * size : 0);
  const x = base.x + spread(area?.width);
  const y = base.y + spread(area?.height);
  const z = three ? base.z + spread(area?.depth) : 0;
  const components: Record<string, Record<string, unknown>> = { transform: { x, y, ...(three ? { z } : {}) } };
  // The one "follow" (track.ts) walks a track's points or its own.
  if (path && path.length > 0) components.follow = { path };
  const e = host.spawn(prefab, components, tag, id);
  host.emit({ type: "spawn", entity: e.id, spawner: owner, prefab, x, y, ...(three ? { z } : {}) });
  return e;
}

/** Spawners make their prefabs. Before physics. (What they spawn walks with "follow", in track.ts.) */
export function spawnBeforePhysics(host: CombatHost): void {
  for (const e of [...host.entities]) {
    if (e.removed) continue;
    if (e.spawner) updateSpawner(host, e, e.spawner);
  }
}

function updateSpawner(host: CombatHost, e: Entity, s: SpawnerState): void {
  s.alive = s.alive.filter((id) => !gone(host, id));
  if (s.count > 0 && s.spawned >= s.count) return;
  if (s.timer > 0 && --s.timer > 0) return;
  if (s.max > 0 && s.alive.length >= s.max) return; // waits for room
  const made = spawnOne(host, e.id, e.id, s.prefab, e.transform, s.area, s.path);
  s.alive.push(made.id);
  s.spawned++;
  s.timer = frames(s.every, 1);
}

/** Starts waves when their time comes, spawns their groups, and clears them. Before physics. */
export function updateWaves(host: CombatHost, defs: readonly WaveDef[], state: WavesState): void {
  while (state.next < defs.length) {
    const i = state.next;
    const def = defs[i]!;
    const ready =
      def.at !== undefined
        ? host.frame >= frames(def.at) && (i === 0 || state.started[i - 1]! >= 0)
        : i === 0
          ? host.frame >= frames(def.delay ?? 0)
          : state.cleared[i - 1]! >= 0 && host.frame - state.cleared[i - 1]! >= frames(def.delay ?? 2);
    if (!ready) break;
    state.started[i] = host.frame;
    state.active.push({ wave: i, groups: def.spawn.map((g) => ({ left: Math.max(0, Math.round(g.count ?? 1)), timer: frames(g.delay ?? 0) })), alive: [] });
    host.emit({ type: "wave", entity: "waves", wave: i + 1, name: def.name ?? "", x: 0, y: 0 });
    state.next++;
  }
  for (const a of [...state.active]) {
    const def = defs[a.wave]!;
    a.groups.forEach((g, k) => {
      const spawn = def.spawn[k]!;
      while (g.left > 0) {
        if (g.timer > 0 && --g.timer > 0) break;
        const from = spawn.from !== undefined ? host.entities.find((e) => e.id === spawn.from) : undefined;
        const base = from ? from.transform : { x: spawn.x ?? 0, y: spawn.y ?? 0, z: spawn.z ?? 0 };
        a.alive.push(spawnOne(host, "waves", `wave${a.wave + 1}-${spawn.prefab}`, spawn.prefab, base, spawn.area, spawn.path, waveSpawnId(def, a, k)).id);
        g.left--;
        g.timer = frames(spawn.every ?? 0.5);
        if (g.timer > 0) break;
      }
    });
    a.alive = a.alive.filter((id) => !gone(host, id));
    if (a.alive.length > 0 || a.groups.some((g) => g.left > 0)) continue;
    state.active.splice(state.active.indexOf(a), 1);
    state.cleared[a.wave] = host.frame;
    host.emit({ type: "waveclear", entity: "waves", wave: a.wave + 1, last: a.wave === defs.length - 1, x: 0, y: 0 });
    if (def.win) host.win("waves");
  }
}

/**
 * A name tests can use for the next thing group `k` spawns: its "id" ("queen" for one, "queen-1", "queen-2"...
 * for more), else wave<n>-<prefab>-<i>, i counting that prefab in this wave from 1 (across its groups).
 */
function waveSpawnId(def: WaveDef, a: WavesState["active"][number], k: number): string {
  const total = (j: number) => Math.max(0, Math.round(def.spawn[j]!.count ?? 1));
  const spawn = def.spawn[k]!;
  if (spawn.id !== undefined) return total(k) === 1 ? spawn.id : `${spawn.id}-${total(k) - a.groups[k]!.left + 1}`;
  const before = a.groups.reduce((sum, g, j) => sum + (def.spawn[j]!.prefab === spawn.prefab && def.spawn[j]!.id === undefined ? total(j) - g.left : 0), 0);
  return `wave${a.wave + 1}-${spawn.prefab}-${before + 1}`;
}

/** The wave under way (or last started), from 1; 0 before the first. */
export function currentWave(state: WavesState | undefined): number {
  return state ? state.started.filter((f) => f >= 0).length : 0;
}

// ------------------------------------------------------------------ checking

type Report = (code: string, path: string, message: string, fix?: string) => void;

export function validateSpawnEntity(components: Record<string, unknown>, path: string, label: string, prefabs: ReadonlySet<string> | undefined, prefabDefs: Record<string, unknown>, error: Report, warn: Report): void {
  const c = components as Record<string, Record<string, unknown> | undefined>;
  const spawner = isObject(c.spawner) ? c.spawner : undefined;
  if (spawner) {
    const name = spawner.prefab;
    if (typeof name === "string" && prefabs && !prefabs.has(name)) {
      error("E_UNKNOWN_PREFAB", `${path}.components.spawner.prefab`, `The spawner on entity ${label} makes "${name}", which isn't a prefab.`, `Create prefabs/${name}.prefab.json (or the scene's "prefabs").`);
    }
    if (spawner.area !== undefined) checkArea(spawner.area, `${path}.components.spawner.area`, label, error);
    if (((Array.isArray(spawner.path) && spawner.path.length > 0) || (typeof spawner.path === "string" && spawner.path !== "")) && typeof name === "string") checkWalker(name, prefabDefs, `${path}.components.spawner.path`, `The spawner on entity ${label}`, error);
  }
}

function checkArea(area: unknown, path: string, label: string, error: Report): void {
  if (!isObject(area)) return;
  for (const [key, value] of Object.entries(area)) {
    if (!["width", "height", "depth"].includes(key) || typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      error("E_INVALID_FIELD", `${path}.${key}`, `area on ${label} takes "width", "height" and (3D) "depth", sizes ≥ 0; got ${key}: ${JSON.stringify(value)}.`, 'Use e.g. "area": { "width": 200, "height": 40 }.');
    }
  }
}

/** What walks a path needs a body that moves. */
function checkWalker(prefab: string, prefabDefs: Record<string, unknown>, path: string, who: string, error: Report): void {
  const def = prefabDefs[prefab];
  const comps = isObject(def) && isObject(def.components) ? def.components : undefined;
  if (!comps) return;
  const body = isObject(comps.body) ? comps.body : undefined;
  if (!body || (body.type ?? "static") === "static") {
    error("E_FOLLOW_NEEDS_MOVING_BODY", path, `${who} gives "${prefab}" a path to walk, but its prefab has ${body ? "a static body" : "no body"}, so it can't.`, `Give prefab "${prefab}" a "body" with "type": "kinematic" or "dynamic".`);
  }
}

/** The scene's `waves` list. */
export function validateWaves(waves: unknown, prefabs: ReadonlySet<string>, prefabDefs: Record<string, unknown>, ids: ReadonlySet<string>, error: Report, warn: Report): void {
  const example = 'Use "waves": [{ "spawn": [{ "prefab": "slime", "count": 5, "every": 0.6, "from": "cave" }] }, { "delay": 3, "spawn": [...], "win": true }].';
  if (!Array.isArray(waves)) return void error("E_WAVES", "waves", '"waves" must be a list of waves.', example);
  if (waves.length === 0) warn("W_WAVES_EMPTY", "waves", '"waves" is empty, so nothing comes.', example);
  waves.forEach((wave: unknown, i: number) => {
    const at = `waves[${i}]`;
    if (!isObject(wave)) return void error("E_WAVES", at, `Wave ${i + 1} must be an object.`, example);
    for (const key of Object.keys(wave)) {
      if (!["name", "at", "delay", "win", "spawn"].includes(key)) warn("W_UNKNOWN_FIELD", `${at}.${key}`, `A wave has no field "${key}", so it is ignored.`, "Fields: name, at, delay, win, spawn.");
    }
    for (const key of ["at", "delay"] as const) {
      const v = wave[key];
      if (v !== undefined && (typeof v !== "number" || !Number.isFinite(v) || v < 0)) error("E_INVALID_FIELD", `${at}.${key}`, `waves[${i}].${key} must be seconds (a number ≥ 0), got ${JSON.stringify(v)}.`);
    }
    if (wave.name !== undefined && typeof wave.name !== "string") error("E_INVALID_FIELD", `${at}.name`, `waves[${i}].name must be a string.`);
    if (wave.win !== undefined && typeof wave.win !== "boolean") error("E_INVALID_FIELD", `${at}.win`, `waves[${i}].win must be true or false.`);
    if (!Array.isArray(wave.spawn) || wave.spawn.length === 0) return void error("E_WAVES", `${at}.spawn`, `Wave ${i + 1} spawns nothing: it needs a "spawn" list.`, 'Use "spawn": [{ "prefab": "slime", "count": 5, "from": "cave" }].');
    wave.spawn.forEach((group: unknown, k: number) => {
      const g = `${at}.spawn[${k}]`;
      if (!isObject(group)) return void error("E_WAVES", g, "Each spawn in a wave must be an object.", example);
      for (const key of Object.keys(group)) {
        if (!["prefab", "count", "every", "delay", "from", "x", "y", "z", "area", "path", "id"].includes(key)) {
          warn("W_UNKNOWN_FIELD", `${g}.${key}`, `A wave's spawn has no field "${key}", so it is ignored.`, "Fields: prefab, count, every, delay, from, x, y, z, area, path, id.");
        }
      }
      if (group.id !== undefined && (typeof group.id !== "string" || !/^[\w-]+$/.test(group.id))) error("E_WAVES", `${g}.id`, `The id of spawn ${k + 1} in wave ${i + 1} must be a name of letters, digits, - and _.`, 'E.g. "id": "queen".');
      if (typeof group.prefab !== "string" || group.prefab === "") error("E_MISSING_FIELD", `${g}.prefab`, `Spawn ${k + 1} of wave ${i + 1} needs a "prefab".`, 'E.g. "prefab": "slime".');
      else if (!prefabs.has(group.prefab)) error("E_UNKNOWN_PREFAB", `${g}.prefab`, `Wave ${i + 1} spawns "${group.prefab}", which isn't a prefab.`, `Create prefabs/${group.prefab}.prefab.json (or the scene's "prefabs").`);
      for (const key of ["count", "every", "delay", "x", "y", "z"] as const) {
        const v = group[key];
        const min = key === "count" ? 1 : key === "every" || key === "delay" ? 0 : -Infinity;
        if (v !== undefined && (typeof v !== "number" || !Number.isFinite(v) || v < min)) error("E_INVALID_FIELD", `${g}.${key}`, `${key} must be ${key === "count" ? "a whole number ≥ 1" : min === 0 ? "seconds ≥ 0" : "a number"}, got ${JSON.stringify(v)}.`);
      }
      if (group.from !== undefined) {
        if (typeof group.from !== "string" || !ids.has(group.from)) error("E_WAVE_FROM", `${g}.from`, `Wave ${i + 1} spawns from ${JSON.stringify(group.from)}, which isn't an entity in this scene.`, "Name an entity (a cave, a portal, the road's start), or give x and y.");
      } else if (group.x === undefined || group.y === undefined) {
        error("E_WAVE_FROM", g, `Spawn ${k + 1} of wave ${i + 1} doesn't say where: it needs "from" (an entity) or "x" and "y".`, 'E.g. "from": "cave", or "x": 900, "y": 100.');
      }
      if (group.area !== undefined) checkArea(group.area, `${g}.area`, `wave ${i + 1}`, error);
      if (group.path !== undefined) {
        const track = typeof group.path === "string" && group.path !== "";
        if (!track && (!Array.isArray(group.path) || !group.path.every((p) => Array.isArray(p) && (p.length === 2 || p.length === 3) && p.every((n) => typeof n === "number" && Number.isFinite(n))))) {
          error("E_INVALID_FIELD", `${g}.path`, `path must be a track's id or a list of [x, y] points, got ${JSON.stringify(group.path)}.`);
        } else if (track && !ids.has(group.path as string)) {
          error("E_FOLLOW_PATH", `${g}.path`, `Wave ${i + 1} sends "${group.prefab}" along "${group.path}", which isn't an entity in this scene.`, 'Name a "track" entity (one with "laps": 0 is a plain path), or give points [[x, y], ...].');
        } else if (typeof group.prefab === "string" && (track || (group.path as unknown[]).length > 0)) checkWalker(group.prefab, prefabDefs, `${g}.path`, `Wave ${i + 1}`, error);
      }
    });
  });
}

/** Printed by `ludra components waves`. */
export const WAVES_REFERENCE = `"waves" (scene level) sends enemies in waves: an arena, a shmup stage, tower defense.

  "waves": [
    { "name": "Slimes", "spawn": [{ "prefab": "slime", "count": 6, "every": 0.5, "from": "cave" }] },
    { "delay": 3, "spawn": [
        { "prefab": "bat", "count": 4, "every": 0.3, "x": 900, "y": 80, "area": { "height": 200 } },
        { "prefab": "creep", "count": 8, "every": 1, "x": 0, "y": 300, "path": [[200, 300], [200, 100], [960, 100]] } ] },
    { "at": 60, "name": "Boss", "spawn": [{ "prefab": "boss", "from": "throne" }], "win": true }
  ]

A wave:
  spawn   the groups it sends: [{ prefab, count = 1, every = 0.5 s (0 = all at once), delay = 0 s,
          from (an entity's position) or x, y (3D: z), area { width, height, depth } to scatter in
          (by the world's seed), path they walk: a track's id or [[x, y], ...] (they get a "follow"),
          id: what tests call them ("queen"; "queen-1", "queen-2"... when count > 1) }]
          Without an id they are wave<n>-<prefab>-<k>: "wave2-wasp-3" is wave 2's third wasp.
  delay   seconds after the wave before it is cleared (default 2; the first wave starts at once)
  at      or: seconds into the scene (overlapping waves are fine)
  win     clearing it wins the level
  name    shown by ludra play, passed with the event

A wave is cleared when everything it spawned is gone: dead, removed, or walked off the end of its
path ("follow" with "end": "remove"). Events: "wave" (wave: its number from 1, name) and "waveclear"
(wave, last). Tests: "events.waveclear >= 3", "wave == 2 at 10s", "alive.enemy == 0".
\`ludra review\` asks for a test that clears each wave; \`ludra fuzz\` reports waves with enemies nothing can kill.`;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Waves that can't be cleared: they spawn something with health that nothing in the scene can hurt
 * (see unkillableTeams). `scripted`: a script calls world.damage or world.kill, which can kill anything.
 */
export function unwinnableWaves(scene: { waves?: readonly WaveDef[]; entities: { components: Record<string, unknown> }[]; prefabs?: Record<string, { components: Record<string, unknown> }> }, scripted: boolean): { wave: number; prefabs: string[]; team: string }[] {
  const teams = new Set(unkillableTeams(scene, scripted).map((t) => t.team));
  if (teams.size === 0) return [];
  const teamOfPrefab = (name: string): string | undefined => {
    const c = scene.prefabs?.[name]?.components;
    if (!c || !isObject(c.health)) return undefined;
    const own = typeof c.health.team === "string" ? c.health.team : "";
    return own || (c.platformer || c.topdown || c.character ? "player" : "enemy");
  };
  const out: { wave: number; prefabs: string[]; team: string }[] = [];
  (scene.waves ?? []).forEach((wave, i) => {
    const stuck = [...new Set(wave.spawn.map((g) => g.prefab).filter((p) => teams.has(teamOfPrefab(p) ?? "")))];
    if (stuck.length > 0) out.push({ wave: i + 1, prefabs: stuck, team: teamOfPrefab(stuck[0]!)! });
  });
  return out;
}
