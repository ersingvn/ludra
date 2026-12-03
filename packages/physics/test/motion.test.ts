import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { before, describe, test } from "node:test";
import { InputScript, simulate, validateScene, World, type EntityDef, type SceneDef } from "@ludra/core";
import { loadRapier3DPhysics, loadRapierPhysics } from "../src/index.ts";

before(async () => {
  await loadRapierPhysics();
  await loadRapier3DPhysics();
});

const floor: EntityDef = { id: "floor", components: { transform: { x: 0, y: -0.5, z: 0 }, body: { width: 400, height: 1, depth: 400 } } };

function scene3D(entities: EntityDef[], extra: Record<string, unknown> = {}): SceneDef {
  const { scene, diagnostics } = validateScene({ world: { dimensions: 3 }, ...extra, entities: [floor, ...entities] });
  assert.ok(scene, JSON.stringify(diagnostics.filter((d) => d.severity === "error"), null, 2));
  return scene;
}

function run(s: SceneDef, inputs: string, seconds: number): World {
  const w = new World(s);
  simulate(w, InputScript.parse(inputs), Math.round(seconds * 60));
  return w;
}

/** A run restored to `saveAt` after a detour goes on bit for bit as one that never stopped. */
function restoresExactly(make: () => World, inputs: string, saveAt: number, total: number, detour = "left:0.5s, up:0.5s, right+action:0.5s"): void {
  const script = InputScript.parse(inputs);
  const hashOf = (w: World) => {
    const h = createHash("sha256");
    while (w.frame < total) {
      w.step(script.at(w.frame));
      h.update(JSON.stringify(w.snapshot()));
    }
    return h.update(JSON.stringify(w.events)).digest("hex");
  };
  const reference = make();
  while (reference.frame < saveAt) reference.step(script.at(reference.frame));
  const expected = hashOf(reference);

  const world = make();
  while (world.frame < saveAt) world.step(script.at(world.frame));
  const save = world.save();
  const other = InputScript.parse(detour);
  for (let i = 0; i < 90; i++) world.step(other.at(i));
  world.restore(save);
  assert.equal(hashOf(world), expected);
}

const car3D = (id: string, x: number, z: number, extra: Record<string, unknown> = {}): EntityDef => ({
  id,
  components: { transform: { x, y: 0.8, z }, body: { type: "dynamic", width: 1.8, height: 0.6, depth: 4, density: 200 }, vehicle: {}, ...extra },
});

describe("3D vehicle (Rapier raycast vehicle)", () => {
  test("gas drives it toward -z near its top speed; it stays upright on its wheels", () => {
    const w = run(scene3D([car3D("car", 0, 0)]), "up:5s", 5);
    const c = w.get("car")!;
    assert.ok(c.transform.z < -80, `z ${c.transform.z}`);
    assert.ok(Math.abs(c.transform.x) < 1e-6);
    assert.ok(c.vehicle!.speed > 24 && c.vehicle!.speed <= 28.5, `speed ${c.vehicle!.speed}`);
    assert.ok(Math.abs(c.transform.rotation) < 5 && Math.abs(c.transform.rotationX) < 5);
  });

  test("steering right turns it right (rotation y goes down, it heads for +x)", () => {
    const c = run(scene3D([car3D("car", 0, 0)]), "up:2s, up+right:1s", 3).get("car")!;
    assert.ok(c.transform.rotationY < -15, `rotationY ${c.transform.rotationY}`);
    assert.ok(c.transform.x > 5);
  });

  test("a driver laps a 3D track", () => {
    const s = scene3D([
      { id: "loop", components: { transform: { x: 0, y: 0 }, track: { points: [[0, 0, 0], [0, 0, -60], [10, 0, -80], [30, 0, -88], [50, 0, -80], [60, 0, -60], [60, 0, 0], [50, 0, 20], [30, 0, 28], [10, 0, 20]], laps: 1, width: 14 } } },
      car3D("you", -3, 4),
      car3D("ai", 3, 4, { driver: { skill: 0.9 } }),
    ]);
    const w = run(s, "", 25);
    const finish = w.events.find((e) => e.type === "finish" && e.entity === "ai");
    assert.ok(finish, `events: ${w.events.filter((e) => e.type !== "gate").map((e) => e.type).join(",")}; ai at ${JSON.stringify(w.get("ai")!.transform)}`);
  });

  test("a driver that missed a gate goes back through it, and finishes", () => {
    const s = scene3D([
      { id: "loop", components: { transform: { x: 0, y: 0 }, track: { points: [[0, 0, 0], [0, 0, -60], [10, 0, -80], [30, 0, -88], [50, 0, -80], [60, 0, -60], [60, 0, 0], [50, 0, 20], [30, 0, 28], [10, 0, 20]], laps: 1, width: 14, every: 1 } } },
      car3D("ai", 0, 4, { driver: { skill: 1 } }),
    ]);
    const w = new World(s);
    const none = InputScript.parse("");
    while (w.frame < 60) w.step(none.at(w.frame));
    // Knocked wide past the first gate (z -60), off the road where it can't have passed it.
    const ai = w.get("ai")!;
    Object.assign(ai.transform, { x: 16, z: -66 });
    while (w.frame < 60 * 40 && !w.events.some((e) => e.type === "finish")) w.step(none.at(w.frame));
    assert.ok(w.events.some((e) => e.type === "gate" && e.entity === "ai" && (e as { gate: number }).gate === 1), "passed the gate it missed");
    assert.ok(w.events.some((e) => e.type === "finish" && e.entity === "ai"), `finished; it is at ${ai.transform.x.toFixed(1)}, ${ai.transform.z.toFixed(1)}`);
  });

  test("a race countdown holds the cars, then they drive (their bodies don't stay asleep)", () => {
    const s = scene3D([
      { id: "loop", components: { transform: { x: 0, y: 0 }, track: { points: [[0, 0, 0], [0, 0, -60], [60, 0, -60], [60, 0, 0]], laps: 1, width: 14, countdown: 3 } } },
      car3D("you", -3, 4),
      car3D("ai", 3, 4, { driver: { skill: 0.9 } }),
    ]);
    const w = run(s, "wait:3.2s, up:2s", 5.2);
    assert.ok(w.get("you")!.transform.z < -10, `the player drove off: z ${w.get("you")!.transform.z}`);
    assert.ok(w.get("ai")!.transform.z < -10, `so did the driver: z ${w.get("ai")!.transform.z}`);
  });

  test("a light car on the defaults neither wheelies nor rolls, and a car on its roof rights itself", () => {
    const light = (id: string, extra: Record<string, unknown> = {}): EntityDef => ({
      id,
      components: { transform: { x: 0, y: 1, z: 0, ...extra }, body: { type: "dynamic", width: 1.4, height: 0.6, depth: 2.2 }, vehicle: {} },
    });
    let worst = 0;
    const w = new World(scene3D([light("car")]));
    simulate(w, InputScript.parse("up:3s, up+right:2s, up+left:1s, up+right+action:2s"), 8 * 60, (world) => {
      const t = world.get("car")!.transform;
      worst = Math.max(worst, Math.abs(t.rotationX), Math.abs(t.rotation));
    });
    assert.ok(worst < 10, `tipped at most ${worst.toFixed(1)}°`);
    const roof = run(scene3D([light("car", { y: 1.5, rotation: { x: 0, y: 30, z: 180 } })]), "wait:2.5s", 2.5).get("car")!;
    assert.ok(Math.abs(roof.transform.rotation) < 5 && Math.abs(roof.transform.rotationX) < 5, `upright: ${roof.transform.rotationX}, ${roof.transform.rotation}`);
    assert.ok(Math.abs(roof.transform.rotationY - 30) < 2 || Math.abs(roof.transform.rotationY + 150) < 2, `same heading line: ${roof.transform.rotationY}`);
    const stays = run(scene3D([{ ...light("car", { y: 1.5, rotation: { x: 0, y: 30, z: 180 } }), components: { ...light("car", { y: 1.5, rotation: { x: 0, y: 30, z: 180 } }).components, vehicle: { selfRight: 0 } } }]), "wait:2.5s", 2.5).get("car")!;
    assert.ok(Math.abs(stays.transform.rotation) > 90, "selfRight 0 leaves it on its roof");
  });

  test("saved bit for bit mid-drive", () => {
    const s = scene3D([car3D("car", 0, 0)]);
    restoresExactly(() => new World(s), "up:2s, up+right:1s, up+action+left:1s, down:1s", 100, 330);
  });
});

describe("2D race on every engine", () => {
  test("the racing fixture under Rapier 2D: drivers lap, and it is saved bit for bit", () => {
    const raw = JSON.parse(readFileSync(new URL("../../core/test/fixtures/racing.scene.json", import.meta.url), "utf8")) as { world: Record<string, unknown> };
    raw.world.physics = "rapier";
    const { scene } = validateScene(raw);
    assert.ok(scene);
    const w = run(scene, "", 30);
    assert.ok(w.events.some((e) => e.type === "lap"), "a driver laps under rapier");
    restoresExactly(() => new World(scene), "up:2s, up+right:0.5s, up+action+right:0.8s, up:2s", 120, 500);
  });
});

const hero = (character: Record<string, unknown>): EntityDef => ({
  id: "hero",
  components: { transform: { x: 0, y: 1, z: 0 }, body: { type: "dynamic", width: 0.6, height: 1.8, shape: "capsule" }, character: { speed: 5, ...character } },
});

describe("look: first and third person", () => {
  test('pointer look: "look:90,0" turns it right; up walks where it faces; left/right strafe', () => {
    const turned = run(scene3D([hero({ look: "pointer" })]), "look:90,0, up:1s", 1.5).get("hero")!;
    assert.ok(Math.abs(turned.transform.rotationY + 90) < 1e-9, `rotationY ${turned.transform.rotationY}`);
    assert.ok(turned.transform.x > 4 && Math.abs(turned.transform.z) < 0.01, `at ${turned.transform.x}, ${turned.transform.z}`);
    const strafe = run(scene3D([hero({ look: "pointer" })]), "right:1s", 1.2).get("hero")!;
    assert.ok(strafe.transform.x > 4 && strafe.transform.rotationY === 0);
  });

  test("look over time, and pitch kept within pitchLimit", () => {
    const w = new World(scene3D([hero({ look: "pointer", pitchLimit: 60 })]));
    simulate(w, InputScript.parse("look:-45,0:0.5s, look:0,-200:0.5s"), 60);
    const h = w.get("hero")!;
    assert.ok(Math.abs(h.transform.rotationY - 45) < 1e-9);
    assert.equal(h.character!.pitch, 60);
  });

  test('stick look: left/right turn it at turnSpeed; up walks forward', () => {
    const h = run(scene3D([hero({ look: "stick", turnSpeed: 90 })]), "right:1s", 1).get("hero")!;
    assert.ok(Math.abs(h.transform.rotationY + 90) < 1e-6, `rotationY ${h.transform.rotationY}`);
    assert.ok(Math.abs(h.transform.x) < 0.05);
  });

  test("thirdPerson camera sits behind where it faces, and a wall behind pulls it in", () => {
    const camera: EntityDef = { id: "cam", components: { transform: { x: 0, y: 0, z: 0 }, camera3d: { mode: "thirdPerson", distance: 6, height: 2 } } };
    const open = run(scene3D([hero({ look: "pointer" }), camera]), "wait:0.2s", 0.2).get("cam")!.camera3d!.pose!;
    assert.ok(open.z > 5.5 && Math.abs(open.x) < 1e-6, `pose ${JSON.stringify(open)}`);
    const wall: EntityDef = { id: "wall", components: { transform: { x: 0, y: 2, z: 3 }, body: { width: 10, height: 6, depth: 0.5 } } };
    const blocked = run(scene3D([hero({ look: "pointer" }), camera, wall]), "wait:0.2s", 0.2).get("cam")!.camera3d!.pose!;
    assert.ok(blocked.z < 2.75 && blocked.z > 0, `pose ${JSON.stringify(blocked)}`);
    const turned = run(scene3D([hero({ look: "pointer" }), camera]), "look:90,0", 0.2).get("cam")!.camera3d!.pose!;
    assert.ok(turned.x < -5.5, `facing +x, the camera is at -x: ${JSON.stringify(turned)}`);
  });

  test("saved bit for bit while looking and walking", () => {
    const s = scene3D([hero({ look: "pointer" }), { id: "cam", components: { transform: { x: 0, y: 0, z: 0 }, camera3d: { mode: "thirdPerson" } } }]);
    restoresExactly(() => new World(s), "up+look:120,10:2s, left:1s, look:-30,-20:0.5s, down:1s", 90, 300);
  });
});

describe("flight", () => {
  const plane = (flight: Record<string, unknown> = {}): EntityDef => ({
    id: "plane",
    components: { transform: { x: 0, y: 30, z: 0 }, body: { type: "dynamic", width: 2, height: 0.6, depth: 3 }, flight },
  });

  test("a plane cruises forward (-z) at its speed without falling", () => {
    const p = run(scene3D([plane()]), "", 2).get("plane")!;
    assert.ok(Math.abs(p.transform.y - 30) < 0.01, `y ${p.transform.y}`);
    assert.ok(p.transform.z < -38 && p.transform.z > -42, `z ${p.transform.z}`);
  });

  test("up pitches the nose up and it climbs, slowing; banking right turns it right", () => {
    const climb = run(scene3D([plane()]), "up:0.5s, wait:1s", 1.5).get("plane")!;
    assert.ok(climb.transform.rotationX > 20 && climb.transform.y > 35, `pitch ${climb.transform.rotationX} y ${climb.transform.y}`);
    assert.ok(climb.flight!.now < 20);
    const bank = run(scene3D([plane()]), "right:0.6s, wait:1s", 1.6).get("plane")!;
    assert.ok(bank.transform.rotationY < -10, `yaw ${bank.transform.rotationY}`);
  });

  test("flying into a wall crashes: it dies and starts again", () => {
    const wall: EntityDef = { id: "wall", components: { transform: { x: 0, y: 30, z: -30 }, body: { width: 40, height: 40, depth: 2 } } };
    const w = run(scene3D([plane(), wall]), "", 3);
    assert.ok(w.events.some((e) => e.type === "die" && e.cause === "crash"));
  });

  test("ship mode turns flat; mouse look steers; saved bit for bit", () => {
    const ship = run(scene3D([plane({ mode: "ship" })]), "right:1s", 1).get("plane")!;
    assert.ok(Math.abs(ship.transform.rotationY + 60) < 1e-3, `yaw ${ship.transform.rotationY}`);
    const s = scene3D([plane()]);
    restoresExactly(() => new World(s), "up:0.5s, right+jump:1s, look:20,-10:0.5s, action:1s", 60, 240);
  });
});

describe("follow in 3D", () => {
  test("walks points on the ground at 3 m/s by default, facing where it goes; saved bit for bit", () => {
    const s = scene3D([{ id: "creep", components: { transform: { x: 0, y: 0.5, z: 0 }, body: { type: "kinematic", width: 0.8, height: 1 }, follow: { path: [[0, 0.5, 0], [6, 0.5, 0], [6, 0.5, -6]] } } }]);
    const c = run(s, "", 1).get("creep")!;
    assert.ok(Math.abs(c.transform.x - 3) < 1e-6, `x ${c.transform.x}`);
    assert.ok(Math.abs(c.transform.rotationY + 90) < 1e-6, `facing +x: ${c.transform.rotationY}`);
    restoresExactly(() => new World(s), "", 60, 300);
  });
});

describe("a 3D character's weight", () => {
  test("tips a seesaw it stands on; weight 0 leaves it level", () => {
    const tilt = (weight: number) =>
      run(
        scene3D([
          { id: "plank", components: { transform: { x: 0, y: 1, z: 0 }, body: { type: "dynamic", width: 6, height: 0.2, depth: 1.5 }, joint: { type: "revolute", anchor: { x: 0, y: 0, z: 0 }, axis: { x: 0, y: 0, z: 1 }, min: -20, max: 20 } } },
          { id: "hero", components: { transform: { x: -2, y: 2.1, z: 0 }, body: { type: "dynamic", width: 0.6, height: 1.8, shape: "capsule" }, character: { weight } } },
        ]),
        "",
        1,
      ).get("plank")!.transform.rotation;
    assert.ok(tilt(1) > 10, `tipped: ${tilt(1)}`);
    assert.ok(Math.abs(tilt(0)) < 1, `level: ${tilt(0)}`);
  });
});
