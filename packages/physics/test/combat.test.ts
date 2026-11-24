import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { InputScript, simulate, validateScene, World, type EntityDef, type GameEvent } from "@ludra/core";
import { loadRapier3DPhysics, loadRapierPhysics } from "../src/index.ts";

/** Combat (core combat.ts) on Rapier: hitscan and projectiles in 3D, a fight saved and restored. */

const floor: EntityDef = { id: "floor", components: { transform: { x: 0, y: -0.5, z: 0 }, body: { width: 60, height: 1, depth: 60 } } };

const PREFABS = {
  dart: { components: { body: { type: "kinematic", width: 0.2, height: 0.2, sensor: true }, projectile: { life: 2 }, damage: { amount: 1 } } },
};

function make3D(entities: EntityDef[]): () => World {
  const { scene, diagnostics } = validateScene({ world: { dimensions: 3 }, prefabs: PREFABS, entities: [floor, ...entities] });
  assert.ok(scene, JSON.stringify(diagnostics.filter((d) => d.severity === "error"), null, 2));
  return () => new World(scene);
}

const gunner = (shooter: Record<string, unknown>): EntityDef => ({
  id: "gunner",
  components: { transform: { x: 0, y: 0.9, z: 0 }, body: { type: "dynamic", width: 0.6, height: 1.8, shape: "capsule" }, character: {}, health: { max: 3 }, shooter },
});

const target = (id: string, z: number, x = 0): EntityDef => ({
  id,
  components: { transform: { x, y: 1, z }, body: { type: "static", width: 1, height: 2, depth: 1, sensor: true }, health: { max: 3 } },
});

const hits = (w: World) => w.events.filter((e): e is Extract<GameEvent, { type: "hit" }> => e.type === "hit");

describe("combat in 3D", () => {
  before(async () => {
    await loadRapierPhysics();
    await loadRapier3DPhysics();
  });

  test("hitscan: the ray goes where the character faces (-z) and hurts the first thing with health; a wall stops it", () => {
    const w = make3D([gunner({ hitscan: true, rate: 2, damage: 1 }), target("near", -6), target("far", -12), target("aside", -6, 5)])();
    simulate(w, InputScript.parse("wait:3f, action:2f"), 10);
    assert.deepEqual(hits(w).map((h) => h.entity), ["near"]);
    const shot = w.events.find((e) => e.type === "shoot") as Extract<GameEvent, { type: "shoot" }>;
    assert.ok(shot.tz! < -5 && shot.tz! > -6, `the ray ends on near's face: ${shot.tz}`);

    const walled = make3D([gunner({ hitscan: true, rate: 2 }), { id: "wall", components: { transform: { x: 0, y: 1, z: -3 }, body: { width: 4, height: 2, depth: 0.5 } } }, target("near", -6)])();
    simulate(walled, InputScript.parse("wait:3f, action:2f"), 10);
    assert.equal(hits(walled).length, 0);
  });

  test("turning turns the aim: walking right faces +x", () => {
    const w = make3D([gunner({ hitscan: true, rate: 2 }), target("east", 0, 6)])();
    simulate(w, InputScript.parse("right:0.2s, right+action:2f"), 20);
    assert.deepEqual(hits(w).map((h) => h.entity), ["east"]);
  });

  test("a projectile flies at 20 m/s by default and lands", () => {
    const w = make3D([gunner({ projectile: "dart", rate: 1 }), target("near", -8)])();
    simulate(w, InputScript.parse("wait:3f, action:2f"), 40);
    assert.deepEqual(hits(w).map((h) => [h.entity, h.frame >= 22 && h.frame <= 28]), [["near", true]]);
  });

  test("a fight saved and restored plays on exactly as one that never stopped", () => {
    const scene = validateScene({
      world: { dimensions: 3 },
      prefabs: { ...PREFABS, bug: { components: { body: { type: "kinematic", width: 0.5, height: 0.5, sensor: true }, health: { max: 2 }, damage: { amount: 1, to: ["player"] }, follow: { end: "remove" } } } },
      entities: [floor, gunner({ projectile: "dart", rate: 4 }), { id: "nest", components: { transform: { x: 0, y: 1, z: -15 }, spawner: { prefab: "bug", every: 0.5, max: 5, area: { width: 8, depth: 2 }, path: [[0, 1, 0]] } } }],
    }).scene!;
    const script = InputScript.parse("action:1s, left+action:0.5s, right+action:1s, up+action:2s");
    const reference = new World(scene);
    for (let f = 0; f < 300; f++) reference.step(script.at(f));
    const w = new World(scene);
    for (let f = 0; f < 120; f++) w.step(script.at(f));
    const save = w.save();
    for (let f = 120; f < 200; f++) w.step(new Set(["down"]));
    w.restore(save);
    for (let f = 120; f < 300; f++) w.step(script.at(f));
    assert.equal(JSON.stringify(w.snapshot()), JSON.stringify(reference.snapshot()));
    assert.equal(JSON.stringify(w.events), JSON.stringify(reference.events));
    assert.ok(hits(reference).length > 3, "a real fight");
  });
});
