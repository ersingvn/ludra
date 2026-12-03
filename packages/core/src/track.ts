/**
 * Tracks and paths (v1.0 motion). A `track` is a line of points: racers pass its gates in order,
 * count laps and get places; `follow` walks anything along one (tower-defense enemies, rails, a
 * patrol on a curve); `driver` (vehicle.ts) steers a vehicle around it. Everything here is plain
 * arithmetic on the entities, so it is deterministic and saved with them.
 */
import { atan2 } from "./dmath.ts";
import { FIXED_DT } from "./time.ts";
import type { Entity } from "./world.ts";

export interface Track {
  /** [x, y] in px, or [x, y, z] in metres in 3D. */
  points: number[][];
  loop: boolean;
  /** Laps to race. 0: a path, not a race (for `follow` and drivers practising). */
  laps: number;
  /** Width of the road: a racer passes a gate within width / 2 of its point; beyond that it is off the road. 0 = 160 px (2D) or 12 m (3D). */
  width: number;
  /** A gate every this many points (point 0, the start and finish line, always is one). */
  every: number;
  /** The player must finish in this place or better to win; 0 = finishing at all wins. */
  winPlace: number;
  /** Seconds before the race starts: nobody moves until then. */
  countdown: number;
}

/** A racer's progress on a track. Lives on the track entity, so it is saved with it. */
export interface Racer {
  /** Laps completed. */
  lap: number;
  /** Index (into points) of the next gate to pass. */
  next: number;
  /** Gates passed in this lap, for positions. */
  passed: number;
  /** Frame the current lap started. */
  lapStart: number;
  /** Seconds each finished lap took. */
  laps: number[];
  /** Best lap in seconds, 0 until a lap is done. */
  best: number;
  /** Frame it finished the race, or -1. */
  finished: number;
  place: number;
  /** Where it was last frame, to see it cross a gate's line. */
  x: number;
  y: number;
  z: number;
}

export interface TrackState extends Track {
  racers: Record<string, Racer>;
  /** Places handed out at the finish so far. */
  finishers: number;
}

export interface Follow {
  /** A track's id, or the points themselves ([[x, y], ...], [x, y, z] in 3D). "" (with no `to`) = the first track. */
  path: string | number[][];
  /** Instead of a path: walk around walls to this entity, by world.findPath from where it starts. */
  to: string;
  speed: number;
  /** Where along the path it starts, in px (m). */
  start: number;
  /** At the end: stop there, go round again, or be removed (an enemy that got through). */
  end: "stop" | "loop" | "remove";
}

export interface FollowState extends Follow {
  /** How far along the path it is. */
  along: number;
  arrived: boolean;
  /** The way `to` found, worked out on its first frame (saved, so a restored world walks the same way). */
  found?: number[][];
}

export const TRACK_WIDTH_2D = 160;
export const TRACK_WIDTH_3D = 12;

type P = { x: number; y: number; z: number };

const pt = (p: readonly number[] | undefined, is3D: boolean): P => (is3D ? { x: p?.[0] ?? 0, y: p?.[1] ?? 0, z: p?.[2] ?? 0 } : { x: p?.[0] ?? 0, y: p?.[1] ?? 0, z: 0 });

/** In 2D the plane is x/y; in 3D tracks lie on the ground, x/z, and y follows along. */
function flat(p: P, is3D: boolean): { a: number; b: number } {
  return is3D ? { a: p.x, b: p.z } : { a: p.x, b: p.y };
}

export function trackWidth(t: Pick<Track, "width">, is3D: boolean): number {
  return t.width > 0 ? t.width : is3D ? TRACK_WIDTH_3D : TRACK_WIDTH_2D;
}

/** The path's segments: from point i to i + 1 (and back to 0 when it loops), with their lengths along the ground. */
export interface PathShape {
  points: P[];
  loop: boolean;
  /** Distance along the path at each point; the last entry is the whole length (back to the start when it loops). */
  at: number[];
  length: number;
}

export function pathShape(points: readonly (readonly number[])[], loop: boolean, is3D: boolean): PathShape {
  const ps = points.map((p) => pt(p, is3D));
  const at = [0];
  const n = loop ? ps.length : ps.length - 1;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = flat(ps[i]!, is3D);
    const b = flat(ps[(i + 1) % ps.length]!, is3D);
    total += Math.sqrt((b.a - a.a) * (b.a - a.a) + (b.b - a.b) * (b.b - a.b));
    at.push(total);
  }
  return { points: ps, loop, at, length: total };
}

/** The point `s` along a path (wrapping when it loops, clamped when it doesn't), and the way it runs there (unit, on the ground). */
export function pointAlong(shape: PathShape, s: number, is3D: boolean): { x: number; y: number; z: number; dx: number; dy: number } {
  const { points, at, length } = shape;
  if (points.length === 0) return { x: 0, y: 0, z: 0, dx: 1, dy: 0 };
  if (points.length === 1 || length === 0) return { ...points[0]!, dx: 1, dy: 0 };
  let d = s;
  if (shape.loop) d = ((d % length) + length) % length;
  else d = Math.min(Math.max(d, 0), length);
  let i = 0;
  while (i < at.length - 2 && at[i + 1]! < d) i++;
  const a = points[i]!;
  const b = points[(i + 1) % points.length]!;
  const seg = at[i + 1]! - at[i]!;
  const t = seg > 0 ? (d - at[i]!) / seg : 0;
  const fa = flat(a, is3D);
  const fb = flat(b, is3D);
  const dx = seg > 0 ? (fb.a - fa.a) / seg : 1;
  const dy = seg > 0 ? (fb.b - fa.b) / seg : 0;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, dx, dy };
}

/** The nearest place on the path to `p`: how far along it is, and how far from it (on the ground). */
export function nearestOnPath(shape: PathShape, p: P, is3D: boolean): { along: number; distance: number; segment: number } {
  const q = flat(p, is3D);
  let best = { along: 0, distance: Infinity, segment: 0 };
  const n = shape.at.length - 1;
  for (let i = 0; i < n; i++) {
    const a = flat(shape.points[i]!, is3D);
    const b = flat(shape.points[(i + 1) % shape.points.length]!, is3D);
    const ex = b.a - a.a;
    const ey = b.b - a.b;
    const len2 = ex * ex + ey * ey;
    const t = len2 > 0 ? Math.min(1, Math.max(0, ((q.a - a.a) * ex + (q.b - a.b) * ey) / len2)) : 0;
    const cx = a.a + ex * t - q.a;
    const cy = a.b + ey * t - q.b;
    const distance = Math.sqrt(cx * cx + cy * cy);
    if (distance < best.distance) best = { along: shape.at[i]! + (shape.at[i + 1]! - shape.at[i]!) * t, distance, segment: i };
  }
  if (n === 0 && shape.points[0]) {
    const a = flat(shape.points[0], is3D);
    best = { along: 0, distance: Math.sqrt((q.a - a.a) * (q.a - a.a) + (q.b - a.b) * (q.b - a.b)), segment: 0 };
  }
  return best;
}

/** The point indices that are gates, in order: 0 first (the line), then every `every`th. An open path's last point always is one (the finish). */
export function gateIndices(t: Pick<Track, "points" | "loop" | "every">): number[] {
  const n = t.points.length;
  const every = Math.max(1, Math.round(t.every));
  const gates: number[] = [];
  for (let i = 0; i < n; i += every) gates.push(i);
  if (!t.loop && gates[gates.length - 1] !== n - 1 && n > 1) gates.push(n - 1);
  return gates;
}

/** How far past a gate's line a point is (negative: before it), along the way the gate faces. */
export function pastGate(t: TrackState, index: number, at: { x: number; y: number; z?: number }, is3D: boolean): number {
  const g = flat(pt(t.points[index], is3D), is3D);
  const h = flat(at as P, is3D);
  const dir = gateDirection(t, index, is3D);
  return (h.a - g.a) * dir.a + (h.b - g.b) * dir.b;
}

/** The way a gate faces (along the track there), on the ground. */
function gateDirection(t: TrackState, index: number, is3D: boolean): { a: number; b: number } {
  const n = t.points.length;
  const prev = t.loop ? (index - 1 + n) % n : Math.max(0, index - 1);
  const next = t.loop ? (index + 1) % n : Math.min(n - 1, index + 1);
  const a = flat(pt(t.points[prev], is3D), is3D);
  const b = flat(pt(t.points[next], is3D), is3D);
  const dx = b.a - a.a;
  const dy = b.b - a.b;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  return { a: dx / len, b: dy / len };
}

export type TrackEvent =
  | { type: "gate"; entity: string; track: string; gate: number; x: number; y: number; z?: number }
  | { type: "lap"; entity: string; track: string; lap: number; lapTime: number; best: boolean; x: number; y: number; z?: number }
  | { type: "finish"; entity: string; track: string; place: number; raceTime: number; x: number; y: number; z?: number };

export interface TrackHost {
  readonly entities: readonly Entity[];
  readonly frame: number;
  readonly dimensions: 2 | 3;
  emit(event: TrackEvent): void;
}

/** Racers on a track: vehicles (the player's and drivers' that name it, or name none). */
export function racersOf(track: Entity, entities: readonly Entity[]): Entity[] {
  const first = entities.find((e) => e.track && e.track.laps > 0);
  return entities.filter((e) => {
    if (!e.vehicle || !e.body || e.removed) return false;
    const wanted = e.driver?.track ?? "";
    return wanted ? wanted === track.id : track === first;
  });
}

export function newRacer(e: Entity, frame: number): Racer {
  return { lap: 0, next: 0, passed: 0, lapStart: frame, laps: [], best: 0, finished: -1, place: 0, x: e.transform.x, y: e.transform.y, z: e.transform.z };
}

/**
 * Gates, laps and places, once a frame after physics. A racer passes a gate by crossing its line
 * (square to the track, width / 2 to each side of its point, plus half the racer's own length: any
 * part of it on the road counts) going forward. The race starts at the
 * start line: a lap is done crossing it again after every other gate.
 */
export function updateTracks(host: TrackHost): void {
  const is3D = host.dimensions === 3;
  for (const trackEntity of host.entities) {
    const t = trackEntity.track;
    if (!t || t.laps <= 0 || t.points.length < 2) continue;
    const gates = gateIndices(t);
    const half = trackWidth(t, is3D) / 2;
    const racers = racersOf(trackEntity, host.entities);
    for (const e of racers) {
      let r = t.racers[e.id];
      if (!r) {
        r = t.racers[e.id] = newRacer(e, host.frame);
        // Starting on or past the line: the first gate to pass is the next one.
        r.next = gates.length > 1 ? gates[1]! : gates[0]!;
        r.lapStart = Math.round(t.countdown * 60);
      }
      if (r.finished >= 0) {
        r.x = e.transform.x;
        r.y = e.transform.y;
        r.z = e.transform.z;
        continue;
      }
      const here = { x: e.transform.x, y: e.transform.y, z: e.transform.z };
      const before = { x: r.x, y: r.y, z: r.z };
      r.x = here.x;
      r.y = here.y;
      r.z = here.z;
      if (host.frame < Math.round(t.countdown * 60)) continue;
      const gp = pt(t.points[r.next], is3D);
      const dir = gateDirection(t, r.next, is3D);
      const g = flat(gp, is3D);
      const h = flat(here, is3D);
      const o = flat(before, is3D);
      const now = (h.a - g.a) * dir.a + (h.b - g.b) * dir.b;
      const then = (o.a - g.a) * dir.a + (o.b - g.b) * dir.b;
      const side = Math.abs(-(h.a - g.a) * dir.b + (h.b - g.b) * dir.a);
      const b = e.body;
      const reach = b ? Math.max(b.width, is3D ? b.depth || b.width : b.height) / 2 : 0;
      if (!(then < 0 && now >= 0 && side <= half + reach)) continue;
      // Through the gate.
      const where = is3D ? { x: gp.x, y: gp.y, z: gp.z } : { x: gp.x, y: gp.y };
      const position = gates.indexOf(r.next);
      const lastGate = t.loop ? 0 : gates[gates.length - 1]!;
      if (r.next === lastGate) {
        const time = round3((host.frame - r.lapStart) * FIXED_DT);
        r.lap++;
        r.laps.push(time);
        const best = r.best === 0 || time < r.best;
        if (best) r.best = time;
        r.lapStart = host.frame;
        r.passed = 0;
        host.emit({ type: "lap", entity: e.id, track: trackEntity.id, lap: r.lap, lapTime: time, best, ...where });
        const laps = t.loop ? t.laps : 1;
        if (r.lap >= laps) {
          r.finished = host.frame;
          r.place = ++t.finishers;
          const total = round3(r.laps.reduce((a, b) => a + b, 0));
          host.emit({ type: "finish", entity: e.id, track: trackEntity.id, place: r.place, raceTime: total, ...where });
          continue;
        }
        r.next = gates.length > 1 ? gates[1]! : gates[0]!;
      } else {
        r.passed++;
        host.emit({ type: "gate", entity: e.id, track: trackEntity.id, gate: r.next, ...where });
        r.next = gates[(position + 1) % gates.length]!;
      }
    }
    placeRacers(t, racers, is3D);
  }
}

/** How far a racer has come: laps, gates and the way to the next gate, in px (m). */
export function raceDistance(t: TrackState, id: string, e: Entity, is3D: boolean): number {
  const r = t.racers[id];
  if (!r) return 0;
  const shape = pathShape(t.points, t.loop, is3D);
  const gates = gateIndices(t);
  const nextAt = r.next === 0 ? shape.length : shape.at[r.next]!;
  const index = gates.indexOf(r.next);
  const prev = index > 0 ? gates[index - 1]! : t.loop ? gates[gates.length - 1]! : 0;
  const prevAt = r.next === 0 ? shape.at[prev]! : index > 0 ? shape.at[prev]! : 0;
  const near = nearestOnPath(shape, e.transform, is3D).along;
  // Within the stretch between the gates it has passed and the one it heads for.
  let into = near - prevAt;
  if (t.loop && into < -shape.length / 2) into += shape.length;
  // Behind the start line, not a whole lap ahead.
  if (t.loop && into > shape.length / 2 && into > nextAt - prevAt) into -= shape.length;
  into = Math.min(Math.max(into, 0), nextAt - prevAt);
  return r.lap * shape.length + prevAt + into;
}

function placeRacers(t: TrackState, racers: Entity[], is3D: boolean): void {
  const order = racers
    .map((e) => ({ e, r: t.racers[e.id]!, d: raceDistance(t, e.id, e, is3D) }))
    .filter((x) => x.r)
    .sort((a, b) => {
      const fa = a.r.finished >= 0;
      const fb = b.r.finished >= 0;
      if (fa !== fb) return fa ? -1 : 1;
      if (fa && fb) return a.r.place - b.r.place;
      if (a.d !== b.d) return b.d - a.d;
      return a.e.id < b.e.id ? -1 : 1;
    });
  order.forEach((x, i) => {
    if (x.r.finished < 0) x.r.place = i + 1;
  });
}

export type FollowEvent = { type: "arrive"; entity: string; path: string; x: number; y: number; z?: number };

export interface FollowHost {
  entities: readonly Entity[];
  dimensions: 2 | 3;
  gravity: number;
  emit(event: FollowEvent): void;
  remove(e: Entity): void;
  /** world.findPath for a walker of `size` from its center, or undefined when there is no way. */
  findPath(from: Entity, to: Entity): { x: number; y: number; z?: number }[] | undefined;
}

/** The points a follower walks, and what to call them in its "arrive" event; undefined while it has none. */
function followPoints(host: FollowHost, e: Entity, f: FollowState): { points: number[][]; loop: boolean; name: string } | undefined {
  const is3D = host.dimensions === 3;
  if (Array.isArray(f.path) && f.path.length > 0) {
    // A path of its own starts where the entity stands when its first point is somewhere else, so it
    // walks to that point (a spawner's one-point path is "walk there") instead of jumping. Worked out
    // on its first frame and kept in `found`, which is saved.
    if (!f.found) {
      const first = f.path[0]!;
      // A walker on the ground in a side view only goes along x: its height is gravity's.
      const level = !is3D && e.body?.type === "dynamic" && host.gravity > 0;
      const here = is3D ? [e.transform.x, e.transform.y, e.transform.z] : [e.transform.x, level ? (first[1] ?? e.transform.y) : e.transform.y];
      const there = here.every((v, i) => v === (first[i] ?? (i === 2 ? 0 : v)));
      f.found = there ? f.path.map((q) => [...q]) : [here, ...f.path.map((q) => [...q])];
    }
    return f.found.length > 1 ? { points: f.found, loop: false, name: "path" } : undefined;
  }
  if (f.to) {
    if (!f.found) {
      const target = host.entities.find((x) => x.id === f.to);
      const way = target ? host.findPath(e, target) : undefined;
      const here = is3D ? [e.transform.x, e.transform.y, e.transform.z] : [e.transform.x, e.transform.y];
      f.found = [here, ...(way ?? []).map((p) => (is3D ? [p.x, p.y, p.z ?? 0] : [p.x, p.y]))];
    }
    return f.found.length > 1 ? { points: f.found, loop: false, name: f.to } : undefined;
  }
  const id = typeof f.path === "string" ? f.path : "";
  const track = id ? host.entities.find((x) => x.id === id && x.track) : host.entities.find((x) => x.track);
  return track?.track && track.track.points.length > 0 ? { points: track.track.points, loop: track.track.loop, name: track.id } : undefined;
}

/**
 * Moves `follow` entities along their path by velocity, so physics carries them (and whoever rides a
 * kinematic one). A dynamic body pulled by gravity in a side view walks along x and falls on its own.
 * One blocked by a wall goes on from where it really is, instead of being dragged through.
 */
export function updateFollowers(host: FollowHost): void {
  const is3D = host.dimensions === 3;
  for (const e of [...host.entities]) {
    const f = e.follow;
    const b = e.body;
    if (!f || e.removed || (b && b.type === "static")) continue;
    // A knockback (combat.ts) holds it a moment: its path can't steer it meanwhile.
    if ((e.health?.knockedLeft ?? 0) > 0) continue;
    const way = followPoints(host, e, f);
    if (!way) continue;
    const shape = pathShape(way.points, way.loop || f.end === "loop", is3D);
    const level = !!b && b.type === "dynamic" && !is3D && host.gravity > 0;
    const falls = !!b && b.type === "dynamic" && (level || is3D);
    const halt = () => {
      if (!b) return;
      b.vx = 0;
      b.vz = 0;
      if (!falls) b.vy = 0;
    };
    if (f.arrived) {
      halt();
      continue;
    }
    if (b && b.type === "dynamic" && f.along > 0) {
      // Where it really got to (a wall, a push): no further along than it is.
      const real = nearestOnPath(shape, e.transform, is3D).along;
      if (real < f.along && !(shape.loop && f.along - real > shape.length / 2)) f.along = real;
    }
    f.along += f.speed * FIXED_DT;
    let arrived = false;
    if (f.along >= shape.length) {
      // "loop" goes round again (an open path closes back to its first point); otherwise it is there.
      if (f.end === "loop" && shape.length > 0) f.along -= shape.length;
      else {
        f.along = shape.length;
        arrived = true;
      }
    }
    const p = pointAlong(shape, f.along, is3D);
    if (b) {
      b.vx = (p.x - e.transform.x) / FIXED_DT;
      if (!level) b.vy = is3D && falls ? b.vy : (p.y - e.transform.y) / FIXED_DT;
      if (is3D) b.vz = (p.z - e.transform.z) / FIXED_DT;
      // Faces where it walks, like a hunter.
      if (is3D && (p.dx !== 0 || p.dy !== 0)) e.transform.rotationY = (atan2(-p.dx, -p.dy) * 180) / Math.PI;
    } else {
      e.transform.x = p.x;
      e.transform.y = p.y;
      e.transform.z = p.z;
    }
    if (arrived) {
      f.arrived = true;
      host.emit({ type: "arrive", entity: e.id, path: way.name, ...(is3D ? { x: p.x, y: p.y, z: p.z } : { x: p.x, y: p.y }) });
      if (f.end === "remove") host.remove(e);
    }
  }
}

/** The race as scripts and tests see it: each racer's lap, place, best lap and finish. */
export interface RaceView {
  laps: number;
  countdown: number;
  /** next: the index (into the track's points) of the gate it must pass next. */
  racers: { id: string; lap: number; place: number; best: number; finished: boolean; laps: number[]; next: number }[];
}

export function raceView(entities: readonly Entity[], frame: number): RaceView | undefined {
  const track = entities.find((e) => e.track && e.track.laps > 0);
  const t = track?.track;
  if (!t) return undefined;
  return {
    laps: t.loop ? t.laps : 1,
    countdown: Math.max(0, round3(t.countdown - frame * FIXED_DT)),
    racers: Object.entries(t.racers)
      .map(([id, r]) => ({ id, lap: r.lap, place: r.place, best: r.best, finished: r.finished >= 0, laps: [...r.laps], next: r.next }))
      .sort((a, b) => a.place - b.place),
  };
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}
