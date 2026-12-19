import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

/**
 * review's false positives found by the genre gauntlet: games that are right, called unfinished.
 * Each case is a small project written to a temporary folder.
 */

const CLI = fileURLToPath(new URL("../src/index.ts", import.meta.url));
const TEMPLATES = fileURLToPath(new URL("../templates/", import.meta.url));

interface Finding {
  code: string;
  level: string;
  where: string;
  message: string;
}

function project(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), "ludra-review-"));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), typeof content === "string" ? content : JSON.stringify(content, null, 2));
  }
  return dir;
}

function review(dir: string): Finding[] {
  const run = spawnSync(process.execPath, ["--conditions=ludra-dev", CLI, "review", dir, "--json", "--fast"], { encoding: "utf8" });
  assert.ok(run.stdout, run.stderr);
  const findings: Finding[] = JSON.parse(run.stdout).findings;
  // Every case is a working game: its tests pass and its scenes pass check.
  const broken = findings.filter((f) => f.code === "R_FAILING_TESTS" || f.code === "R_CHECK_FAILS" || f.code === "R_TESTS_UNREADABLE");
  assert.deepEqual(broken, []);
  return findings;
}

const config = (extra: object = {}) => ({ name: "Gap Test", entry: "scenes/main.scene.json", window: { width: 480, height: 320 }, ...extra });

/** A top-down walk to a goal in a world without gravity; `extra` entities join it. */
function walk(extra: object[] = [], name = "Walk"): object {
  return {
    name,
    world: { width: 480, height: 320, gravity: 0 },
    entities: [
      { id: "hero", components: { transform: { x: 40, y: 160 }, body: { type: "kinematic", width: 20, height: 20 }, topdown: { speed: 200 } } },
      { id: "door", components: { transform: { x: 400, y: 160 }, body: { type: "static", width: 30, height: 60, sensor: true }, goal: {} } },
      ...extra,
    ],
  };
}

const WIN = { tests: [{ name: "walks to the door", inputs: "right:2s", assert: ["won == true"] }] };

describe("review: what the gauntlet called false positives", () => {
  test("a game where the player can't die doesn't need deaths == 0 to prove a win", () => {
    const safe = review(project({ "ludra.json": config(), "scenes/main.scene.json": walk(), "tests/a.test.json": WIN }));
    assert.ok(!safe.some((f) => f.code === "R_NO_WIN_PROOF"), safe.map((f) => f.code).join(", "));

    const spikes = { id: "spikes", components: { transform: { x: 240, y: 40 }, body: { type: "static", width: 30, height: 30, sensor: true }, hazard: {} } };
    const deadly = review(project({ "ludra.json": config(), "scenes/main.scene.json": walk([spikes]), "tests/a.test.json": WIN }));
    const proof = deadly.find((f) => f.code === "R_NO_WIN_PROOF");
    assert.ok(proof, "R_NO_WIN_PROOF where spikes can kill");
    assert.match(proof.message, /without dying/);
  });

  test("bumping into a wall in a world without gravity isn't a landing that needs feedback", () => {
    const scene = walk([{ id: "wall", components: { transform: { x: 40, y: 260 }, body: { type: "static", width: 100, height: 20 } } }]) as { entities: { id: string; components: Record<string, any> }[] };
    scene.entities[0]!.components.body.type = "dynamic";
    const tests = { tests: [...WIN.tests, { name: "walks into the wall", inputs: "down:2s", assert: ["hero.y < 250"] }] };
    const quiet = review(project({ "ludra.json": config(), "scenes/main.scene.json": scene, "tests/a.test.json": tests })).filter((f) => f.code === "R_QUIET_EVENT" || f.code === "R_SILENT_EVENT");
    assert.ok(!quiet.some((f) => /\bland\b/.test(f.message)), quiet.map((f) => f.message).join("\n"));
  });

  test("a room you pass through is proven by a test that leaves it", () => {
    const leave = "export default { touch({ world }, other) { world.goto(\"scenes/main.scene.json\"); } };";
    const room = walk([], "Cellar") as { entities: { id: string; components: Record<string, unknown> }[] };
    // The door leads on instead of winning; another script in the room could still win.
    room.entities[1]!.components = { transform: { x: 400, y: 160 }, body: { type: "static", width: 30, height: 60, sensor: true }, script: { src: "scripts/leave.ts" } };
    room.entities.push({ id: "lamp", components: { transform: { x: 10, y: 10 }, script: { src: "scripts/lamp.ts" } } });
    const tests = { tests: [...WIN.tests, { name: "climbs out of the cellar", scene: "scenes/cellar.scene.json", inputs: "right:2s", assert: ["events.goto == 1", "deaths == 0"] }] };
    const dir = project({
      "ludra.json": config(),
      "scenes/main.scene.json": walk(),
      "scenes/cellar.scene.json": room,
      "scripts/leave.ts": leave,
      "scripts/lamp.ts": "export default { update({ world, self }) { if (self.state.lit) world.win(); } };",
      "tests/a.test.json": tests,
    });
    const findings = review(dir).filter((f) => f.where === "scenes/cellar.scene.json");
    assert.ok(!findings.some((f) => f.code === "R_NO_WIN_PROOF"), findings.map((f) => `${f.code}: ${f.message}`).join("\n"));
  });

  test("a button shared by two scenes is tested once a test clicks it in either", () => {
    const button = { id: "inv-oil", components: { transform: { x: 0, y: 0 }, ui: { type: "button", anchor: "top-left", x: 10, y: 10, width: 80, height: 30, text: "Oil" } } };
    const dir = project({
      "ludra.json": config(),
      "scenes/main.scene.json": walk([button]),
      "scenes/two.scene.json": walk([button], "Two"),
      "tests/a.test.json": { tests: [...WIN.tests, { name: "the oil button", inputs: "click:screen:50,25, wait:0.1s", assert: ["events.click == 1"] }] },
    });
    const unclicked = review(dir).filter((f) => f.code === "R_UNCLICKED_BUTTON");
    assert.deepEqual(unclicked, []);
  });

  test("an invisible hotspot (opacity 0) isn't a flat colored shape", () => {
    const hotspot = { id: "hotspot", components: { transform: { x: 200, y: 100 }, sprite: { width: 40, height: 40, opacity: 0 }, clickable: {} } };
    const box = { id: "box", components: { transform: { x: 100, y: 100 }, sprite: { width: 40, height: 40, color: "#884422" } } };
    const plain = review(project({ "ludra.json": config(), "scenes/main.scene.json": walk([hotspot, box]), "tests/a.test.json": WIN })).find((f) => f.code === "R_PLAIN_SHAPES");
    assert.ok(plain);
    assert.match(plain.message, /box/);
    assert.doesNotMatch(plain.message, /hotspot/);
  });

  test("a scene ludra.json lists in testScenes is played by tests but not reviewed as a level", () => {
    const files = {
      "scenes/main.scene.json": walk(),
      "scenes/drill.scene.json": walk([], "Drill"),
      "tests/a.test.json": { tests: [...WIN.tests, { name: "the drill", scene: "scenes/drill.scene.json", inputs: "left:1s", assert: ["won == false"] }] },
    };
    const asLevel = review(project({ "ludra.json": config(), ...files })).filter((f) => f.where === "scenes/drill.scene.json");
    assert.ok(asLevel.length > 0, "a drill is reviewed as a level without testScenes");
    const drill = review(project({ "ludra.json": config({ testScenes: ["scenes/drill.scene.json"] }), ...files }));
    assert.deepEqual(drill.filter((f) => f.where === "scenes/drill.scene.json"), []);

    const wrong = review(project({ "ludra.json": config({ testScenes: ["scenes/nope.scene.json"] }), ...files })).find((f) => f.code === "R_UNKNOWN_TEST_SCENE");
    assert.ok(wrong, "a testScenes entry that isn't a scene is pointed out");
  });

  test("game.md left as the template's is pointed out; the template itself isn't", () => {
    const gameMd = readFileSync(join(TEMPLATES, "platformer", "game.md"), "utf8").replaceAll("{{name}}", "Gap Test");
    const kept = review(project({ "ludra.json": config(), "game.md": gameMd, "scenes/main.scene.json": walk(), "tests/a.test.json": WIN })).find((f) => f.code === "R_TEMPLATE_DIRECTION");
    assert.ok(kept, "R_TEMPLATE_DIRECTION");
    assert.equal(kept.level, "issue");
    assert.match(kept.message, /platformer/);

    const own = gameMd.replace(/## Promise\s*\n[^#]+/, "## Promise\n\nA lighthouse keeper's last night on the rocks.\n\n").replace(/- style:.*/, "- style: ink and wash, one warm light");
    assert.ok(!review(project({ "ludra.json": config(), "game.md": own, "scenes/main.scene.json": walk(), "tests/a.test.json": WIN })).some((f) => f.code === "R_TEMPLATE_DIRECTION"));
    assert.ok(!review(join(TEMPLATES, "platformer")).some((f) => f.code === "R_TEMPLATE_DIRECTION"));
  });
});
