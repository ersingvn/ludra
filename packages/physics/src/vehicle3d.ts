import RAPIER, { type DynamicRayCastVehicleController, type RigidBody, type World as RapierWorld, type Collider } from "@dimforge/rapier3d-deterministic-compat";
import { dmath, FIXED_DT, type Entity } from "@ludra/core";

/**
 * A 3D `vehicle` on Rapier's raycast vehicle (v1.0 motion): the entity's dynamic box body is the
 * chassis, four wheels hang under its corners on springs and cast rays to the ground. The rear
 * wheels drive, the front ones steer, all four brake. The controls come from Ludra's vehicle state
 * (the keys or a driver, see @ludra/core vehicle.ts); the speed goes back into it after each step.
 * A controller holds settings and per-step results only, so a restored world builds a new one and
 * goes on exactly as before.
 */

/** Full lock, in radians, at a standstill; it narrows with speed so fast cars don't spin out. */
const STEER_LOCK = 0.55;
/** Grip of the tyres: how much sideways force they hold before they slide. */
const FRICTION_SLIP = 2.2;
const SIDE_STIFFNESS = 1;
/**
 * Suspension damping as a share of critical damping. Rapier's defaults (0.83 / 0.88, whatever the
 * stiffness) are far below it: cars bounced on their springs, wheelied and flipped.
 */
const DAMPING = 0.5;
/** A car is upside down (or on its side) once its roof points less than this far up. */
const ROOF_UP = 0.3;
/** ...and still enough to be put back on its wheels, at no more than this speed, m/s. */
const RIGHTING_SPEED = 2;
/** How far above where it lay a righted car is dropped, m. */
const RIGHTING_LIFT = 1;

export function createCar(world: RapierWorld, entity: Entity, body: RigidBody): DynamicRayCastVehicleController {
  const b = entity.body!;
  const v = entity.vehicle!;
  const car = world.createVehicleController(body);
  // The chassis faces -z (a turn of 0), with +y up: forward is the z axis, driven backwards.
  car.indexUpAxis = 1;
  car.setIndexForwardAxis = 2;
  const hx = b.width / 2;
  const hy = b.height / 2;
  const hz = (b.depth || b.width) / 2;
  const r = v.wheelRadius;
  const inset = Math.min(r, hz / 3);
  const corners = [
    { x: -hx, z: -hz + inset },
    { x: hx, z: -hz + inset },
    { x: -hx, z: hz - inset },
    { x: hx, z: hz - inset },
  ];
  for (const [i, c] of corners.entries()) {
    car.addWheel({ x: c.x, y: -hy, z: c.z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, v.suspension, r);
    car.setWheelSuspensionStiffness(i, v.stiffness);
    car.setWheelFrictionSlip(i, FRICTION_SLIP);
    car.setWheelSideFrictionStiffness(i, SIDE_STIFFNESS);
    car.setWheelMaxSuspensionTravel(i, v.suspension);
    // Per unit of mass, a wheel's spring is stiffness and its share of the car a quarter: critical
    // damping is sqrt(stiffness). Springs settle a little slower than they compress.
    car.setWheelSuspensionCompression(i, DAMPING * Math.sqrt(v.stiffness));
    car.setWheelSuspensionRelaxation(i, DAMPING * 1.3 * Math.sqrt(v.stiffness));
  }
  // The wheels push the car at the road; with its mass at the box's middle, the gas lifted the nose
  // and corners rolled it over. Real cars keep their weight low: here it sits at the road (with the
  // box's own inertia), so neither gas nor grip tips the car, while bumps and crashes still can.
  const collider = body.collider(0);
  const mass = collider.mass();
  const d = b.depth || b.width;
  collider.setMassProperties(
    mass,
    { x: 0, y: -(hy + v.suspension + r), z: 0 },
    { x: (mass * (b.height * b.height + d * d)) / 12, y: (mass * (b.width * b.width + d * d)) / 12, z: (mass * (b.width * b.width + b.height * b.height)) / 12 },
    { x: 0, y: 0, z: 0, w: 1 },
  );
  return car;
}

/** Hands the frame's controls to the wheels and lets the controller push the chassis. */
export function driveCar(car: DynamicRayCastVehicleController, entity: Entity, collider: Collider): void {
  const v = entity.vehicle!;
  const mass = collider.mass() || 1;
  const speed = forwardSpeed(entity, car.chassis());
  const ctl = v.control;
  const limit = v.maxSpeed * ctl.limit;
  const steer = -v.steer * STEER_LOCK * (1 / (1 + Math.abs(speed) / 15));
  let engine = 0;
  let brake = 0;
  if (ctl.throttle > 0) engine = speed < limit ? v.accel * ctl.throttle : 0;
  else if (ctl.throttle < 0) {
    if (speed > 0.5) brake = v.brake * -ctl.throttle;
    else engine = speed > -v.reverse ? -v.accel * 0.6 * -ctl.throttle : 0;
  } else brake = v.drag;
  if (v.boostLeft > 0 && speed < limit) engine += v.accel;
  // The wheels' forces don't wake a sleeping chassis (a car left waiting through a countdown).
  const chassis = car.chassis();
  if (chassis.isSleeping() && (ctl.throttle !== 0 || ctl.steer !== 0 || v.boostLeft > 0)) chassis.wakeUp();
  for (let i = 0; i < 4; i++) {
    const front = i < 2;
    car.setWheelSteering(i, front ? steer : 0);
    // Two driven wheels share the force; impulses per step for the brakes.
    car.setWheelEngineForce(i, front ? 0 : (-engine * mass) / 2);
    car.setWheelBrake(i, (brake * mass * FIXED_DT) / 4);
  }
  car.updateVehicle(FIXED_DT, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, (other) => other.handle !== collider.handle);
}

/**
 * After the step: its forward speed, for the HUD, drivers and tests. A car that has lain on its
 * roof or side for `selfRight` seconds is put back on its wheels where it lay, facing the same way.
 * Returns true when it was.
 */
export function readCar(car: DynamicRayCastVehicleController, entity: Entity): boolean {
  const v = entity.vehicle!;
  const chassis = car.chassis();
  v.speed = forwardSpeed(entity, chassis);
  const q = chassis.rotation();
  // How far its roof (the body's +y) points up.
  const up = 1 - 2 * (q.x * q.x + q.z * q.z);
  const vel = chassis.linvel();
  const still = vel.x * vel.x + vel.y * vel.y + vel.z * vel.z < RIGHTING_SPEED * RIGHTING_SPEED;
  v.upsideDown = up < ROOF_UP && still ? v.upsideDown + 1 : 0;
  if (v.selfRight <= 0 || v.upsideDown < Math.round(v.selfRight * 60)) return false;
  v.upsideDown = 0;
  // Its heading: where its nose (-z in the body) points, flattened onto the ground.
  const fx = -2 * (q.x * q.z + q.w * q.y);
  const fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
  const half = dmath.atan2(-fx, -fz) / 2;
  const p = chassis.translation();
  chassis.setTranslation({ x: p.x, y: p.y + RIGHTING_LIFT, z: p.z }, true);
  chassis.setRotation({ x: 0, y: dmath.sin(half), z: 0, w: dmath.cos(half) }, true);
  chassis.setLinvel({ x: 0, y: 0, z: 0 }, true);
  chassis.setAngvel({ x: 0, y: 0, z: 0 }, true);
  return true;
}

/** The chassis' velocity along where it faces (a turn of 0 faces -z), m/s. */
function forwardSpeed(entity: Entity, chassis: RigidBody): number {
  const v = chassis.linvel();
  const t = entity.transform;
  const yaw = (t.rotationY * Math.PI) / 180;
  const pitch = (t.rotationX * Math.PI) / 180;
  const cp = dmath.cos(pitch);
  return -dmath.sin(yaw) * cp * v.x + dmath.sin(pitch) * v.y - dmath.cos(yaw) * cp * v.z;
}
