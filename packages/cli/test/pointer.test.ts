import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../src/index.ts", import.meta.url));
const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/pointer/${name}`, import.meta.url));

function ludra(...args: string[]) {
  const result = spawnSync(process.execPath, ["--conditions=ludra-dev", "--no-warnings", CLI, ...args], { encoding: "utf8" });
  return { code: result.status, out: result.stdout + result.stderr };
}

describe("pointer games", () => {
  test("a card game is played by clicks and drags in its tests", () => {
    const { code, out } = ludra("test", fixture("cards"));
    assert.equal(code, 0, out);
    assert.match(out, /5 passed, 0 failed/);
  });

  test("check knows the pointer components", () => {
    const { code, out } = ludra("check", fixture("cards"));
    assert.equal(code, 0, out);
    assert.match(out, /no problems/);
  });
});

describe("review of pointer and grid games", () => {
  const codes = (dir: string) => {
    const { out } = ludra("review", dir, "--json", "--fast");
    return (JSON.parse(out.slice(out.indexOf("{"))) as { findings: { code: string }[] }).findings.map((f) => f.code);
  };

  test("flags a button no test clicks, and not one a test clicks", async () => {
    assert.ok(!codes(fixture("cards")).includes("R_UNCLICKED_BUTTON"));
    const { cpSync, mkdtempSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = mkdtempSync(join(tmpdir(), "ludra-cards-"));
    cpSync(fixture("cards"), dir, { recursive: true });
    writeFileSync(join(dir, "tests", "cards.test.json"), JSON.stringify({ tests: [{ name: "nothing is clicked", inputs: "wait:0.5s", assert: ["pile.draw == 10"] }] }));
    assert.ok(codes(dir).includes("R_UNCLICKED_BUTTON"));
  });

  test("flags a grid puzzle that can't be solved", () => {
    const stuck = fileURLToPath(new URL("./fixtures/solve/sokoban-stuck", import.meta.url));
    assert.ok(codes(stuck).includes("R_PUZZLE_UNSOLVABLE"));
    const fine = fileURLToPath(new URL("./fixtures/solve/sokoban", import.meta.url));
    assert.ok(!codes(fine).includes("R_PUZZLE_UNSOLVABLE"));
  });

  test("fuzz plays a card game with clicks and drags, and a puzzle with moves", () => {
    const cards = JSON.parse(ludra("fuzz", fixture("cards"), "--sessions", "10", "--time", "20s", "--json").out);
    assert.ok(cards.pointer.clicks > 0 && cards.pointer.drags > 0, JSON.stringify(cards.pointer));
    assert.equal(cards.crashes.length, 0);
    const sokoban = JSON.parse(ludra("fuzz", fileURLToPath(new URL("./fixtures/solve/sokoban", import.meta.url)), "--sessions", "10", "--time", "20s", "--json").out);
    assert.ok(sokoban.pointer.moves > 0);
    assert.equal(sokoban.winnable, true);
    assert.ok(sokoban.pointer.deadEnds > 0, "random pushes get a crate stuck");
  });
});
