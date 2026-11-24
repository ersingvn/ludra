import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { runTest, validateScene, type SceneDef } from "@ludra/core";
import { reviewMotion } from "../src/motion-review.ts";

const racing = (): Record<string, unknown> => JSON.parse(readFileSync(new URL("../../core/test/fixtures/racing.scene.json", import.meta.url), "utf8"));

function findings(raw: unknown, tests: { inputs?: string; assert: string[]; duration?: string }[] = []): string[] {
  const { scene } = validateScene(raw);
  assert.ok(scene);
  const results = tests.map((t, i) => runTest(scene as SceneDef, { name: `t${i}`, ...t }));
  const codes: string[] = [];
  reviewMotion("main", scene as SceneDef, new Map(), results, tests.length > 0, (_level, _area, code) => codes.push(code));
  return codes;
}

describe("review: races", () => {
  test("the fixture's drivers both finish; with no test the race is unproven only once tests exist", () => {
    assert.deepEqual(findings(racing()), []);
    assert.ok(findings(racing(), [{ assert: ["score == 0"] }]).includes("R_RACE_UNPROVEN"));
  });

  test("a wall across the track: no opponent finishes", () => {
    const raw = racing() as { entities: unknown[] };
    raw.entities.push({ id: "wall", components: { transform: { x: 1300, y: 500 }, body: { type: "static", width: 400, height: 40 } } });
    assert.ok(findings(raw).includes("R_RACE_NO_FINISHER"));
  });

  test("a race with no drivers is a time trial (an idea)", () => {
    const raw = racing() as { entities: { id: string }[] };
    raw.entities = raw.entities.filter((e) => e.id === "ring" || e.id === "player");
    assert.deepEqual(findings(raw), ["R_RACE_ALONE"]);
  });
});

describe("review: rhythm charts", () => {
  const rhythm = (): { music: { tempo: number }; entities: { components: { beat: Record<string, unknown> } }[] } => JSON.parse(readFileSync(new URL("../../core/test/fixtures/rhythm.scene.json", import.meta.url), "utf8"));

  test("the fixture is on the beat; a chart test is wanted once tests exist", () => {
    assert.deepEqual(findings(rhythm()), []);
    assert.ok(findings(rhythm(), [{ assert: ["score == 0"] }]).includes("R_CHART_UNTESTED"));
    assert.ok(!findings(rhythm(), [{ assert: ["notes.miss == 8"], duration: "7s" }]).includes("R_CHART_UNTESTED"));
  });

  test("a bpm that isn't the music's, or notes between sixteenths, are off the beat", () => {
    const fast = rhythm();
    fast.entities[0]!.components.beat.bpm = 128;
    assert.ok(findings(fast).includes("R_CHART_OFF_BEAT"));
    const loose = rhythm();
    loose.entities[0]!.components.beat.notes = [{ beat: 4.37, lane: "left" }];
    assert.ok(findings(loose).includes("R_CHART_OFF_BEAT"));
  });
});
