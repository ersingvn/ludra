import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

/** `ludra play` as the gauntlet needed it: carry, scenes in a row, script state, events by name, headings. */

const CLI = fileURLToPath(new URL("../src/index.ts", import.meta.url));

function project(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), "ludra-play-"));
  const all: Record<string, unknown> = { "ludra.json": { name: "Play Test", entry: "scenes/main.scene.json" }, ...files };
  for (const [path, content] of Object.entries(all)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), typeof content === "string" ? content : JSON.stringify(content));
  }
  return dir;
}

function play(dir: string, ...args: string[]): { code: number | null; out: string } {
  const run = spawnSync(process.execPath, ["--conditions=ludra-dev", "--no-warnings", CLI, "play", dir, ...args], { encoding: "utf8" });
  return { code: run.status, out: run.stdout + run.stderr };
}

const hero = { id: "hero", components: { transform: { x: 40, y: 160 }, body: { type: "kinematic", width: 20, height: 20 }, topdown: { speed: 200 } } };
const world = { width: 480, height: 320, gravity: 0 };

/** A room whose door (at x 300) goes to `next`; it counts its frames in state. */
function room(name: string, next: string): object {
  return {
    name,
    world,
    entities: [
      hero,
      { id: "door", components: { transform: { x: 300, y: 160 }, body: { type: "static", width: 30, height: 80, sensor: true }, script: { src: "scripts/door.ts", params: { next } } } },
      { id: "clock", components: { transform: { x: 0, y: 0 }, script: { src: "scripts/clock.ts" } } },
    ],
  };
}

const scripts = {
  "scripts/door.ts": "export default { touch({ world, params }, other) { if (other.id === \"hero\") world.goto(String(params.next)); } };",
  "scripts/clock.ts": "export default { update({ self, world }) { self.state.ticks = Number(self.state.ticks ?? 0) + 1; if (world.items.get(\"oil\") > 0) self.state.lit = true; } };",
};

describe("play: what the gauntlet needed", () => {
  test("--carry starts the scene with items, flags and score from before", () => {
    const dir = project({ "scenes/main.scene.json": room("Hall", "scenes/main.scene.json"), ...scripts });
    const { code, out } = play(dir, "--carry", '{"items":{"oil":1},"score":7}', "--duration", "0.2s", "--json");
    assert.equal(code, 0, out);
    const result = JSON.parse(out);
    assert.equal(result.final.score, 7);
    assert.equal(result.final.entities.clock.state.lit, true);
    assert.match(play(dir, "--carry", "{oops").out, /--carry/);
  });

  test("play follows world.goto into the next scene, carrying what the run has", () => {
    const dir = project({ "scenes/main.scene.json": room("Hall", "scenes/cellar.scene.json"), "scenes/cellar.scene.json": room("Cellar", "scenes/nowhere.scene.json"), ...scripts });
    const { code, out } = play(dir, "--inputs", "right:3s", "--duration", "3s");
    assert.equal(code, 0, out);
    assert.match(out, /→ scenes\/cellar\.scene\.json at \d+\.\d+s/);
    // The cellar's door leads to a scene that doesn't exist: play says it stops there.
    assert.match(out, /stopped: world\.goto to scenes\/nowhere\.scene\.json, which isn't a scene of this game/);
    const json = JSON.parse(play(dir, "--inputs", "right:3s", "--duration", "3s", "--json").out);
    assert.deepEqual(json.scenes.map((s: { scene: string }) => s.scene), ["scenes/main.scene.json", "scenes/cellar.scene.json"]);
  });

  test("the timeline shows script state; --events lists only the events named, all of them", () => {
    const dir = project({ "scenes/main.scene.json": room("Hall", "scenes/main.scene.json"), ...scripts });
    const { out } = play(dir, "--watch", "hero,clock", "--duration", "0.5s");
    assert.match(out, /clock .*state \{"ticks":\d+\}/);

    const loud = project({
      "scenes/main.scene.json": { name: "Loud", world, entities: [hero, { id: "drum", components: { transform: { x: 0, y: 0 }, script: { src: "scripts/drum.ts" } } }] },
      "scripts/drum.ts": "export default { update({ world }) { world.emit(world.time > 1.5 ? \"boom\" : \"tick\"); } };",
    });
    const all = play(loud, "--duration", "2s").out;
    assert.match(all, /more \(use --events or --json/);
    const booms = play(loud, "--duration", "2s", "--events", "boom").out;
    assert.doesNotMatch(booms, /\btick\b/);
    assert.equal((booms.match(/\bboom\b/g) ?? []).length >= 20, true, booms);
    assert.doesNotMatch(booms, /more \(use/);
  });

  test("a 3D timeline shows the heading (yaw)", () => {
    const dir = project({
      "scenes/main.scene.json": {
        name: "Turn",
        world: { dimensions: 3 },
        entities: [
          { id: "ground", components: { transform: { x: 0, y: -1, z: 0 }, body: { type: "static", width: 40, height: 2, depth: 40 } } },
          { id: "walker", components: { transform: { x: 0, y: 1, z: 0 }, body: { type: "dynamic", width: 0.8, height: 1.8, depth: 0.8 }, character: { look: "stick" } } },
        ],
      },
    });
    // Turning in place (look: "stick", left/right turn): the heading changes, the position doesn't.
    const { code, out } = play(dir, "--inputs", "right:0.5s", "--duration", "0.5s");
    assert.equal(code, 0, out);
    assert.match(out, /yaw°/);
    const last = out.split("\n").filter((line) => /^\s+[\d.]+s\s+\S+\s+walker\s/.test(line)).at(-1)!;
    const yaw = Number(last.trim().split(/\s+/).at(-2));
    assert.ok(Math.abs(yaw) > 10, last);
  });
});
