import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

/** solve on kinds of game it can't search: it says which kind, and what to do instead. And it plays rhythm charts. */

const CLI = fileURLToPath(new URL("../src/index.ts", import.meta.url));
const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/solve/${name}`, import.meta.url));

function project(scene: object): string {
  const dir = mkdtempSync(join(tmpdir(), "ludra-solve-"));
  for (const [path, content] of Object.entries({ "ludra.json": { name: "Solve Test", entry: "scenes/main.scene.json" }, "scenes/main.scene.json": scene })) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), JSON.stringify(content));
  }
  return dir;
}

function solve(dir: string, ...flags: string[]): { code: number | null; out: string } {
  const run = spawnSync(process.execPath, ["--conditions=ludra-dev", "--no-warnings", CLI, "solve", dir, "--time", "5s", ...flags], { encoding: "utf8" });
  return { code: run.status, out: run.stdout + run.stderr };
}

const world = { width: 480, height: 320, gravity: 0 };

describe("solve: what it can't play, said plainly", () => {
  test("a pointer game: says so, and points to an autopilot in a test", () => {
    const card = { id: "card", components: { transform: { x: 100, y: 100 }, sprite: { width: 40, height: 60 }, clickable: { drag: true } } };
    const { code, out } = solve(project({ name: "Cards", world, entities: [card] }));
    assert.equal(code, 1);
    assert.match(out, /played with the pointer/);
    assert.match(out, /autopilot/);
    assert.match(out, /won == true/);
  });

  test("a plane: says solve doesn't fly", () => {
    const plane = { id: "plane", components: { transform: { x: 0, y: 20, z: 0 }, body: { type: "dynamic", width: 2, height: 1, depth: 2 }, flight: { mode: "plane", speed: 20 } } };
    const { code, out } = solve(project({ name: "Sky", world: { dimensions: 3 }, entities: [plane] }));
    assert.equal(code, 1);
    assert.match(out, /fly/);
    assert.match(out, /autopilot/);
  });

  test("a pointer-aimed shooter: the search runs, but says it can't aim rather than asking for more time", () => {
    const { out } = solve(fixture("pointer-aim"), "--time", "2s");
    assert.match(out, /aims with the pointer/);
    assert.doesNotMatch(out, /Try --time/);
  });

  test("a rhythm chart is played note by note, and given as a test", () => {
    const beat = { id: "chart", components: { transform: { x: 0, y: 0 }, beat: { bpm: 120, chart: { left: "x-x-x-x-", right: "-x-x-x-x", action: "------x-" }, steps: 2, start: 1, clear: 0.8 } } };
    const { code, out } = solve(project({ name: "Drums", world, entities: [beat] }));
    assert.equal(code, 0, out);
    assert.match(out, /✓ SOLVED/);
    assert.match(out, /9 notes/);
    const json = JSON.parse(solve(project({ name: "Drums", world, entities: [beat] }), "--json").out);
    // The inputs play every note on time: replayed as a test, the chart is cleared with no misses.
    const check = spawnSync(process.execPath, ["--conditions=ludra-dev", "--no-warnings", CLI, "play", project({ name: "Drums", world, entities: [beat] }), "--inputs", json.inputs, "--json"], { encoding: "utf8" });
    const final = JSON.parse(check.stdout).final;
    assert.equal(final.notes.miss, 0);
    assert.equal(final.notes.perfect, 9);
    assert.equal(final.won, true);
  });
});

describe("@ludra/cli/game: what an autopilot loads", () => {
  test("openGame loads the scene and its scripts, and makes fresh worlds to play", async () => {
    const { openGame, InputScript } = await import("@ludra/cli/game");
    const game = await openGame(fixture("pointer-aim"));
    const world = game.world();
    const route = InputScript.parse("move:60,120:1f, action:4s");
    for (let f = 0; f < route.totalFrames && !world.over; f++) world.step(route.at(f));
    assert.equal(world.won, true);
    assert.notEqual(game.world(), world);
  });
});
