/**
 * First- and third-person control and flight (v1.0 motion), in 3D worlds (metres, +y up, a turn
 * of 0 faces -z, turning right lowers rotation y). All of it is simulation: the view's turn comes
 * from the frame's `look` input (mouse with pointer lock, the right stick, `look:dx,dy` in input
 * scripts), so tests drive a first-person game exactly as a player does.
 */
import { cos, sin } from "./dmath.ts";
import { lookOf } from "./input.ts";
import type { PhysicsEngine, PhysicsHost } from "./physics.ts";
import { FIXED_DT } from "./time.ts";
import type { Action } from "./types.ts";
import type { CharacterState, Entity } from "./world.ts";

const DEG = Math.PI / 180;

/**
 * Where a looking character walks this frame, on x/z: up/down forward and back along its facing;
 * left/right strafe with "pointer" look, or turn with "stick" look (keyboard and d-pad aim).
 * Also turns it by the frame's look input. Undefined for a character that doesn't look.
 */
export function lookAndWalk(e: Entity, c: CharacterState, held: ReadonlySet<Action>): { x: number; z: number } | undefined {
  if (c.look === "none") return undefined;
  const look = lookOf(held);
  let yaw = e.transform.rotationY;
  if (look) {
    yaw -= look.dx;
    c.pitch = Math.max(-c.pitchLimit, Math.min(c.pitchLimit, c.pitch - (c.invertY ? -look.dy : look.dy)));
  }
  const side = (held.has("right") ? 1 : 0) - (held.has("left") ? 1 : 0);
  const ahead = (held.has("up") ? 1 : 0) - (held.has("down") ? 1 : 0);
  let strafe = side;
  if (c.look === "stick") {
    yaw -= side * c.turnSpeed * FIXED_DT;
    strafe = 0;
  }
  yaw = wrap(yaw);
  e.transform.rotationY = yaw;
  const f = { x: -sin(yaw * DEG), z: -cos(yaw * DEG) };
  const r = { x: cos(yaw * DEG), z: -sin(yaw * DEG) };
  const x = f.x * ahead + r.x * strafe;
  const z = f.z * ahead + r.z * strafe;
  const length = Math.sqrt(x * x + z * z);
  return length > 0 ? { x: x / length, z: z / length } : { x: 0, z: 0 };
}

export interface Flight {
  mode: "plane" | "ship";
  speed: number;
  minSpeed: number;
  maxSpeed: number;
  accel: number;
  pitchRate: number;
  rollRate: number;
  yawRate: number;
  invertY: boolean;
  crash: boolean;
}

export interface FlightState extends Flight {
  /** Forward speed now, m/s. */
  now: number;
  /** The velocity it asked physics for last frame, to see it hit something. */
  wanted: { x: number; y: number; z: number };
}

export function newFlightState(f: Flight): FlightState {
  return { ...f, now: f.speed, wanted: { x: 0, y: 0, z: 0 } };
}

/**
 * Flies one frame. Plane: up/down pitch (up = nose up; invertY for a stick pulled back), left/right
 * roll, and the bank turns it; jump speeds up, action slows down; climbing costs speed and diving
 * gains it; with no left/right it levels its wings. Ship: left/right turn it flat, up/down pitch, no
 * stall. The frame's look input (mouse, right stick) steers too.
 */
export function fly(e: Entity, held: ReadonlySet<Action>, gravity: number): void {
  const f = e.flight!;
  const b = e.body!;
  const t = e.transform;
  const look = lookOf(held);
  const dt = FIXED_DT;
  const vertical = (held.has("up") ? 1 : 0) - (held.has("down") ? 1 : 0);
  const side = (held.has("right") ? 1 : 0) - (held.has("left") ? 1 : 0);
  let pitch = t.rotationX + (f.invertY ? -vertical : vertical) * f.pitchRate * dt - (look ? (f.invertY ? -look.dy : look.dy) : 0);
  pitch = Math.max(-85, Math.min(85, pitch));
  let yaw = t.rotationY;
  let roll = t.rotation;
  if (f.mode === "plane") {
    // Rolling right is clockwise seen from behind: rotation z goes negative.
    roll -= side * f.rollRate * dt + (look ? look.dx : 0);
    if (side === 0 && !(look && look.dx !== 0)) roll -= Math.max(-f.rollRate * 0.5 * dt, Math.min(f.rollRate * 0.5 * dt, roll));
    roll = Math.max(-80, Math.min(80, roll));
    // The bank turns it: banked right (roll < 0) turns right (yaw down).
    yaw += sin(roll * DEG) * f.yawRate * dt;
    // Climbing slows it, diving speeds it up.
    f.now -= sin(pitch * DEG) * gravity * dt;
  } else {
    yaw -= side * f.yawRate * dt + (look ? look.dx : 0);
    roll = -side * 15;
  }
  if (held.has("jump")) f.now += f.accel * dt;
  if (held.has("action")) f.now -= f.accel * dt;
  // Toward cruising speed when neither.
  if (!held.has("jump") && !held.has("action")) f.now += Math.max(-f.accel * 0.25 * dt, Math.min(f.accel * 0.25 * dt, f.speed - f.now));
  f.now = Math.max(f.mode === "plane" ? f.minSpeed : 0, Math.min(f.maxSpeed, f.now));
  t.rotationX = pitch;
  t.rotationY = wrap(yaw);
  t.rotation = roll;
  const cp = cos(pitch * DEG);
  const v = { x: -sin(t.rotationY * DEG) * cp * f.now, y: sin(pitch * DEG) * f.now, z: -cos(t.rotationY * DEG) * cp * f.now };
  b.vx = v.x;
  b.vy = v.y;
  b.vz = v.z;
  f.wanted = v;
}

/** After physics: a flyer that wanted to move and was stopped short hit something. */
export function crashed(e: Entity): boolean {
  const f = e.flight!;
  const b = e.body!;
  if (!f.crash) return false;
  const want = Math.sqrt(f.wanted.x * f.wanted.x + f.wanted.y * f.wanted.y + f.wanted.z * f.wanted.z);
  const got = Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
  return want > 1 && got < want * 0.5;
}

/** A third-person camera's place: behind and above its target along where it faces, pulled in by walls. */
export interface CameraPose {
  x: number;
  y: number;
  z: number;
  lookX: number;
  lookY: number;
  lookZ: number;
}

/**
 * Third person: `distance` behind the target along its facing (and its pitch, when it looks up or
 * down), `height` above it, looking at a point just above it. A ray from the target to that place
 * stops at the first wall, and the camera comes in to just before it, so walls never hide the player.
 */
export function thirdPersonPose(
  camera: Entity,
  target: Entity,
  physics: PhysicsEngine,
  host: PhysicsHost,
): CameraPose {
  const spec = camera.camera3d!;
  const t = target.transform;
  const pitch = target.character?.look !== undefined && target.character.look !== "none" ? target.character.pitch : target.flight ? t.rotationX : 0;
  const yaw = (t.rotationY + spec.yaw) * DEG;
  const cp = cos(pitch * DEG);
  // Behind: the opposite of forward. Looking up swings the camera down behind, and the other way.
  const back = { x: sin(yaw) * cp, y: -sin(pitch * DEG), z: cos(yaw) * cp };
  const head = (target.body?.height ?? 1.8) * 0.35;
  const pivot = { x: t.x, y: t.y + head, z: t.z };
  const want = { x: pivot.x + back.x * spec.distance, y: pivot.y + back.y * spec.distance + spec.height, z: pivot.z + back.z * spec.distance };
  let place = want;
  const hit = physics.raycast(host, pivot, want, { ignore: [target] });
  if (hit && hit.entity.body && !hit.entity.body.sensor) {
    const dx = want.x - pivot.x;
    const dy = want.y - pivot.y;
    const dz = want.z - pivot.z;
    const length = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    const keep = Math.max(0.3, hit.distance - CAMERA_GAP) / length;
    place = { x: pivot.x + dx * keep, y: pivot.y + dy * keep, z: pivot.z + dz * keep };
  }
  return { ...place, lookX: pivot.x, lookY: pivot.y, lookZ: pivot.z };
}

/** How far before a wall a third-person camera stops, in metres. */
const CAMERA_GAP = 0.25;

/** Degrees in (-180, 180]. */
function wrap(a: number): number {
  let d = a % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/** A character's eyes sit this share of its body's height above its centre (the first-person camera's height). */
export const EYE_HEIGHT = 0.4;

/**
 * Where a 3D entity looks from and toward: a looking character from its eyes along its view
 * (turn and pitch), a plane or ship from its centre along its nose. Undefined for anything else,
 * which aims the way it faces. Shooters fire along it, and the first-person camera films it.
 */
export function viewOf(e: Entity): { eye: { x: number; y: number; z: number }; dir: { x: number; y: number; z: number }; yaw: number; pitch: number } | undefined {
  const t = e.transform;
  const looks = !!e.character && e.character.look !== "none";
  if (!looks && !e.flight) return undefined;
  const pitch = looks ? e.character!.pitch : t.rotationX;
  const yaw = t.rotationY;
  const cp = cos(pitch * DEG);
  const eye = { x: t.x, y: t.y + (looks ? (e.body?.height ?? 1.8) * EYE_HEIGHT : 0), z: t.z };
  return { eye, dir: { x: -sin(yaw * DEG) * cp, y: sin(pitch * DEG), z: -cos(yaw * DEG) * cp }, yaw, pitch };
}
