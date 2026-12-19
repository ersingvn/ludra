/**
 * Vehicles (v1.0 motion). A `vehicle` turns controls (gas, brake, steer, drift, boost) into motion:
 * in 2D a top-down car with grip, drift and boost on the arcade (or Rapier) body; in 3D the same
 * controls go to Rapier's raycast vehicle (wheels and suspension, in @ludra/physics). A `driver`
 * makes the controls instead of the keys, following a `track` as an opponent. All arithmetic is
 * + - * / and sqrt with dmath's trigonometry, so cars drive the same on every machine.
 */
import { atan2, cos, sin } from "./dmath.ts";
import { FIXED_DT } from "./time.ts";
import { nearestOnPath, pastGate, pathShape, pointAlong, raceDistance, trackWidth, type TrackState } from "./track.ts";
import type { Action } from "./types.ts";
import type { Entity } from "./world.ts";

export interface Vehicle {
  maxSpeed: number;
  accel: number;
  brake: number;
  reverse: number;
  drag: number;
  turn: number;
  grip: number;
  drift: number;
  boostSpeed: number;
  boostTime: number;
  boosts: number;
  offroad: number;
  autoGas: boolean;
  /** 3D only: wheel radius, suspension rest length and stiffness. */
  wheelRadius: number;
  suspension: number;
  stiffness: number;
  /** 3D only: seconds on its roof or side, nearly still, before it is put back on its wheels (0 = never). */
  selfRight: number;
}

/** What the vehicle is told to do this frame, by the keys or a driver. */
export interface VehicleControl {
  /** 1 = full gas, -1 = full brake (then reverse). */
  throttle: number;
  /** -1 = full left, 1 = full right. */
  steer: number;
  drift: boolean;
  /** Boost pressed this frame. */
  boost: boolean;
  /** Top speed scale (a driver's skill and rubber band). */
  limit: number;
}

export interface VehicleState extends Vehicle {
  /** Forward speed (negative backing up), px/s (m/s). */
  speed: number;
  /** Where the steering is, eased toward the control's: -1..1. */
  steer: number;
  /** Frames of boost left, and boosts left to use (-1: unlimited). */
  boostLeft: number;
  boostsLeft: number;
  drifting: boolean;
  /** Seconds the current drift has lasted: long ones give a short boost when they end. */
  driftTime: number;
  /** The way the drift turns (-1 left, 1 right): steering the other way ends it with no boost. */
  driftDir: number;
  /** Off the track's road this frame: top speed times `offroad`. */
  offTrack: boolean;
  /** 3D: frames it has lain on its roof or side, nearly still. */
  upsideDown: number;
  /** A driver going back for the gate it missed: that gate's index, else -1. */
  backFor: number;
  control: VehicleControl;
}

export interface Driver {
  track: string;
  skill: number;
  rubberBand: number;
}

/** 3D defaults, in metres and m/s: a quick road car. */
export const VEHICLE_3D: Partial<Vehicle> = { maxSpeed: 28, accel: 12, brake: 30, reverse: 8, drag: 3, turn: 90 };

const DEG = Math.PI / 180;
/** How fast the steering moves from one side to the other: full lock in 1/8 s. */
const STEER_RATE = 8;
/** Below this share of top speed a car can't drift and turns less. */
const DRIFT_MIN = 0.3;
const TURN_FULL = 0.25;
/** A drift this long gives a mini-turbo of MINI_TURBO seconds when it ends. */
const DRIFT_BOOST_AFTER = 0.8;
const MINI_TURBO = 0.5;

export const NO_CONTROL: VehicleControl = { throttle: 0, steer: 0, drift: false, boost: false, limit: 1 };

export function newVehicleState(v: Vehicle): VehicleState {
  return { ...v, speed: 0, steer: 0, boostLeft: 0, boostsLeft: v.boosts, drifting: false, driftTime: 0, driftDir: 0, offTrack: false, upsideDown: 0, backFor: -1, control: { ...NO_CONTROL } };
}

/** The player's controls from the keys: up gas, down brake and reverse, left/right steer, action drift, jump boost. */
export function keyControl(v: Vehicle, held: ReadonlySet<Action>, pressed: ReadonlySet<Action>): VehicleControl {
  const gas = held.has("up") || (v.autoGas && !held.has("down")) ? 1 : 0;
  return {
    throttle: gas - (held.has("down") ? 1 : 0),
    steer: (held.has("right") ? 1 : 0) - (held.has("left") ? 1 : 0),
    drift: held.has("action"),
    boost: pressed.has("jump"),
    limit: 1,
  };
}

export type VehicleEvent = { type: "boost"; entity: string; kind: "boost" | "drift"; x: number; y: number; z?: number };

/** Steering, drift and boost: what both 2D and 3D share. Returns the speed limit for this frame. */
function common(e: Entity, ctl: VehicleControl, emit: (event: VehicleEvent) => void, is3D: boolean): number {
  const v = e.vehicle!;
  v.control = ctl;
  const step = STEER_RATE * FIXED_DT;
  v.steer += Math.min(step, Math.max(-step, ctl.steer - v.steer));
  const where = is3D ? { x: e.transform.x, y: e.transform.y, z: e.transform.z } : { x: e.transform.x, y: e.transform.y };
  const fast = Math.abs(v.speed) > v.maxSpeed * DRIFT_MIN;
  const turning = ctl.steer > 0 ? 1 : ctl.steer < 0 ? -1 : 0;
  // A drift holds one way: flicking the steering across ends it (no boost for wiggling).
  if (v.drifting && turning !== 0 && turning !== v.driftDir) {
    v.driftTime = 0;
    v.driftDir = turning;
  }
  const drifting = ctl.drift && fast && turning !== 0;
  if (drifting) {
    if (!v.drifting) v.driftDir = turning;
    v.driftTime += FIXED_DT;
  } else {
    if (v.driftTime >= DRIFT_BOOST_AFTER && fast) {
      v.boostLeft = Math.max(v.boostLeft, Math.round(MINI_TURBO * 60));
      emit({ type: "boost", entity: e.id, kind: "drift", ...where });
    }
    v.driftTime = 0;
  }
  v.drifting = drifting;
  if (ctl.boost && v.boostLeft === 0 && v.boostsLeft !== 0 && v.boostTime > 0) {
    v.boostLeft = Math.round(v.boostTime * 60);
    if (v.boostsLeft > 0) v.boostsLeft--;
    emit({ type: "boost", entity: e.id, kind: "boost", ...where });
  }
  const boosting = v.boostLeft > 0;
  if (boosting) v.boostLeft--;
  return v.maxSpeed * (boosting ? v.boostSpeed : 1) * (v.offTrack ? v.offroad : 1) * ctl.limit;
}

/**
 * Drives a 2D car one frame: turn by the steering (more the faster it goes, the other way backing
 * up), then split the velocity into forward and sideways: gas and brake change the forward part,
 * grip takes the sideways part away (little of it while drifting, so the car slides).
 */
export function driveVehicle2D(e: Entity, ctl: VehicleControl, track: Entity | undefined, emit: (event: VehicleEvent) => void): void {
  const v = e.vehicle!;
  const b = e.body!;
  v.offTrack = isOffroad(e, track, false);
  const limit = common(e, ctl, emit, false);
  const turnShare = Math.min(1, Math.abs(v.speed) / (v.maxSpeed * TURN_FULL)) * (v.speed < 0 ? -1 : 1);
  let heading = e.transform.rotation + v.steer * v.turn * (v.drifting ? 1.2 : 1) * turnShare * FIXED_DT;
  heading = normalizeDegrees(heading);
  const fx = cos(heading * DEG);
  const fy = sin(heading * DEG);
  let s = b.vx * fx + b.vy * fy;
  let l = -b.vx * fy + b.vy * fx;
  s = accelerate(v, s, ctl.throttle, limit, v.boostLeft > 0);
  // Grip turns the slide back into the way the car points: most of it while drifting (a drift
  // keeps its speed), some of it gripping (cornering hard scrubs speed).
  const g = Math.min(1, Math.max(0, v.drifting ? v.drift : v.grip));
  const lost = Math.abs(l) * g;
  l *= 1 - g;
  if (s >= 0) s = Math.min(Math.max(limit, s), s + lost * (v.drifting ? 0.9 : 0.35));
  b.vx = s * fx - l * fy;
  b.vy = s * fy + l * fx;
  e.transform.rotation = heading;
  v.speed = s;
}

/** The forward speed after gas, brake, drag and the limit. */
export function accelerate(v: Vehicle, s: number, throttle: number, limit: number, boosting: boolean): number {
  const dt = FIXED_DT;
  const before = s;
  if (boosting) s += v.accel * 2 * dt;
  if (throttle > 0) s += v.accel * throttle * dt;
  else if (throttle < 0) s -= (s > 0 ? v.brake : v.accel * 0.6) * -throttle * dt;
  else s = s > 0 ? Math.max(0, s - v.drag * dt) : Math.min(0, s + v.drag * dt);
  // Over the limit (off the road, a boost ending): slow down to it, don't snap.
  if (s > limit) s = before > limit ? Math.max(limit, before - v.brake * dt) : limit;
  if (s < -v.reverse) s = -v.reverse;
  return s;
}

/** 3D: what the raycast vehicle needs, set on the state for the physics engine to apply. */
export function steerVehicle3D(e: Entity, ctl: VehicleControl, track: Entity | undefined, emit: (event: VehicleEvent) => void): void {
  const v = e.vehicle!;
  v.offTrack = isOffroad(e, track, true);
  const limit = common(e, ctl, emit, true);
  // The engine reads speed back after the step; here it only learns the limit.
  v.control = { ...ctl, limit: limit / (v.maxSpeed || 1) };
}

function isOffroad(e: Entity, track: Entity | undefined, is3D: boolean): boolean {
  const t = track?.track;
  if (!t || t.points.length < 2) return false;
  const shape = pathShape(t.points, t.loop, is3D);
  return nearestOnPath(shape, e.transform, is3D).distance > trackWidth(t, is3D) / 2;
}

/**
 * A driver's controls: aim at a point ahead on the track, ease off before corners, and (with a
 * rubber band) speed up when behind the player and back off when ahead. Skill 1 drives the line
 * at full speed; lower skill drives slower and brakes earlier. Its own little wobble comes from
 * the frame and its id, so it is the same every run.
 */
export function driverControl(e: Entity, track: Entity, player: Entity | undefined, frame: number, is3D: boolean): VehicleControl {
  const v = e.vehicle!;
  const d = e.driver!;
  const t = track.track!;
  const shape = pathShape(t.points, t.loop, is3D);
  const half = trackWidth(t, is3D) / 2;
  const here = nearestOnPath(shape, e.transform, is3D);
  const speed = Math.abs(v.speed);
  const ahead = Math.max(half, speed * 0.45);
  // Never aim past the next gate. A driver that went wide of one and is already past its line
  // (a gate counts only crossed on the road) goes back behind it, then drives through it.
  let reach = here.along + ahead;
  let missed = false;
  let lining = false;
  const racer = t.racers[e.id];
  if (racer && t.laps > 0) {
    const gateAt = racer.next === 0 && t.loop ? shape.length : (shape.at[racer.next] ?? shape.length);
    const gap = gateAt - here.along;
    if (gap > -shape.length / 2 && gap < shape.length / 2) {
      // Past its line (not merely past it along the road, which differs near the gate): it goes
      // back until it is well behind the line, with room to turn and line up through the gate.
      const past = pastGate(t, racer.next, e.transform, is3D);
      if (gap < 0 && past > half * 0.25) v.backFor = racer.next;
      else if (v.backFor !== racer.next || past < -half * 3) v.backFor = -1;
      missed = v.backFor === racer.next;
      // Just behind a gate and facing away from it (back from a miss): it turns round slowly.
      lining = past <= 0 && past > -half * 4 && gap > 0 && gap < half * 4;
      reach = missed ? gateAt - half * 4 : Math.min(reach, gateAt + half * 0.5);
    }
  }
  const target = pointAlong(shape, reach, is3D);
  const near = pointAlong(shape, here.along, is3D);
  // Heading in the plane: 2D rotation (clockwise from +x); 3D rotationY (0 faces -z).
  const tx = target.x - e.transform.x;
  const ty = (is3D ? target.z : target.y) - (is3D ? e.transform.z : e.transform.y);
  const want = is3D ? (atan2(-tx, -ty) * 180) / Math.PI : (atan2(ty, tx) * 180) / Math.PI;
  const facing = is3D ? e.transform.rotationY : e.transform.rotation;
  let diff = normalizeDegrees(want - facing);
  // 3D turns are counter-clockwise from above (rotationY grows to the left): steering right lowers it.
  if (is3D) diff = -diff;
  const wobble = (1 - d.skill) * 6 * sin(frame * 0.05 + idPhase(e.id));
  const steer = Math.max(-1, Math.min(1, (diff + wobble) / 25));
  // The corners ahead: a turn of θ degrees within D px can be taken at turn × D / θ px/s at most
  // (a careful driver keeps a margin). Look at a few distances so both hairpins and sweepers count.
  let cornerSpeed = Infinity;
  const nearAngle = atan2(near.dy, near.dx);
  for (const share of [0.5, 1, 1.5, 2.5]) {
    const span = half * 2 * share + speed * 0.3;
    const there = pointAlong(shape, here.along + span, is3D);
    const theta = Math.abs(normalizeDegrees((atan2(there.dy, there.dx) - nearAngle) * (180 / Math.PI)));
    // 3D cars slide on their tyres: they take corners a little slower than they could turn.
    if (theta > 5) cornerSpeed = Math.min(cornerSpeed, (v.turn * (span + half) * (0.75 + 0.25 * d.skill) * (is3D ? 0.8 : 1)) / theta);
  }
  let rubber = 1;
  if (player && player !== e && d.rubberBand > 0 && t.racers[player.id] && t.racers[e.id]) {
    const gap = raceDistance(t, player.id, player, is3D) - raceDistance(t, e.id, e, is3D);
    rubber = 1 + Math.max(-1, Math.min(1, gap / (half * 8))) * d.rubberBand;
  }
  const limit = (0.7 + 0.3 * d.skill) * rubber;
  let wanted = Math.min(v.maxSpeed * limit, cornerSpeed);
  // Turning back for a missed gate, or round to it: slow, to turn tight.
  if (missed || (lining && Math.abs(diff) > 60)) wanted = Math.min(wanted, v.maxSpeed * 0.35);
  const throttle = speed < wanted - v.maxSpeed * 0.02 ? 1 : speed > wanted + v.maxSpeed * 0.08 ? -1 : 0;
  return { throttle, steer, drift: false, boost: false, limit };
}

function idPhase(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 6283;
  return h / 1000;
}

/** Degrees in (-180, 180]. */
export function normalizeDegrees(a: number): number {
  let d = a % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

export type { TrackState };
