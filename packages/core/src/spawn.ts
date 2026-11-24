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
  path: number[][];
}

export interface SpawnerState extends Spawner {
  /** Frames until the next one. */
  timer: number;
  spawned: number;
  /** Ids it made that are still alive. */
  alive: string[];
}

export interface Follow {
  path: number[][];
  to: string;
  speed: number;
  end: "stop" | "loop" | "remove";
}

export interface FollowState extends Follow {
  /** The point it walks to next. */
  index: number;
  /** The way, once known (`to` is looked up on its first frame). */
  points: { x: number; y: number; z: number }[];
  started: boolean;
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
  /** Points what it spawns walks through (it gets a `follow`). */
  path?: number[][];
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

/** Sets up an entity's spawner and follow from its definition. */
export function createSpawn(entity: Entity, c: Record<string, Record<string, unknown> | undefined>, dimensions: 2 | 3): void {
  if (c.spawner) {
    const s = resolveComponent<Spawner>("spawner", c.spawner);
    entity.spawner = { ...s, area: { ...s.area }, path: s.path.map((p) => [...p]), timer: frames(s.delay), spawned: 0, alive: [] };
  }
  if (c.follow) {
    const f = resolveComponent<Follow>("follow", c.follow);
    if (dimensions === 3 && c.follow.speed === undefined) f.speed = 3;
    const t = entity.transform;
    entity.follow = { ...f, path: f.path.map((p) => [...p]), index: 0, points: f.path.map((p) => ({ x: p[0] ?? t.x, y: p[1] ?? t.y, z: dimensions === 3 ? (p[2] ?? t.z) : 0 })), started: false };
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
function spawnOne(host: CombatHost, owner: string, tag: string, prefab: string, base: { x: number; y: number; z: number }, area: WaveSpawn["area"], path: number[][] | undefined): Entity {
  const three = host.dimensions === 3;
  const spread = (size: number | undefined) => (size && size > 0 ? (host.random() - 0.5) * size : 0);
  const x = base.x + spread(area?.width);
  const y = base.y + spread(area?.height);
  const z = three ? base.z + spread(area?.depth) : 0;
  const components: Record<string, Record<string, unknown>> = { transform: { x, y, ...(three ? { z } : {}) } };
  if (path && path.length > 0) components.follow = { path };
  const e = host.spawn(prefab, components, tag);
  host.emit({ type: "spawn", entity: e.id, spawner: owner, prefab, x, y, ...(three ? { z } : {}) });
  return e;
}

/** Spawners make their prefabs; followers walk. Before physics. */
export function spawnBeforePhysics(host: CombatHost): void {
  for (const e of [...host.entities]) {
    if (e.removed) continue;
    if (e.spawner) updateSpawner(host, e, e.spawner);
    if (e.follow) updateFollow(host, e, e.follow);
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

function updateFollow(host: CombatHost, e: Entity, f: FollowState): void {
  const b = e.body;
  if (!b || b.type === "static" || knocked(e)) return;
  const t = e.transform;
  if (!f.started) {
    f.started = true;
    if (f.to !== "") {
      const target = host.entities.find((x) => x.id === f.to);
      const way = target ? host.findPath(t, target.transform, Math.max(b.width, b.height)) : undefined;
      f.points = (way ?? []).map((p) => ({ x: p.x, y: p.y, z: p.z ?? 0 }));
    }
  }
  const three = host.dimensions === 3;
  // Gravity pulls a dynamic body: it walks along the ground and falls on its own.
  const level = b.type === "dynamic" && host.gravity > 0;
  const next = f.points[f.index];
  if (!next) {
    if (f.end === "remove" && f.points.length > 0) host.remove(e);
    b.vx = 0;
    if (!level) b.vy = 0;
    b.vz = 0;
    return;
  }
  const dx = next.x - t.x;
  const dy = level ? 0 : next.y - t.y;
  const dz = three ? next.z - t.z : 0;
  const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const step = f.speed / FPS;
  let speed = f.speed;
  if (distance <= step + 1e-9) {
    // Lands on the point this frame, then heads for the next one.
    speed = distance * FPS;
    f.index++;
    if (f.index >= f.points.length && f.end === "loop") f.index = 0;
  }
  const scale = distance > 0 ? speed / distance : 0;
  b.vx = dx * scale;
  if (!level) b.vy = dy * scale;
  b.vz = dz * scale;
  // Faces where it walks, like a hunter.
  if (three && distance > 0 && (dx !== 0 || dz !== 0)) e.transform.rotationY = (atan2(-dx, -dz) * 180) / Math.PI;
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
        a.alive.push(spawnOne(host, "waves", `wave${a.wave + 1}-${spawn.prefab}`, spawn.prefab, base, spawn.area, spawn.path).id);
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
    if (Array.isArray(spawner.path) && spawner.path.length > 0 && typeof name === "string") checkWalker(name, prefabDefs, `${path}.components.spawner.path`, `The spawner on entity ${label}`, error);
  }
  const follow = isObject(c.follow) ? c.follow : undefined;
  if (follow) {
    const body = isObject(c.body) ? c.body : undefined;
    if (body && (body.type ?? "static") === "static") {
      error("E_FOLLOW_NEEDS_MOVING_BODY", `${path}.components.body.type`, `Entity ${label} has "follow" but a static body, so it can't walk.`, 'Use "type": "kinematic" (it glides along the path) or "dynamic" (it bumps into things).');
    }
    const hasPath = Array.isArray(follow.path) && follow.path.length > 0;
    const hasTo = typeof follow.to === "string" && follow.to !== "";
    if (!hasPath && !hasTo && !path.startsWith("prefabs")) {
      warn("W_FOLLOW_NOWHERE", `${path}.components.follow`, `Entity ${label} has "follow" with no "path" and no "to", so it stands still.`, 'Give it "path": [[x, y], ...] or "to": "<entity id>". (A spawner\'s or a wave\'s "path" gives one to what it spawns.)');
    }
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
        if (!["prefab", "count", "every", "delay", "from", "x", "y", "z", "area", "path"].includes(key)) {
          warn("W_UNKNOWN_FIELD", `${g}.${key}`, `A wave's spawn has no field "${key}", so it is ignored.`, "Fields: prefab, count, every, delay, from, x, y, z, area, path.");
        }
      }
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
        if (!Array.isArray(group.path) || !group.path.every((p) => Array.isArray(p) && (p.length === 2 || p.length === 3) && p.every((n) => typeof n === "number" && Number.isFinite(n)))) {
          error("E_INVALID_FIELD", `${g}.path`, `path must be a list of [x, y] points, got ${JSON.stringify(group.path)}.`);
        } else if (typeof group.prefab === "string" && group.path.length > 0) checkWalker(group.prefab, prefabDefs, `${g}.path`, `Wave ${i + 1}`, error);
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
          (by the world's seed), path [[x, y], ...] they walk (they get a "follow") }]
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
