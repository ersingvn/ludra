import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { causeNames, World } from "@ludra/core";

/** fuzz on the games the genre gauntlet made: death loops, honest softlock lines, and every kind of game. */

const CLI = fileURLToPath(new URL("../src/index.ts", import.meta.url));

function project(scene: object, extra: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "ludra-fuzz-"));
  const files: Record<string, string> = { "ludra.json": JSON.stringify({ name: "Fuzz Test", entry: "scenes/main.scene.json" }), "scenes/main.scene.json": JSON.stringify(scene), ...extra };
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

function fuzz(dir: string, ...flags: string[]): { code: number | null; out: string } {
  const run = spawnSync(process.execPath, ["--conditions=ludra-dev", "--no-warnings", CLI, "fuzz", dir, "--sessions", "20", "--seconds", "5", ...flags], { encoding: "utf8" });
  return { code: run.status, out: run.stdout + run.stderr };
}

const hero = (x: number, y: number) => ({ id: "hero", components: { transform: { x, y }, body: { type: "kinematic", width: 20, height: 20 }, topdown: { speed: 200 } } });

describe("fuzz: what the gauntlet found", () => {
  test("dying again and again at the start is a death loop: an issue, with inputs", () => {
    const camp = { id: "camp", components: { transform: { x: 60, y: 160 }, body: { type: "static", width: 80, height: 80, sensor: true }, hazard: {} } };
    const { code, out } = fuzz(project({ name: "Loop", world: { width: 480, height: 320, gravity: 0 }, entities: [hero(60, 160), camp] }));
    assert.equal(code, 1, out);
    assert.match(out, /✗ DEATH LOOP at \(\d+, \d+\): the player died 5 times in a row there.*\(to camp\)/);
    assert.match(out, /ludra play .* --inputs "/);
    assert.doesNotMatch(out, /No crashes/);

    const run = spawnSync(process.execPath, ["--conditions=ludra-dev", "--no-warnings", CLI, "review", project({ name: "Loop", world: { width: 480, height: 320, gravity: 0 }, entities: [hero(60, 160), camp] }), "--json"], { encoding: "utf8" });
    const loop = JSON.parse(run.stdout).findings.find((f: { code: string }) => f.code === "R_DEATH_LOOP");
    assert.ok(loop, "review: R_DEATH_LOOP");
    assert.equal(loop.level, "issue");
  });

  test("when softlocks weren't looked for, the last line doesn't say none were found", () => {
    const goal = { id: "door", components: { transform: { x: 400, y: 160 }, body: { type: "static", width: 30, height: 60, sensor: true }, goal: {} } };
    const { out } = fuzz(project({ name: "Walk", world: { width: 480, height: 320, gravity: 0 }, entities: [hero(40, 160), goal] }), "--no-softlocks");
    assert.doesNotMatch(out, /softlocks found/);
    assert.match(out, /softlocks not checked/);
  });

  test("a game won by a script (a match) that random play never wins says how to prove it instead", () => {
    const { code, out } = fuzz(project({ name: "Match", world: { width: 480, height: 320, gravity: 0 }, entities: [hero(40, 160)] }));
    assert.equal(code, 0, out);
    assert.match(out, /Random play never won/);
    assert.match(out, /autopilot/);
  });

  test("a rhythm chart is mashed, and fuzz says how much mashing hits", () => {
    const beat = { id: "chart", components: { transform: { x: 0, y: 0 }, beat: { bpm: 120, chart: { left: "x-x-x-x-", right: "-x-x-x-x" }, steps: 2, start: 1, clear: 0.8 } } };
    const run = spawnSync(process.execPath, ["--conditions=ludra-dev", "--no-warnings", CLI, "fuzz", project({ name: "Drums", world: { width: 480, height: 320, gravity: 0 }, entities: [beat] }), "--sessions", "10", "--json"], { encoding: "utf8" });
    const result = JSON.parse(run.stdout);
    assert.equal(result.chart.notes, 8);
    assert.deepEqual(result.chart.lanes.sort(), ["left", "right"]);
    assert.ok(result.chart.hit >= 0 && result.chart.hit <= 1);
    assert.match(fuzz(project({ name: "Drums", world: { width: 480, height: 320, gravity: 0 }, entities: [beat] })).out, /Rhythm.*\n.*hits \d+% of the notes/);
  });

  test("a plane is flown at random instead of refused", () => {
    const plane = { id: "plane", components: { transform: { x: 0, y: 20, z: 0 }, body: { type: "dynamic", width: 2, height: 1, depth: 2 }, flight: { mode: "plane", speed: 20 } } };
    const ground = { id: "ground", components: { transform: { x: 0, y: -1, z: 0 }, body: { type: "static", width: 200, height: 2, depth: 200 } } };
    const { code, out } = fuzz(project({ name: "Sky", world: { dimensions: 3 }, entities: [plane, ground] }));
    assert.equal(code, 0, out);
    assert.match(out, /Played 20 random sessions/);
  });

  test("units that select by box get box drags, and fuzz says what the clicks did", () => {
    const unit = (id: string, x: number) => ({ id, components: { transform: { x, y: 160 }, body: { type: "kinematic", width: 20, height: 20 }, sprite: { width: 20, height: 20 }, clickable: { select: true } } });
    const run = spawnSync(process.execPath, ["--conditions=ludra-dev", "--no-warnings", CLI, "fuzz", project({ name: "Army", world: { width: 480, height: 320, gravity: 0 }, entities: [unit("knight-1", 100), unit("knight-2", 140)] }), "--sessions", "5", "--seconds", "3", "--json"], { encoding: "utf8" });
    const result = JSON.parse(run.stdout);
    assert.ok(result.pointer.drags > 0, `drags ${result.pointer.drags}`);
    assert.ok(result.pointer.events.select > 0, JSON.stringify(result.pointer.events));
  });

  test("deaths to spawned things are counted together by name", () => {
    const names = causeNames(new World({ entities: [{ id: "spikes", components: { transform: { x: 0, y: 0 } } }] } as never));
    assert.equal(names("spikes"), "spikes");
    assert.equal(names("fall"), "fall");
    assert.equal(names("wave2-wasp-304"), "wave2-wasp (spawned)");
    assert.equal(names("wave2-spitter-141-404"), "wave2-spitter (spawned)");
  });
});
