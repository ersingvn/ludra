import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

/** The combat fixtures (a shmup and a melee brawler) through the CLI, and what the tools say about combat. */

const CLI = fileURLToPath(new URL("../src/index.ts", import.meta.url));
const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/combat/${name}`, import.meta.url));
const workDir = mkdtempSync(join(tmpdir(), "ludra-combat-"));
after(() => rmSync(workDir, { recursive: true, force: true }));

function ludra(...args: string[]) {
  const result = spawnSync(process.execPath, ["--conditions=ludra-dev", "--no-warnings", CLI, ...args], { encoding: "utf8" });
  return { code: result.status, out: result.stdout + result.stderr };
}

/** A copy of a fixture to change. */
function copy(name: string): string {
  const dir = join(workDir, `${name}-${Math.random().toString(36).slice(2)}`);
  cpSync(fixture(name), dir, { recursive: true });
  return dir;
}

function editScene(dir: string, change: (scene: Record<string, any>) => void): void {
  const file = join(dir, "scenes", "main.scene.json");
  const scene = JSON.parse(readFileSync(file, "utf8"));
  change(scene);
  writeFileSync(file, JSON.stringify(scene, null, 2));
}

describe("combat fixtures", () => {
  test("the shmup and the brawler check clean and pass their tests", () => {
    for (const name of ["shmup", "melee"]) {
      const check = ludra("check", fixture(name));
      assert.equal(check.code, 0, check.out);
      const tests = ludra("test", fixture(name));
      assert.equal(tests.code, 0, tests.out);
      assert.match(tests.out, /0 failed/);
    }
  });

  test("ludra play prints the waves, the hits and the deaths", () => {
    const { code, out } = ludra("play", fixture("shmup"), "--inputs", "action:14s");
    assert.equal(code, 0, out);
    assert.match(out, /wave 1 "Scouts" starts/);
    assert.match(out, /wave1-drone-\d+ hit by ship-\d+ \(ship's\): -1, 1 left/);
    assert.match(out, /wave1-drone-\d+ \(enemy\) died to ship-\d+/);
    assert.match(out, /wave 1 cleared/);
    assert.match(out, /level complete · score 240 · deaths 0/);
  });

  test("ludra components documents every combat component and the waves", () => {
    for (const name of ["health", "damage", "projectile", "shooter", "melee", "spawner", "follow"]) {
      const { code, out } = ludra("components", name);
      assert.equal(code, 0, out);
      assert.match(out, new RegExp(`^${name} — `, "m"));
    }
    const waves = ludra("components", "waves");
    assert.match(waves.out, /"waves" \(scene level\) sends enemies in waves/);
    assert.match(waves.out, /waveclear/);
    const all = JSON.parse(ludra("components", "--json").out);
    assert.ok(all.effects.events.includes("hit") && all.effects.events.includes("waveclear"));
  });

  test("ludra components world prints the scene's settings; an unknown name is an error (v1.0)", () => {
    const world = ludra("components", "world");
    assert.equal(world.code, 0, world.out);
    for (const field of ["gravity", "respawnGrace", "physics", "dimensions", "testScenes"]) assert.match(world.out, new RegExp(field));
    const typo = ludra("components", "shoter");
    assert.notEqual(typo.code, 0);
    assert.match(typo.out, /Unknown component or topic "shoter"/);
  });
});

describe("the tools on combat", () => {
  test("fuzz reports each wave, and a wave nothing can clear is unwinnable", () => {
    const fair = ludra("fuzz", fixture("shmup"), "--sessions", "10", "--seconds", "10", "--time", "30s");
    assert.equal(fair.code, 0, fair.out);
    assert.match(fair.out, /wave 1: 10 \/ \d+/);

    const dir = copy("shmup");
    editScene(dir, (scene) => {
      scene.prefabs.bolt.components.damage.to = ["robot"];
    });
    const { code, out } = ludra("fuzz", dir, "--sessions", "5", "--seconds", "5", "--time", "30s");
    assert.equal(code, 1, out);
    assert.match(out, /UNWINNABLE WAVE 1: it spawns "drone" \(team "enemy"\), and nothing in the game can hurt that team/);
    assert.match(out, /UNWINNABLE WAVE 2: it spawns "warden"/);
  });

  test("review asks for a test that clears each wave, and flags an enemy that can't be killed and a silent hit", () => {
    const dir = copy("melee");
    editScene(dir, (scene) => {
      delete scene.effects.hit;
      scene.waves.push({ delay: 1, spawn: [{ prefab: "grunt", count: 1, from: "den-east" }] });
      scene.entities.find((e: { id: string }) => e.id === "hero").components.melee.to = ["enemy"];
      scene.prefabs.brute = { components: { body: { type: "dynamic", width: 30, height: 40 }, health: { max: 3, team: "brutes" } } };
    });
    const { out } = ludra("review", dir, "--fast");
    assert.match(out, /No passing test clears wave 3, so nobody has shown it can be beaten/);
    assert.match(out, /Nothing can hurt the "brutes" team \(prefab brute\)/);
    assert.match(out, /nothing answers them: [^\n]*hit/);
    const clean = ludra("review", fixture("melee"), "--fast");
    assert.doesNotMatch(clean.out, /R_UNTESTED_WAVE|No passing test clears wave|Nothing can hurt/);
  });
});

describe("custom events (v1.0)", () => {
  test("an effect for an event a script fires is no typo; one nothing fires still is", () => {
    const dir = copy("shmup");
    editScene(dir, (scene) => {
      scene.effects = { ...(scene.effects ?? {}), home: { shake: 2 }, hoverr: { shake: 1 } };
    });
    mkdirSync(join(dir, "scripts"), { recursive: true });
    writeFileSync(join(dir, "scripts", "homing.ts"), 'import type { Script } from "@ludra/core";\nexport default { update({ world }) { if (world.frame === 5) world.emit("home"); } } satisfies Script;\n');
    const { out } = ludra("check", dir);
    assert.doesNotMatch(out, /effects\.home\b/);
    assert.match(out, /effects\.hoverr/);
  });
});
