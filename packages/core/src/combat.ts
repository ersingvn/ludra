import { resolveComponent } from "./components.ts";
import { atan2, cos, sin } from "./dmath.ts";
import { viewOf } from "./motion3d.ts";
import { FPS } from "./time.ts";
import type { Action } from "./types.ts";
import type { Entity } from "./world.ts";

/**
 * Combat (v1.0 part A): health, damage with teams, projectiles, shooters and melee. Everything here
 * runs in the simulation, one fixed frame at a time, with timers counted in whole frames and angles
 * from dmath, so a fight plays out the same on every machine. Its state lives on the entities
 * (`entity.health`, `entity.shooter`...), so World.save()/restore() carry it bit for bit.
 */

// ------------------------------------------------------------------ components

export interface Health {
  max: number;
  team: string;
  invulnerable: number;
  onZero: "" | "remove" | "respawn" | "event";
  score: number;
  drop: string;
  lose: boolean;
  hud: "auto" | "hearts" | "bar" | "none";
}

export interface HealthState extends Health {
  /** Health left. */
  current: number;
  /** Frames it can't be hurt for. */
  invulnerableLeft: number;
  /** Frames a knockback still holds it: its controller, patrol or chase can't steer it meanwhile. */
  knockedLeft: number;
  /** Where it respawns (onZero "respawn" for a non-player). */
  homeX: number;
  homeY: number;
  homeZ: number;
}

export interface Damage {
  amount: number;
  to: string[];
  knockback: number;
  once: boolean;
}

export interface DamageState extends Damage {
  /** The side it is on: its own health's team, or a projectile's shooter's. */
  team: string;
  /** Who it touched last frame, so a hit lands when touching starts. */
  touching: string[];
  /** Who it already hurt (`once`). */
  hit: string[];
}

export interface Projectile {
  speed: number;
  life: number;
  pierce: number;
  bounce: number;
  homing: number;
}

export interface ProjectileState extends Projectile {
  /** Frames left. */
  left: number;
  /** The way it flies (unit length). */
  dx: number;
  dy: number;
  dz: number;
  /** Who fired it: never hurt by it. */
  owner: string;
  pierced: number;
  bounced: number;
}

export interface Pattern {
  count: number;
  spread: number;
  spin: number;
}

export interface Shooter {
  projectile: string;
  rate: number;
  /** "facing" | "pointer" | "stick" | "target", or degrees. */
  aim: string | number;
  trigger: "" | "action" | "jump" | "always";
  target: string;
  range: number;
  pattern: Partial<Pattern>;
  offset: number;
  delay: number;
  hitscan: boolean;
  damage: number;
  distance: number;
  /** aim "target": shoot where a moving target will be. auto = lead what isn't a player. */
  lead: "auto" | "always" | "never";
}

export interface ShooterState extends Omit<Shooter, "pattern"> {
  pattern: Pattern;
  /** Frames until it can fire again. */
  cooldown: number;
  /** Degrees the pattern has turned (spin). */
  turned: number;
  shots: number;
}

export interface Melee {
  damage: number;
  width: number;
  height: number;
  reach: number;
  windup: number;
  active: number;
  recovery: number;
  trigger: "" | "action" | "jump" | "always";
  knockback: number;
  to: string[];
}

export interface MeleeState extends Melee {
  phase: "ready" | "windup" | "active" | "recovery";
  /** Frames left in this phase. */
  timer: number;
  /** Who this strike already hurt. */
  hit: string[];
  /** Pressed again during the swing: it swings again as soon as it can. */
  queued: boolean;
}

/** Which way an entity faces, for aim "facing" and melee (unit length). */
export interface Facing {
  x: number;
  y: number;
  z: number;
}

/** The events combat fires. `x`/`y` (and `z` in 3D) is where it happened. */
export type CombatEvent = { x: number; y: number; z?: number } & (
  /** `entity` lost `amount` health to `from` (the bullet, sword or body that touched it), fired by `by`. */
  | { type: "hit"; entity: string; from: string; by: string; amount: number; health: number }
  /** `entity`'s health reached 0. */
  | { type: "dead"; entity: string; from: string; team: string }
  /** A shooter fired `count` shots (`hit`: what a hitscan ray struck; tx/ty/tz: where the ray ended). */
  | { type: "shoot"; entity: string; count: number; hit?: string; tx?: number; ty?: number; tz?: number }
  /** A melee strike began. */
  | { type: "swing"; entity: string }
  /** A spawner, or a wave, made `entity`. */
  | { type: "spawn"; entity: string; spawner: string; prefab: string }
  /** Wave number `wave` (from 1) started. */
  | { type: "wave"; entity: string; wave: number; name: string }
  /** Everything wave `wave` spawned is gone. `last`: it was the last wave. */
  | { type: "waveclear"; entity: string; wave: number; last: boolean }
);

/** What combat needs from the world. The world builds it; nothing else does. */
export interface CombatHost {
  readonly dimensions: 2 | 3;
  readonly width: number;
  readonly height: number;
  readonly gravity: number;
  readonly frame: number;
  readonly entities: readonly Entity[];
  emit(event: CombatEvent): void;
  remove(entity: Entity): void;
  /** A player dies (and respawns, or the game is over), as from a hazard. */
  killPlayer(player: Entity, cause: string): void;
  gameOver(entity: string, cause: string): void;
  win(entity: string): void;
  isPlayer(entity: Entity): boolean;
  overlaps(a: Entity, b: Entity, margin?: number): boolean;
  /** The first body on the line, sensors included. */
  raycast(from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }, ignore: Entity[]): { entity: Entity; x: number; y: number; z?: number } | undefined;
  /** A prefab made into an entity (validated), with these components merged over it. Its id is `id` when given and free, else starts with `owner`. */
  spawn(prefab: string, components: Record<string, Record<string, unknown>>, owner: string, id?: string): Entity;
  /** How fast a prefab's projectile flies (its speed, or the default), or undefined when it has no projectile. */
  projectileSpeed(prefab: string): number | undefined;
  random(): number;
  findPath(from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }, size: number): { x: number; y: number; z?: number }[] | undefined;
  /** world.pointer, once the game has pointer input (part B); undefined until then. */
  pointer(): { x: number; y: number; z?: number } | undefined;
  addScore(points: number): void;
  held(action: Action): boolean;
  pressed(action: Action): boolean;
}

export const AIMS = ["facing", "pointer", "stick", "target"] as const;

/** Seconds to whole frames, at least `min`. */
export function frames(seconds: number, min = 0): number {
  return Math.max(min, Math.round(seconds * FPS));
}

const is3D = (host: { dimensions: 2 | 3 }) => host.dimensions === 3;

/** A player-controlled entity, as far as its components say. */
function controlled(c: Record<string, unknown>): boolean {
  return !!(c.platformer || c.topdown || c.character);
}

/**
 * Sets up an entity's combat components from its definition. Called by the world for every entity
 * it creates, scene or spawned.
 */
export function createCombat(entity: Entity, c: Record<string, Record<string, unknown> | undefined>, dimensions: 2 | 3): void {
  const player = controlled(c);
  const t = entity.transform;
  const team = (own: string) => own || (player ? "player" : "enemy");
  if (c.health) {
    const h = resolveComponent<Health>("health", c.health);
    entity.health = { ...h, team: team(h.team), current: h.max, invulnerableLeft: 0, knockedLeft: 0, homeX: t.x, homeY: t.y, homeZ: t.z };
  }
  const side = entity.health?.team ?? team("");
  if (c.damage) {
    const d = resolveComponent<Damage>("damage", c.damage);
    entity.damage = { ...d, to: [...d.to], team: side, touching: [], hit: [] };
  }
  if (c.projectile) {
    const p = resolveComponent<Projectile>("projectile", c.projectile);
    if (dimensions === 3 && c.projectile.speed === undefined) p.speed = 20;
    entity.projectile = { ...p, left: frames(p.life, 1), dx: 1, dy: 0, dz: 0, owner: "", pierced: 0, bounced: 0 };
  }
  if (c.shooter) {
    const s = resolveComponent<Shooter>("shooter", c.shooter);
    const pattern = { count: Math.max(1, Math.round(numberOr(s.pattern.count, 1))), spread: numberOr(s.pattern.spread, 0), spin: numberOr(s.pattern.spin, 0) };
    entity.shooter = { ...s, pattern, cooldown: frames(s.delay), turned: 0, shots: 0 };
  }
  if (c.melee) {
    const m = resolveComponent<Melee>("melee", c.melee);
    entity.melee = { ...m, to: [...m.to], phase: "ready", timer: 0, hit: [], queued: false };
  }
  if (c.shooter || c.melee) {
    const aim = entity.shooter?.aim;
    entity.facing = typeof aim === "number" ? direction(aim, dimensions) : dimensions === 3 ? direction(t.rotationY, 3) : { x: 1, y: 0, z: 0 };
  }
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Degrees to a unit direction: 2D clockwise from right (+y down); 3D a turn around y, 0 = -z (as rotationY). */
export function direction(degrees: number, dimensions: 2 | 3): Facing {
  const a = (degrees * Math.PI) / 180;
  return dimensions === 3 ? { x: -sin(a), y: 0, z: -cos(a) } : { x: cos(a), y: sin(a), z: 0 };
}

/** Turns a direction by `degrees`: clockwise on screen in 2D, around y in 3D (as rotationY grows). */
function turn(d: Facing, degrees: number, dimensions: 2 | 3): Facing {
  if (degrees === 0) return d;
  const a = (degrees * Math.PI) / 180;
  const c = cos(a);
  const s = sin(a);
  return dimensions === 3 ? { x: d.x * c + d.z * s, y: d.y, z: d.z * c - d.x * s } : { x: d.x * c - d.y * s, y: d.x * s + d.y * c, z: 0 };
}

function unit(x: number, y: number, z: number): Facing | undefined {
  const length = Math.sqrt(x * x + y * y + z * z);
  return length > 1e-9 ? { x: x / length, y: y / length, z: z / length } : undefined;
}

/** The side an entity fights on: its health's team, else "player" for players and "enemy" for everything else. */
export function teamOf(host: CombatHost, e: Entity): string {
  return e.health?.team ?? (host.isPlayer(e) ? "player" : "enemy");
}

/** Whether a dealer on `team` that lists `to` hurts `target`'s team. */
export function hurts(team: string, to: readonly string[], target: string): boolean {
  return to.length > 0 ? to.includes(target) : target !== team;
}

/** Living things with health that `team`/`to` may hurt, other than `self`. */
function foes(host: CombatHost, self: Entity, team: string, to: readonly string[]): Entity[] {
  return host.entities.filter((e) => e !== self && !e.removed && e.health && e.health.current > 0 && hurts(team, to, e.health.team));
}

function distance2(a: Entity, b: { x: number; y: number; z: number }): number {
  const dx = b.x - a.transform.x;
  const dy = b.y - a.transform.y;
  const dz = b.z - a.transform.z;
  return dx * dx + dy * dy + dz * dz;
}

/** The nearest of `candidates` to `e` (the first on a tie, so it stays deterministic). */
function nearest(e: Entity, candidates: Entity[]): Entity | undefined {
  let best: Entity | undefined;
  let bestD = Infinity;
  for (const c of candidates) {
    const d = distance2(e, c.transform);
    if (d < bestD) {
      best = c;
      bestD = d;
    }
  }
  return best;
}

/** What a shooter or melee goes for: an entity id, a team, or "" for the nearest thing it can hurt. */
function targetOf(host: CombatHost, e: Entity, target: string, to: readonly string[]): Entity | undefined {
  if (target !== "") {
    const byId = host.entities.find((x) => x.id === target && !x.removed);
    if (byId) return byId;
    return nearest(e, host.entities.filter((x) => x !== e && !x.removed && x.health && x.health.current > 0 && x.health.team === target));
  }
  return nearest(e, foes(host, e, teamOf(host, e), to));
}

// ------------------------------------------------------------------ the frame

/**
 * Before physics: where shooters and swordsmen face, firing, swings winding up, projectiles flying
 * and homing. Players act on the input given.
 */
export function combatBeforePhysics(host: CombatHost): void {
  for (const e of [...host.entities]) {
    if (e.removed) continue;
    if (e.health) {
      if (e.health.invulnerableLeft > 0) e.health.invulnerableLeft--;
      if (e.health.knockedLeft > 0) e.health.knockedLeft--;
    }
    if (e.facing) updateFacing(host, e);
    if (e.shooter) updateShooter(host, e, e.shooter);
    if (e.melee) updateMelee(host, e, e.melee);
    if (e.projectile) {
      if (--e.projectile.left <= 0) {
        host.remove(e);
        continue;
      }
      steer(host, e, e.projectile);
    }
  }
}

/** After physics: projectiles meet walls and the world's edge, damage lands, swords strike. */
export function combatAfterPhysics(host: CombatHost): void {
  for (const p of host.entities.filter((e) => e.projectile && e.body && !e.removed)) hitWalls(host, p);
  for (const dealer of host.entities.filter((e) => e.damage && e.body && !e.removed)) touchDamage(host, dealer);
  for (const e of host.entities.filter((x) => x.melee?.phase === "active" && !x.removed)) strike(host, e, e.melee!);
}

/** Players face the way they press; anything else the way it moves. 3D: its turn (rotationY). */
function updateFacing(host: CombatHost, e: Entity): void {
  const f = e.facing!;
  if (is3D(host)) {
    const d = direction(e.transform.rotationY, 3);
    // A pitch (rotationX) tilts the aim up or down, e.g. a first-person camera looking up.
    const pitch = (e.transform.rotationX * Math.PI) / 180;
    const along = cos(pitch);
    Object.assign(f, { x: d.x * along, y: sin(pitch), z: d.z * along });
    return;
  }
  if (host.isPlayer(e)) {
    const d = keys(host, e);
    if (d) Object.assign(f, d);
    return;
  }
  const b = e.body;
  if (!b) return;
  const sideView = host.gravity > 0 && b.type === "dynamic";
  const d = sideView ? (b.vx !== 0 ? { x: Math.sign(b.vx), y: 0, z: 0 } : undefined) : unit(b.vx, b.vy, 0);
  if (d) Object.assign(f, d);
}

/** The direction the arrow keys point (side view: only left/right), or undefined when none is held. */
function keys(host: CombatHost, e: Entity): Facing | undefined {
  const x = (host.held("right") ? 1 : 0) - (host.held("left") ? 1 : 0);
  const sideView = !!e.platformer;
  const y = sideView ? 0 : (host.held("down") ? 1 : 0) - (host.held("up") ? 1 : 0);
  return unit(x, y, 0);
}

/** True when an entity's trigger fires this frame: a player's held (shooter) or pressed (melee) button, or always. */
function triggered(host: CombatHost, e: Entity, trigger: string, held: boolean): boolean | undefined {
  const button = (trigger || (host.isPlayer(e) ? "action" : "always")) as Action | "always";
  if (button === "always") return undefined; // decided by range
  return held ? host.held(button) : host.pressed(button);
}

function updateShooter(host: CombatHost, e: Entity, s: ShooterState): void {
  s.turned = (s.turned + s.pattern.spin / FPS) % 360;
  if (s.cooldown > 0) s.cooldown--;
  if (s.cooldown > 0) return;
  const pressed = triggered(host, e, s.trigger, true);
  if (pressed === false) return;
  const target = s.aim === "target" || s.range > 0 ? targetOf(host, e, s.target, []) : undefined;
  if (s.range > 0 && (!target || distance2(e, target.transform) > s.range * s.range)) return;
  if (pressed === undefined && s.aim === "target" && !target) return; // nothing to shoot at
  const aim = aimOf(host, e, s, target);
  if (!aim) return;
  fire(host, e, s, aim);
  s.cooldown = frames(1 / s.rate, 1);
}

/** Where a shooter aims this frame. */
function aimOf(host: CombatHost, e: Entity, s: ShooterState, target: Entity | undefined): Facing | undefined {
  // A looking character (or a plane) in 3D aims where it looks, up and down too.
  const facing = (is3D(host) ? viewOf(e)?.dir : undefined) ?? e.facing ?? { x: 1, y: 0, z: 0 };
  if (typeof s.aim === "number") return direction(s.aim, host.dimensions);
  switch (s.aim) {
    case "pointer": {
      const p = host.pointer();
      if (!p) return facing;
      return unit(p.x - e.transform.x, p.y - e.transform.y, is3D(host) ? (p.z ?? e.transform.z) - e.transform.z : 0) ?? facing;
    }
    case "stick":
      return (is3D(host) ? undefined : keys(host, e)) ?? facing;
    case "target": {
      if (!target) return undefined;
      const lead = s.lead === "always" || (s.lead === "auto" && !host.isPlayer(target)) ? leadTime(host, e, s, target) : 0;
      const v = target.body ?? { vx: 0, vy: 0, vz: 0 };
      const t = target.transform;
      return unit(t.x + v.vx * lead - e.transform.x, t.y + v.vy * lead - e.transform.y, t.z + v.vz * lead - e.transform.z) ?? facing;
    }
    default:
      return facing;
  }
}

/**
 * Seconds until a shot meets a target that keeps its velocity: the smallest t > 0 with
 * |P + V t| = speed × t. 0 (aim straight at it) for hitscan, a still target, or one too fast to catch.
 */
function leadTime(host: CombatHost, e: Entity, s: ShooterState, target: Entity): number {
  const speed = s.hitscan ? undefined : host.projectileSpeed(s.projectile);
  const b = target.body;
  if (!speed || !b) return 0;
  const px = target.transform.x - e.transform.x;
  const py = target.transform.y - e.transform.y;
  const pz = target.transform.z - e.transform.z;
  const a = b.vx * b.vx + b.vy * b.vy + b.vz * b.vz - speed * speed;
  const bb = 2 * (px * b.vx + py * b.vy + pz * b.vz);
  const c = px * px + py * py + pz * pz;
  let t: number;
  if (Math.abs(a) < 1e-9) t = bb < 0 ? -c / bb : 0;
  else {
    const disc = bb * bb - 4 * a * c;
    if (disc < 0) return 0;
    const root = Math.sqrt(disc);
    const t1 = (-bb - root) / (2 * a);
    const t2 = (-bb + root) / (2 * a);
    t = t1 > 0 && t2 > 0 ? Math.min(t1, t2) : Math.max(t1, t2);
  }
  return t > 0 && Number.isFinite(t) ? t : 0;
}

/** One volley: the pattern's shots around `aim`, turned by its spin so far. */
function fire(host: CombatHost, e: Entity, s: ShooterState, aim: Facing): void {
  const { count, spread } = s.pattern;
  const ring = spread >= 360;
  let hit: { id: string; at: { x: number; y: number; z: number } } | undefined;
  for (let i = 0; i < count; i++) {
    const offset = count === 1 ? 0 : ring ? (i * 360) / count : -spread / 2 + (i * spread) / (count - 1);
    const d = turn(aim, offset + s.turned, host.dimensions);
    if (s.hitscan) {
      const result = hitscan(host, e, s, d);
      if (i === 0 || (!hit && result.id)) hit = result;
    } else shot(host, e, s, d);
  }
  s.shots++;
  const at = start(host, e, aim, s.offset);
  host.emit({
    type: "shoot",
    entity: e.id,
    count,
    ...(hit ? { ...(hit.id ? { hit: hit.id } : {}), tx: hit.at.x, ty: hit.at.y, ...(is3D(host) ? { tz: hit.at.z } : {}) } : {}),
    ...at,
  });
}

/** Where shots leave from: just outside the shooter's body along `d`, or `offset` ahead. */
function start(host: CombatHost, e: Entity, d: Facing, offset: number): { x: number; y: number; z?: number } {
  const b = e.body;
  const reach = offset > 0 ? offset : b ? (Math.abs(d.x) * b.width + Math.abs(d.y) * b.height + Math.abs(d.z) * (b.depth || b.width)) / 2 + (is3D(host) ? 0.05 : 2) : 0;
  const t = origin(host, e);
  return { x: t.x + d.x * reach, y: t.y + d.y * reach, ...(is3D(host) ? { z: t.z + d.z * reach } : {}) };
}

function shot(host: CombatHost, e: Entity, s: ShooterState, d: Facing): void {
  if (s.projectile === "") return;
  const at = start(host, e, d, s.offset);
  const transform: Record<string, unknown> = { x: at.x, y: at.y, ...(is3D(host) ? { z: at.z } : {}) };
  const p = host.spawn(s.projectile, { transform }, e.id);
  const team = teamOf(host, e);
  if (p.damage) p.damage.team = team;
  const speed = p.projectile?.speed ?? 480;
  if (p.projectile) Object.assign(p.projectile, { dx: d.x, dy: d.y, dz: d.z, owner: e.id });
  if (p.body) {
    p.body.vx = d.x * speed;
    p.body.vy = d.y * speed;
    p.body.vz = d.z * speed;
  }
}

/** Where shots come from: a looking character's eyes in 3D (where its camera is), else its centre. */
function origin(host: CombatHost, e: Entity): { x: number; y: number; z: number } {
  return (is3D(host) ? viewOf(e)?.eye : undefined) ?? e.transform;
}

/** An instant ray: the first thing with health it can hurt takes the damage; a wall stops it. */
function hitscan(host: CombatHost, e: Entity, s: ShooterState, d: Facing): { id: string; at: { x: number; y: number; z: number } } {
  const reach = s.distance > 0 ? s.distance : is3D(host) ? 100 : 1000;
  const t = origin(host, e);
  const from = { x: t.x, y: t.y, z: t.z };
  const to = { x: t.x + d.x * reach, y: t.y + d.y * reach, z: t.z + d.z * reach };
  const ignore: Entity[] = [e];
  const team = teamOf(host, e);
  for (let tries = 0; tries < 16; tries++) {
    const ray = host.raycast(from, to, ignore);
    if (!ray) break;
    const at = { x: ray.x, y: ray.y, z: ray.z ?? 0 };
    const target = ray.entity;
    if (target.health && target.health.current > 0 && hurts(team, [], target.health.team)) {
      applyDamage(host, target, s.damage, e, { by: e.id, dir: d });
      return { id: target.id, at };
    }
    if (target.body && !target.body.sensor && !target.projectile && !(target.health && !hurts(team, [], target.health.team))) return { id: "", at };
    ignore.push(target);
  }
  return { id: "", at: to };
}

/** A kinematic projectile flies along its direction at its speed, turning toward a target if it homes. */
function steer(host: CombatHost, e: Entity, p: ProjectileState): void {
  const b = e.body;
  if (!b || b.type === "dynamic") return; // a dynamic one arcs under gravity on its own
  if (p.homing > 0) {
    const owner = host.entities.find((x) => x.id === p.owner);
    const team = e.damage?.team ?? (owner ? teamOf(host, owner) : "");
    const target = nearest(e, foes(host, e, team, e.damage?.to ?? []).filter((x) => x.id !== p.owner));
    if (target) {
      const t = target.transform;
      const three = is3D(host);
      // On the ground plane in 3D (x/z), on screen in 2D.
      const [ax, ay] = three ? [p.dx, p.dz] : [p.dx, p.dy];
      const [tx, ty] = three ? [t.x - e.transform.x, t.z - e.transform.z] : [t.x - e.transform.x, t.y - e.transform.y];
      const angle = (atan2(ax * ty - ay * tx, ax * tx + ay * ty) * 180) / Math.PI;
      const most = p.homing / FPS;
      const by = Math.max(-most, Math.min(most, angle));
      // 2D turns clockwise for a positive angle (+y down); the ground plane turns the other way round.
      const d = turn({ x: p.dx, y: p.dy, z: p.dz }, three ? -by : by, host.dimensions);
      Object.assign(p, { dx: d.x, dy: d.y, dz: d.z });
    }
  }
  b.vx = p.dx * p.speed;
  b.vy = p.dy * p.speed;
  b.vz = p.dz * p.speed;
}

/** A projectile that meets a solid bounces off it (while it has bounces) or is gone; so is one that leaves the world. */
function hitWalls(host: CombatHost, p: Entity): void {
  const state = p.projectile!;
  const t = p.transform;
  if (!is3D(host) && (t.x < -64 || t.y < -64 || t.x > host.width + 64 || t.y > host.height + 64)) {
    host.remove(p);
    return;
  }
  for (const wall of host.entities) {
    if (wall === p || wall.removed || !wall.body || wall.body.sensor || wall.projectile || wall.health || wall.id === state.owner) continue;
    if (!host.overlaps(p, wall)) continue;
    if (state.bounced >= state.bounce) {
      host.remove(p);
      return;
    }
    state.bounced++;
    bounceOff(host, p, wall);
  }
}

/** Reflects off the face it went in least deep through, only while still moving into it (so it never flips twice). */
function bounceOff(host: CombatHost, p: Entity, wall: Entity): void {
  const a = p.body!;
  const b = wall.body!;
  const s = p.projectile!;
  const gap = (axis: "x" | "y" | "z", size: number, other: number) => (size + other) / 2 - Math.abs(p.transform[axis] - wall.transform[axis]);
  const depths: ["x" | "y" | "z", number][] = [
    ["x", gap("x", a.width, b.width)],
    ["y", gap("y", a.height, b.height)],
  ];
  if (is3D(host)) depths.push(["z", gap("z", a.depth || a.width, b.depth || b.width)]);
  depths.sort((m, n) => m[1] - n[1]);
  const axis = depths[0]![0];
  const key = axis === "x" ? "dx" : axis === "y" ? "dy" : "dz";
  const into = Math.sign(wall.transform[axis] - p.transform[axis]);
  if (Math.sign(s[key]) === into || s[key] === 0) s[key] = -s[key];
  const v = axis === "x" ? "vx" : axis === "y" ? "vy" : "vz";
  if (Math.sign(a[v]) === into) a[v] = -a[v];
}

/** A dealer's new touches land; a lingering touch lands again once the target can be hurt again. */
function touchDamage(host: CombatHost, dealer: Entity): void {
  const d = dealer.damage!;
  const now: string[] = [];
  for (const target of [...host.entities]) {
    if (dealer.removed) break;
    if (target === dealer || target.removed || !target.health || !target.body || target.health.current <= 0) continue;
    if (dealer.projectile && target.id === dealer.projectile.owner) continue;
    if (!hurts(d.team, d.to, target.health.team)) continue;
    if (!host.overlaps(dealer, target, is3D(host) ? 0.02 : 1)) continue;
    now.push(target.id);
    if (d.once && d.hit.includes(target.id)) continue;
    const fresh = !d.touching.includes(target.id);
    if (!fresh && target.health.invulnerable <= 0) continue;
    const dir = dealer.projectile ? { x: dealer.projectile.dx, y: dealer.projectile.dy, z: dealer.projectile.dz } : undefined;
    if (!applyDamage(host, target, d.amount, dealer, { by: dealer.projectile?.owner || dealer.id, knockback: d.knockback, dir })) continue;
    if (d.once) d.hit.push(target.id);
    const p = dealer.projectile;
    if (p && ++p.pierced > p.pierce) host.remove(dealer);
  }
  d.touching = now;
}

function updateMelee(host: CombatHost, e: Entity, m: MeleeState): void {
  const pressed = triggered(host, e, m.trigger, false);
  // A press during a swing is remembered, so mashing never loses a swing (input buffering).
  if (pressed && m.phase !== "ready") m.queued = true;
  if (m.phase === "ready") {
    const go = m.queued || (pressed ?? inReach(host, e, m));
    m.queued = false;
    if (!go) return;
    m.phase = "windup";
    m.timer = frames(m.windup);
  } else if (m.timer > 0) m.timer--;
  if (m.timer > 0) return;
  if (m.phase === "windup") {
    m.phase = "active";
    m.timer = frames(m.active, 1);
    m.hit = [];
    host.emit({ type: "swing", entity: e.id, ...at(host, e) });
  } else if (m.phase === "active") {
    m.phase = "recovery";
    m.timer = frames(m.recovery);
    if (m.timer === 0) m.phase = "ready";
  } else if (m.phase === "recovery") m.phase = "ready";
}

/** The strike box: in front of the entity, along its facing. */
function strikeBox(host: CombatHost, e: Entity, m: MeleeState): { x: number; y: number; z: number; w: number; h: number; d: number } {
  const unitSize = is3D(host) ? 1 : 32;
  const w = m.width || unitSize;
  const h = m.height || unitSize;
  const f = e.facing ?? { x: 1, y: 0, z: 0 };
  const b = e.body;
  const half = b ? (Math.abs(f.x) * b.width + Math.abs(f.y) * b.height + Math.abs(f.z) * (b.depth || b.width)) / 2 : 0;
  const reach = m.reach || half + w / 2;
  const t = e.transform;
  const alongX = Math.abs(f.x) >= Math.abs(is3D(host) ? f.z : f.y);
  if (is3D(host)) return { x: t.x + f.x * reach, y: t.y + f.y * reach, z: t.z + f.z * reach, w: alongX ? w : h, h, d: alongX ? h : w };
  return { x: t.x + f.x * reach, y: t.y + f.y * reach, z: 0, w: alongX ? w : h, h: alongX ? h : w, d: 0 };
}

function boxHits(host: CombatHost, box: ReturnType<typeof strikeBox>, target: Entity): boolean {
  const b = target.body;
  if (!b) return false;
  const t = target.transform;
  const apart = (a: number, c: number, size: number, other: number) => Math.abs(a - c) * 2 < size + other;
  return apart(box.x, t.x, box.w, b.width) && apart(box.y, t.y, box.h, b.height) && (!is3D(host) || apart(box.z, t.z, box.d, b.depth || b.width));
}

function inReach(host: CombatHost, e: Entity, m: MeleeState): boolean {
  const box = strikeBox(host, e, m);
  return foes(host, e, teamOf(host, e), m.to).some((target) => boxHits(host, box, target));
}

function strike(host: CombatHost, e: Entity, m: MeleeState): void {
  const box = strikeBox(host, e, m);
  for (const target of foes(host, e, teamOf(host, e), m.to)) {
    if (m.hit.includes(target.id) || !boxHits(host, box, target)) continue;
    m.hit.push(target.id);
    applyDamage(host, target, m.damage, e, { by: e.id, knockback: m.knockback, dir: e.facing });
  }
}

/**
 * Takes health from `target` (with feedback: a "hit" event, knockback, its invulnerable time), and
 * when it reaches 0 the entity is dead. False when nothing happened: no health, already dead, or
 * still invulnerable from the last hit.
 */
export function applyDamage(host: CombatHost, target: Entity, amount: number, source: Entity | undefined, options: { by?: string; knockback?: number; dir?: Facing } = {}): boolean {
  const h = target.health;
  if (!h || target.removed || h.current <= 0 || h.invulnerableLeft > 0 || !(amount > 0)) return false;
  h.current = Math.max(0, h.current - amount);
  h.invulnerableLeft = frames(h.invulnerable);
  const from = source?.id ?? "script";
  if (options.knockback && options.knockback > 0 && target.body && target.body.type !== "static") knock(host, target, source, options.knockback, options.dir);
  host.emit({ type: "hit", entity: target.id, from, by: options.by ?? from, amount, health: h.current, ...at(host, target) });
  if (h.current <= 0) die(host, target, from);
  return true;
}

/** Pushes the target away from the source for a moment its own movement can't override. */
function knock(host: CombatHost, target: Entity, source: Entity | undefined, speed: number, dir?: Facing): void {
  const b = target.body!;
  const t = target.transform;
  const away = (source && unit(t.x - source.transform.x, t.y - source.transform.y, t.z - source.transform.z)) || dir || { x: 0, y: -1, z: 0 };
  if (is3D(host)) {
    b.vx = away.x * speed;
    b.vz = away.z * speed;
    b.vy = Math.max(b.vy, speed * 0.3);
  } else if (host.gravity > 0 && b.type === "dynamic") {
    // A side view: back and a little up, so it reads as a hit and not a slide.
    b.vx = (away.x === 0 ? Math.sign(dir?.x ?? 1) : Math.sign(away.x)) * speed;
    b.vy = -speed * 0.5;
  } else {
    b.vx = away.x * speed;
    b.vy = away.y * speed;
  }
  target.health!.knockedLeft = 9;
}

/** Health reached 0: "dead", points, a drop, then what onZero says. */
function die(host: CombatHost, e: Entity, from: string): void {
  const h = e.health!;
  const where = at(host, e);
  host.emit({ type: "dead", entity: e.id, from, team: h.team, ...where });
  if (h.score !== 0) host.addScore(h.score);
  if (h.drop !== "") host.spawn(h.drop, { transform: { x: e.transform.x, y: e.transform.y, ...(is3D(host) ? { z: e.transform.z } : {}) } }, e.id);
  if (h.lose) host.gameOver(e.id, from);
  const player = host.isPlayer(e);
  const onZero = h.onZero || (player ? "respawn" : "remove");
  if (onZero === "event") return;
  if (onZero === "remove") {
    if (player) host.killPlayer(e, from);
    else host.remove(e);
    return;
  }
  if (player) {
    host.killPlayer(e, from);
    return;
  }
  e.transform.x = h.homeX;
  e.transform.y = h.homeY;
  e.transform.z = h.homeZ;
  if (e.body) Object.assign(e.body, { vx: 0, vy: 0, vz: 0 });
  restoreHealth(e);
}

/** Full health, and a moment of grace: a player coming back from death. */
export function restoreHealth(e: Entity): void {
  const h = e.health;
  if (!h) return;
  h.current = h.max;
  h.invulnerableLeft = frames(h.invulnerable);
  h.knockedLeft = 0;
}

/** Gives back health, up to max. */
export function heal(e: Entity, amount: number): void {
  const h = e.health;
  if (!h || h.current <= 0) return;
  h.current = Math.min(h.max, h.current + amount);
}

/** True while a knockback holds the entity: controllers, patrols and chases leave its velocity alone. */
export function knocked(e: Entity): boolean {
  return (e.health?.knockedLeft ?? 0) > 0;
}

function at(host: CombatHost, e: Entity): { x: number; y: number; z?: number } {
  return { x: e.transform.x, y: e.transform.y, ...(is3D(host) ? { z: e.transform.z } : {}) };
}

/** Living entities with health, by team, for snapshots and `alive.<team>` assertions. Undefined when nothing has health. */
export function aliveByTeam(entities: readonly Entity[]): Record<string, number> | undefined {
  let any = false;
  const alive: Record<string, number> = {};
  for (const e of entities) {
    if (!e.health || e.removed) continue;
    any = true;
    if (e.health.current > 0) alive[e.health.team] = (alive[e.health.team] ?? 0) + 1;
  }
  return any ? alive : undefined;
}

// ------------------------------------------------------------------ checking

type Report = (code: string, path: string, message: string, fix?: string) => void;

/** True when `aim` is one of AIMS or a number of degrees; otherwise the problem. */
export function aimProblem(aim: unknown): string | undefined {
  if (typeof aim === "number" && Number.isFinite(aim)) return undefined;
  if (typeof aim === "string" && (AIMS as readonly string[]).includes(aim)) return undefined;
  return `must be ${AIMS.map((a) => `"${a}"`).join(", ")} or a number of degrees, got ${JSON.stringify(aim) ?? "nothing"}.`;
}

/** Combat checks on one entity's (or prefab's) components, past the field table. */
export function validateCombatEntity(components: Record<string, unknown>, path: string, label: string, prefabs: ReadonlySet<string> | undefined, error: Report, warn: Report): void {
  const c = components as Record<string, Record<string, unknown> | undefined>;
  const body = isObject(c.body) ? c.body : undefined;
  const shooter = isObject(c.shooter) ? c.shooter : undefined;
  if (shooter) {
    const problem = shooter.aim === undefined ? undefined : aimProblem(shooter.aim);
    if (problem) error("E_INVALID_FIELD", `${path}.components.shooter.aim`, `shooter.aim on entity ${label} ${problem}`, 'Use "facing" (the way it moves), "target" (the nearest thing it can hurt), "pointer", "stick", or degrees: -90 is up in 2D.');
    const projectile = shooter.projectile;
    if (shooter.hitscan !== true && (typeof projectile !== "string" || projectile === "")) {
      error("E_SHOOTER_NO_PROJECTILE", `${path}.components.shooter.projectile`, `The shooter on entity ${label} has nothing to fire.`, 'Name a prefab with a "projectile" component, e.g. "projectile": "bullet", or set "hitscan": true for an instant ray.');
    } else if (typeof projectile === "string" && projectile !== "" && prefabs && !prefabs.has(projectile)) {
      error("E_UNKNOWN_PREFAB", `${path}.components.shooter.projectile`, `The shooter on entity ${label} fires "${projectile}", which isn't a prefab.`, `Create prefabs/${projectile}.prefab.json (or the scene's "prefabs") with a body, a "projectile" and a "damage".`);
    }
    const pattern = shooter.pattern;
    if (isObject(pattern)) {
      for (const [key, value] of Object.entries(pattern)) {
        if (!["count", "spread", "spin"].includes(key)) warn("W_UNKNOWN_FIELD", `${path}.components.shooter.pattern.${key}`, `shooter.pattern has no field "${key}", so it is ignored.`, "Fields: count, spread, spin.");
        else if (typeof value !== "number" || !Number.isFinite(value) || (key !== "spin" && value < (key === "count" ? 1 : 0))) {
          error("E_INVALID_FIELD", `${path}.components.shooter.pattern.${key}`, `shooter.pattern.${key} on entity ${label} must be ${key === "count" ? "a whole number ≥ 1" : key === "spread" ? "degrees ≥ 0" : "degrees per second"}, got ${JSON.stringify(value)}.`);
        }
      }
    }
  }
  if (isObject(c.projectile) && body && body.sensor !== true) {
    warn("W_PROJECTILE_SOLID", `${path}.components.body.sensor`, `The projectile ${label} has a solid body, so it shoves what it hits instead of passing into it.`, 'Set "sensor": true on its body.');
  }
  if (isObject(c.projectile) && body && (body.type ?? "static") === "static") {
    error("E_PROJECTILE_STATIC", `${path}.components.body.type`, `The projectile ${label} has a static body, so it can't fly.`, 'Use "type": "kinematic" (straight lines) or "dynamic" (arcs under gravity).');
  }
  if (isObject(c.health) && typeof c.health.drop === "string" && c.health.drop !== "" && prefabs && !prefabs.has(c.health.drop)) {
    error("E_UNKNOWN_PREFAB", `${path}.components.health.drop`, `Entity ${label} drops "${c.health.drop}", which isn't a prefab.`, `Create prefabs/${c.health.drop}.prefab.json, or leave "drop" out.`);
  }
  if (isObject(c.damage) && isObject(c.hazard)) {
    warn("W_HAZARD_AND_DAMAGE", `${path}.components`, `Entity ${label} has "hazard" and "damage": a player touching it is hurt by one and killed by the other.`, 'Keep "damage" (and give the player "health"), or set "damage" on the hazard instead: "hazard": { "damage": 1 }.');
  }
  for (const name of ["damage", "melee"] as const) {
    const to = isObject(c[name]) ? c[name]!.to : undefined;
    if (Array.isArray(to) && to.some((team) => team === "")) error("E_INVALID_FIELD", `${path}.components.${name}.to`, `${name}.to on entity ${label} has an empty team name.`, 'Teams are names like "player" or "enemy".');
  }
}

/** Something that can take health away, as far as a scene says: on which side, and which teams it names. */
interface Dealer {
  team: string;
  to: string[];
}

/**
 * Teams that have health but that nothing in the scene can hurt: an enemy no bullet, sword, spike or
 * script can kill makes a wave or a level that can't be won. `scripted`: a script calls
 * world.damage or world.kill, which can kill anything.
 */
export function unkillableTeams(scene: { entities: { components: Record<string, unknown> }[]; prefabs?: Record<string, { components: Record<string, unknown> }> }, scripted: boolean): { team: string; ids: string[] }[] {
  if (scripted) return [];
  const all = [...scene.entities.map((e, i) => ({ id: (e as { id?: string }).id ?? `entities[${i}]`, c: e.components })), ...Object.entries(scene.prefabs ?? {}).map(([name, p]) => ({ id: `prefab ${name}`, c: p.components }))];
  const prefabs = scene.prefabs ?? {};
  const side = (c: Record<string, unknown>) => {
    const h = isObject(c.health) && typeof c.health.team === "string" ? c.health.team : "";
    return h || (c.platformer || c.topdown || c.character ? "player" : "enemy");
  };
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  const dealers: Dealer[] = [];
  for (const { c } of all) {
    const team = side(c);
    if (isObject(c.damage)) dealers.push({ team, to: list(c.damage.to) });
    if (isObject(c.melee)) dealers.push({ team, to: list(c.melee.to) });
    if (isObject(c.hazard) && typeof c.hazard.damage === "number" && c.hazard.damage > 0) dealers.push({ team, to: ["player"] });
    if (isObject(c.shooter)) {
      if (c.shooter.hitscan === true) dealers.push({ team, to: [] });
      const shot = typeof c.shooter.projectile === "string" ? prefabs[c.shooter.projectile]?.components : undefined;
      if (shot && isObject(shot.damage)) dealers.push({ team, to: list(shot.damage.to) });
    }
  }
  const teams = new Map<string, string[]>();
  for (const { id, c } of all) {
    if (!isObject(c.health)) continue;
    const team = side(c);
    if (team === "player") continue; // players die from hazards and falls, too
    teams.set(team, [...(teams.get(team) ?? []), id]);
  }
  return [...teams].filter(([team]) => !dealers.some((d) => hurts(d.team, d.to, team))).map(([team, ids]) => ({ team, ids }));
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
