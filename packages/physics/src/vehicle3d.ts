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
  }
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
  for (let i = 0; i < 4; i++) {
    const front = i < 2;
    car.setWheelSteering(i, front ? steer : 0);
    // Two driven wheels share the force; impulses per step for the brakes.
    car.setWheelEngineForce(i, front ? 0 : (-engine * mass) / 2);
    car.setWheelBrake(i, (brake * mass * FIXED_DT) / 4);
  }
  car.updateVehicle(FIXED_DT, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, (other) => other.handle !== collider.handle);
}

/** After the step: its forward speed, for the HUD, drivers and tests. */
export function readCar(car: DynamicRayCastVehicleController, entity: Entity): void {
  entity.vehicle!.speed = forwardSpeed(entity, car.chassis());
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
