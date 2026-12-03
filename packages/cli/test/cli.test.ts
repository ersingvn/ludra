import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { findBrowser } from "../src/headless.ts";
import { boxModel, glb } from "./models.ts";

const CLI = fileURLToPath(new URL("../src/index.ts", import.meta.url));
const workDir = mkdtempSync(join(tmpdir(), "ludra-cli-"));
const game = join(workDir, "my-game");

function ludra(...args: string[]) {
  const result = spawnSync(process.execPath, ["--conditions=ludra-dev", "--no-warnings", CLI, ...args], { encoding: "utf8" });
  return { code: result.status, out: result.stdout + result.stderr };
}

after(() => rmSync(workDir, { recursive: true, force: true }));

describe("ludra CLI", () => {
  test("new creates a project from the template", () => {
    const { code } = ludra("new", game);
    assert.equal(code, 0);
    assert.equal(JSON.parse(readFileSync(join(game, "ludra.json"), "utf8")).name, "my-game");
    assert.match(readFileSync(join(game, ".gitignore"), "utf8"), /screenshots\//);
    assert.equal(existsSync(join(game, "_gitignore")), false);
  });

  test("play --screenshot renders real frames as PNG", { skip: findBrowser() ? false : "no Chrome, Edge or Chromium installed" }, () => {
    const { code, out } = ludra("play", game, "--inputs", "right:0.5s", "--screenshot", "0.25s,end", "--out", "shots", "--json");
    assert.equal(code, 0, out);
    const shots = JSON.parse(out).screenshots as { time: number; file: string }[];
    assert.deepEqual(
      shots.map((s) => s.time.toFixed(2)),
      ["0.25", "2.00"],
      "end is the last frame of the run, which lasts at least 2s",
    );
    for (const name of ["t-0.25s.png", "t-2.00s.png"]) {
      const png = readFileSync(join(game, "shots", name));
      assert.deepEqual([...png.subarray(1, 4)], [...Buffer.from("PNG")], `${name} is a PNG`);
      assert.equal(png.readUInt32BE(16), 960, "width matches the project window");
      assert.equal(png.readUInt32BE(20), 540, "height matches the project window");
    }
  });

  test("play --sheet lays the run out as one labelled PNG", { skip: findBrowser() ? false : "no Chrome, Edge or Chromium installed" }, () => {
    const { code, out } = ludra("play", game, "--inputs", "right:1s", "--sheet", "0.5s", "--out", "sheet-shots", "--json");
    assert.equal(code, 0, out);
    const sheet = JSON.parse(out).sheet as { file: string; columns: number; cells: { time: number }[] };
    assert.deepEqual(
      sheet.cells.map((c) => c.time.toFixed(2)),
      ["0.00", "0.50", "1.00", "1.50", "2.00"],
      "every 0.5s from the start, and the last frame",
    );
    assert.equal(sheet.columns, 3);
    const png = readFileSync(join(game, "sheet-shots", "sheet.png"));
    assert.deepEqual([...png.subarray(1, 4)], [...Buffer.from("PNG")]);
    assert.equal(png.readUInt32BE(16), 3 * 677 + 4 * 4, "three cells across, scaled to fit 2048px");
    assert.equal(existsSync(join(game, "sheet-shots", "t-0.50s.png")), false, "a sheet alone writes no single frames");
  });

  test("play --sheet refuses more frames than fit on a sheet", () => {
    const { code, out } = ludra("play", game, "--duration", "10s", "--sheet", "0.1s");
    assert.equal(code, 1);
    assert.match(out, /at most 48\. Use --sheet 0\.25s or longer/);
  });

  test("play --camera refuses a 2D scene, a bad view and a run without frames", () => {
    assert.match(ludra("play", game, "--camera", "map", "--screenshot", "end").out, /only works on 3D scenes/);
    const shrine = fileURLToPath(new URL("../../../examples/moonlit-shrine", import.meta.url));
    assert.match(ludra("play", shrine, "--camera", "1,2@player", "--screenshot", "end").out, /isn't a view/);
    assert.match(ludra("play", shrine, "--camera", "1,2,3@nobody", "--screenshot", "end").out, /no entity "nobody"/);
    assert.match(ludra("play", shrine, "--camera", "map").out, /needs --screenshot or --sheet/);
  });

  test("play --camera draws a 3D scene from somewhere else, without changing the run", { skip: findBrowser() ? false : "no Chrome, Edge or Chromium installed" }, () => {
    const shrine = fileURLToPath(new URL("../../../examples/moonlit-shrine", import.meta.url));
    const out = join(workDir, "camera-shots");
    const run = (name: string, ...camera: string[]) => {
      const { code, out: text } = ludra("play", shrine, "--inputs", "right:0.5s", "--screenshot", "end", "--out", join(out, name), "--json", ...camera);
      assert.equal(code, 0, text);
      const { screenshots: _, ...result } = JSON.parse(text);
      return { result, png: readFileSync(join(out, name, "t-2.00s.png")) };
    };
    const normal = run("normal");
    const map = run("map", "--camera", "map");
    const free = run("free", "--camera", "0,20,12@player");
    assert.deepEqual(map.result, normal.result, "the same run, drawn differently");
    assert.deepEqual(free.result, normal.result);
    assert.notDeepEqual(map.png, normal.png);
    assert.notDeepEqual(free.png, normal.png);
    assert.notDeepEqual(free.png, map.png);
  });
  test("play --screenshot rejects a time after the run", () => {
    const { code, out } = ludra("play", game, "--duration", "1s", "--screenshot", "5s");
    assert.equal(code, 1);
    assert.match(out, /after the end of the run/);
  });

  test("check passes on the template", () => {
    const { code, out } = ludra("check", game);
    assert.equal(code, 0, out);
    assert.match(out, /no problems/);
  });

  test("the template's own tests pass", () => {
    const { code, out } = ludra("test", game, "--json");
    assert.equal(code, 0, out);
    assert.equal(JSON.parse(out).failed, 0);
  });

  test("play reports events and an ASCII frame", () => {
    const { code, out } = ludra("play", game, "--inputs", "wait:0.2s, jump:0.4s", "--ascii");
    assert.equal(code, 0, out);
    assert.match(out, /jump\s+player/);
    assert.match(out, /@/);
  });

  test("the template ships every image it references", () => {
    const { code, out } = ludra("check", game, "--json");
    assert.equal(code, 0, out);
    assert.equal(JSON.parse(out).diagnostics.filter((d: { code: string }) => d.code === "E_ASSET_MISSING").length, 0);
  });

  test("check reports a missing image and lists the available ones", () => {
    const scenePath = join(game, "scenes", "main.scene.json");
    const original = readFileSync(scenePath, "utf8");
    const scene = JSON.parse(original);
    const player = scene.entities.findIndex((e: { id: string }) => e.id === "player");
    scene.entities[player].components.sprite.image = "assets/hero.svg";
    writeFileSync(scenePath, JSON.stringify(scene));

    const { code, out } = ludra("check", game, "--json");
    writeFileSync(scenePath, original);
    assert.equal(code, 1);
    const missing = JSON.parse(out).diagnostics.find((d: { code: string }) => d.code === "E_ASSET_MISSING");
    assert.equal(missing.path, `entities[${player}].components.sprite.image`);
    assert.match(missing.fix, /assets\/player\.svg/);
  });

  test("check fails with a fix for a broken scene", () => {
    const scenePath = join(game, "scenes", "main.scene.json");
    const original = readFileSync(scenePath, "utf8");
    const scene = JSON.parse(original);
    const player = scene.entities.find((e: { id: string }) => e.id === "player");
    player.components.platfromer = player.components.platformer;
    delete player.components.platformer;
    writeFileSync(scenePath, JSON.stringify(scene));

    const { code, out } = ludra("check", game, "--json");
    writeFileSync(scenePath, original);
    assert.equal(code, 1);
    const report = JSON.parse(out);
    assert.equal(report.diagnostics[0].code, "E_UNKNOWN_COMPONENT");
    assert.match(report.diagnostics[0].fix, /platformer/);
  });
});

describe("ludra review", () => {
  test("a new game has nothing that marks it as unfinished", () => {
    const { code, out } = ludra("review", game, "--json", "--strict");
    assert.equal(code, 0, out);
    const report = JSON.parse(out);
    assert.equal(report.issues, 0, out);
  });

  test("flags the signs of a slop game, and --strict fails on them", () => {
    const bare = join(workDir, "bare");
    mkdirSync(join(bare, "scenes"), { recursive: true });
    writeFileSync(join(bare, "ludra.json"), JSON.stringify({ name: "Bare" }));
    writeFileSync(
      join(bare, "scenes", "main.scene.json"),
      JSON.stringify({
        effects: { jump: { sound: "jump" }, land: { sound: "thud" } },
        entities: [
          { id: "player", components: { transform: { x: 100, y: 482 }, body: { type: "dynamic", width: 28, height: 36 }, platformer: {}, sprite: { color: "#fff" } } },
          { id: "ground", components: { transform: { x: 480, y: 520 }, body: { type: "static", width: 960, height: 40 }, sprite: { color: "#345" } } },
        ],
      }),
    );
    const { code, out } = ludra("review", bare, "--json", "--strict");
    assert.equal(code, 1);
    const codes = (JSON.parse(out).findings as { code: string }[]).map((f) => f.code);
    for (const expected of ["R_NO_DIRECTION", "R_NO_TESTS", "R_DEFAULT_HUD", "R_FLAT_BACKDROP", "R_PLAIN_SHAPES", "R_NO_POSTFX", "R_UNNAMED_SCENE", "R_STOCK_SOUNDS", "R_NO_MUSIC"]) {
      assert.ok(codes.includes(expected), `${expected} in ${codes.join(", ")}`);
    }
    assert.equal(ludra("review", bare).code, 0, "without --strict, review only advises");
  });
});

describe("story through the CLI", () => {
  const dir = join(workDir, "smithy");
  const entities = [
    { id: "hero", components: { transform: { x: 100, y: 480 }, body: { type: "dynamic", width: 24, height: 40 }, platformer: {} } },
    { id: "ground", components: { transform: { x: 480, y: 520 }, body: { type: "static", width: 960, height: 40 } } },
    {
      id: "smith",
      components: {
        transform: { x: 140, y: 480 },
        body: { type: "static", width: 24, height: 40, sensor: true },
        dialogue: { lines: [{ speaker: "Smith", text: "The bridge is out." }, { text: "Help me?", choices: [{ text: "Yes", set: { quest: "hammer" } }, { text: "No", end: true }] }, { text: "Bless you." }] },
      },
    },
    { id: "hammer", components: { transform: { x: 300, y: 480 }, body: { type: "static", width: 16, height: 16, sensor: true }, item: { name: "hammer" } } },
  ];
  const write = (tests: unknown[]) => {
    mkdirSync(join(dir, "scenes"), { recursive: true });
    mkdirSync(join(dir, "tests"), { recursive: true });
    writeFileSync(join(dir, "ludra.json"), JSON.stringify({ name: "Smithy" }));
    writeFileSync(join(dir, "scenes", "main.scene.json"), JSON.stringify({ entities }));
    writeFileSync(join(dir, "tests", "story.test.json"), JSON.stringify({ tests }));
  };

  test("play prints the conversation, line by line and choice by choice", () => {
    write([]);
    const { code, out } = ludra("play", dir, "--inputs", "action:2f, wait:0.2s, action:2f, wait:0.2s, action:2f, wait:0.2s, action:2f, right:1s");
    assert.equal(code, 0, out);
    assert.match(out, /Smith: "The bridge is out\." \(line 0\)/);
    assert.match(out, /picked "Yes" \(choice 0 on line 1\)/);
    assert.match(out, /hero picked up hammer: hammer/);
  });

  test("review flags a conversation no test has and silent talk and pickup", () => {
    write([{ name: "walk", inputs: "right:1.5s", assert: ["items.hammer == 1"] }]);
    const codes = (JSON.parse(ludra("review", dir, "--json").out).findings as { code: string; message: string }[]).map((f) => `${f.code} ${f.message}`);
    assert.ok(codes.some((c) => c.startsWith("R_UNTESTED_DIALOGUE") && c.includes("smith")), codes.join("\n"));
    write([{ name: "talk", inputs: "action:2f, wait:0.2s, action:2f, wait:0.2s, action:2f, wait:0.2s, action:2f, right:1.5s", assert: ['flags.quest == "hammer"', "items.hammer == 1"] }]);
    const after = (JSON.parse(ludra("review", dir, "--json").out).findings as { code: string; message: string }[]).map((f) => `${f.code} ${f.message}`);
    assert.ok(!after.some((c) => c.startsWith("R_UNTESTED_DIALOGUE")), after.join("\n"));
    const silent = after.find((c) => c.startsWith("R_SILENT_EVENT"));
    assert.ok(silent && /talk/.test(silent) && /pickup/.test(silent), after.join("\n"));
    assert.equal(ludra("test", dir).code, 0);
  });
});

describe("multiple scenes", () => {
  test("check validates every scene, and play can pick one", () => {
    const report = JSON.parse(ludra("check", game, "--json").out);
    assert.deepEqual(
      report.scenes.map((s: { file: string }) => s.file),
      ["scenes/main.scene.json", "scenes/level-2.scene.json"],
    );
    const { code, out } = ludra("play", game, "--scene", "scenes/level-2.scene.json", "--inputs", "right:1s", "--json");
    assert.equal(code, 0, out);
    assert.equal(JSON.parse(out).final.score, 1, "picked up level 2's first coin");
  });

  test("a broken second scene fails check, with its own file name", () => {
    const path = join(game, "scenes", "level-2.scene.json");
    const original = readFileSync(path, "utf8");
    try {
      writeFileSync(path, original.replace('"prefab": "slime"', '"prefab": "slim"'));
      const { code, out } = ludra("check", game);
      assert.equal(code, 1);
      assert.match(out, /level-2\.scene\.json/);
      assert.match(out, /Did you mean "slime"/);
    } finally {
      writeFileSync(path, original);
    }
  });
});

describe("rapier physics through the CLI", () => {
  test("a scene with \"physics\": \"rapier\" loads Rapier on its own for check, play and test", () => {
    const dir = join(workDir, "tumble");
    mkdirSync(join(dir, "scenes"), { recursive: true });
    mkdirSync(join(dir, "tests"), { recursive: true });
    writeFileSync(join(dir, "ludra.json"), JSON.stringify({ name: "Tumble" }));
    const body = (width: number, height: number, extra = {}) => ({ type: "dynamic", width, height, ...extra });
    writeFileSync(
      join(dir, "scenes", "main.scene.json"),
      JSON.stringify({
        world: { physics: "rapier" },
        entities: [
          { id: "ground", components: { transform: { x: 480, y: 520 }, body: { type: "static", width: 960, height: 40 } } },
          { id: "ramp", components: { transform: { x: 250, y: 300, rotation: 20 }, body: { type: "static", width: 360, height: 16 } } },
          { id: "ball", components: { transform: { x: 110, y: 200 }, body: body(36, 36, { shape: "circle", density: 4 }) } },
          ...[480, 439, 398].map((y, i) => ({ id: `crate-${i + 1}`, components: { transform: { x: 700, y }, body: body(40, 40) } })),
        ],
      }),
    );
    writeFileSync(
      join(dir, "tests", "physics.test.json"),
      JSON.stringify({
        tests: [
          { name: "the ball rolls and spins", duration: "1.5s", assert: ["ball.x > 400", "ball.rotation > 180"] },
          { name: "the tower falls", duration: "4s", assert: ["crate-3.y > 440", "crate-3.rotation != 0"] },
        ],
      }),
    );
    assert.equal(ludra("check", dir).code, 0);
    const played = JSON.parse(ludra("play", dir, "--duration", "1s", "--json").out);
    assert.ok(played.final.entities.ball.rotation > 0, "rotation is in play's output");
    const { code, out } = ludra("test", dir);
    assert.equal(code, 0, out);
  });

  test("a 3D scene loads Rapier 3D on its own for check, play and test", () => {
    const dir = join(workDir, "cubes");
    mkdirSync(join(dir, "scenes"), { recursive: true });
    mkdirSync(join(dir, "tests"), { recursive: true });
    writeFileSync(join(dir, "ludra.json"), JSON.stringify({ name: "Cubes" }));
    writeFileSync(
      join(dir, "scenes", "main.scene.json"),
      JSON.stringify({
        world: { dimensions: 3 },
        entities: [
          { id: "floor", components: { transform: { x: 0, y: -0.5, z: 0 }, body: { width: 20, height: 1, depth: 20 } } },
          { id: "hero", components: { transform: { x: 0, y: 0.9, z: 0 }, body: { type: "dynamic", width: 0.6, height: 1.8, shape: "capsule" }, character: {} } },
          { id: "cube", components: { transform: { x: 3, y: 4, z: -2, rotation: { x: 30, y: 20 } }, body: { type: "dynamic", width: 1, height: 1 } } },
        ],
      }),
    );
    writeFileSync(
      join(dir, "tests", "world.test.json"),
      JSON.stringify({
        tests: [
          { name: "the cube lands", duration: "2s", assert: ["cube.y < 0.6", "cube.grounded == true"] },
          { name: "up walks away from the viewer", inputs: "up:1s", assert: ["hero.z < -4 at 1s", "hero.x > -0.01", "hero.x < 0.01"] },
        ],
      }),
    );
    assert.equal(ludra("check", dir).code, 0);
    const played = ludra("play", dir, "--inputs", "up:1s", "--duration", "1s", "--watch", "hero", "--every", "1s");
    assert.equal(played.code, 0, played.out);
    assert.match(played.out, / z +vx +vy +vz +yaw° +grounded/, "play --watch shows z, vz and the heading for 3D scenes");
    const { code, out } = ludra("test", dir);
    assert.equal(code, 0, out);
  });

  test("screenshots of a 3D scene are drawn by Three.js, with and without --debug", { skip: findBrowser() ? false : "no Chrome, Edge or Chromium installed" }, () => {
    const dir = join(workDir, "cubes");
    const scenePath = join(dir, "scenes", "main.scene.json");
    const scene = JSON.parse(readFileSync(scenePath, "utf8"));
    scene.environment = { sky: "#87b5ff" };
    scene.entities.push({ id: "sun", components: { transform: { x: 5, y: 10, z: 5 }, light: { type: "directional", intensity: 2.5 } } });
    for (const e of scene.entities) if (e.components.body) e.components.mesh = { color: e.id === "floor" ? "#6f9a52" : "#ff7a59" };
    writeFileSync(scenePath, JSON.stringify(scene));
    const normal = ludra("play", dir, "--duration", "1s", "--screenshot", "1s", "--out", "shots", "--json");
    assert.equal(normal.code, 0, normal.out);
    const debug = ludra("play", dir, "--duration", "1s", "--screenshot", "1s", "--out", "shots-debug", "--debug", "--json");
    assert.equal(debug.code, 0, debug.out);
    const [plain, overlay] = [join(dir, "shots", "t-1.00s.png"), join(dir, "shots-debug", "t-1.00s.png")].map((p) => readFileSync(p));
    assert.equal(plain!.subarray(1, 4).toString(), "PNG");
    assert.ok(plain!.length > 20000, `a real 3D frame, not a blank one (${plain!.length} bytes)`);
    assert.notDeepEqual(plain, overlay, "the debug view draws colliders over the frame");

    // A render hook builds with the real three.js: its object shows up in the frame.
    mkdirSync(join(dir, "scripts"), { recursive: true });
    writeFileSync(
      join(dir, "scripts", "knot.ts"),
      `export default { render({ THREE, object, local }) { if (!local.knot) { local.knot = new THREE.Mesh(new THREE.TorusKnotGeometry(1.2, 0.35, 96, 16), new THREE.MeshBasicMaterial({ color: "#ff00ff" })); object.add(local.knot); } } };
`,
    );
    scene.entities.push({ id: "knot", components: { transform: { x: 0, y: 2, z: -2 }, script: { src: "scripts/knot.ts" } } });
    writeFileSync(scenePath, JSON.stringify(scene));
    const hooked = ludra("play", dir, "--duration", "1s", "--screenshot", "1s", "--out", "shots-hook", "--json");
    assert.equal(hooked.code, 0, hooked.out);
    assert.notDeepEqual(readFileSync(join(dir, "shots-hook", "t-1.00s.png")), plain, "the render hook's knot is in the frame");
  });

  test("a scene with glTF models passes check and plays headless", () => {
    const dir = join(workDir, "models");
    mkdirSync(join(dir, "scenes"), { recursive: true });
    mkdirSync(join(dir, "assets"), { recursive: true });
    writeFileSync(join(dir, "ludra.json"), JSON.stringify({ name: "Models" }));
    // A box that turns half a circle about y over its 2 s "Spin" clip.
    const { json, bin } = boxModel();
    writeFileSync(join(dir, "assets", "spinner.glb"), glb(json, bin));
    const mesh = (extra: object) => ({ model: "assets/spinner.glb", turn: { y: 180 }, ...extra });
    writeFileSync(
      join(dir, "scenes", "main.scene.json"),
      JSON.stringify({
        world: { dimensions: 3 },
        environment: { sky: "#87b5ff" },
        entities: [
          { id: "floor", components: { transform: { x: 0, y: -0.5, z: 0 }, body: { width: 20, height: 1, depth: 20 }, mesh: { color: "#6f9a52" } } },
          { id: "hero", components: { transform: { x: -1.5, y: 0.9, z: 0 }, body: { type: "dynamic", width: 0.6, height: 1.8, shape: "capsule" }, character: {}, mesh: mesh({ animations: { idle: "Spin", run: "Spin" } }) } },
          { id: "spinner", components: { transform: { x: 1.5, y: 1, z: 0 }, mesh: mesh({ width: 2, height: 2, animation: "Spin" }) } },
          { id: "sun", components: { transform: { x: 5, y: 10, z: 5 }, light: { type: "directional", intensity: 2.5 } } },
          { id: "sky", components: { transform: { x: 0, y: 5, z: 0 }, light: { type: "hemisphere", intensity: 1 } } },
          { id: "eye", components: { transform: { x: 0, y: 3, z: 7 }, camera3d: { mode: "fixed", lookAt: { x: 0, y: 1, z: 0 } } } },
        ],
      }),
    );
    const checked = ludra("check", dir);
    assert.equal(checked.code, 0, checked.out);
    assert.match(checked.out, /no problems/);
    assert.equal(ludra("play", dir, "--duration", "0.5s").code, 0, "a model never changes the simulation");
  });

  test("screenshots draw glTF models and pose them by simulation time", { skip: findBrowser() ? false : "no Chrome, Edge or Chromium installed" }, () => {
    const dir = join(workDir, "models");
    const first = ludra("play", dir, "--duration", "1s", "--screenshot", "0.5s,1s", "--out", "shots", "--json");
    assert.equal(first.code, 0, first.out);
    const [early, late] = ["t-0.50s.png", "t-1.00s.png"].map((name) => readFileSync(join(dir, "shots", name)));
    assert.equal(early!.subarray(1, 4).toString(), "PNG");
    assert.ok(early!.length > 20000, `a real 3D frame, not a blank one (${early!.length} bytes)`);
    assert.notDeepEqual(early, late, "the Spin clip turned the models between 0.5s and 1s");

    // Without the models the same frame is plain shapes: the models are really drawn.
    const scenePath = join(dir, "scenes", "main.scene.json");
    const scene = JSON.parse(readFileSync(scenePath, "utf8"));
    for (const e of scene.entities) if (e.components.mesh?.model) e.components.mesh = { color: "#ff7a59" };
    writeFileSync(scenePath, JSON.stringify(scene));
    const shapes = ludra("play", dir, "--duration", "1s", "--screenshot", "0.5s", "--out", "shots-shapes", "--json");
    assert.equal(shapes.code, 0, shapes.out);
    assert.notDeepEqual(readFileSync(join(dir, "shots-shapes", "t-0.50s.png")), early, "the models replace the plain shapes");
  });

  test("screenshots of a rapier scene load Rapier in the browser, with and without --debug", { skip: findBrowser() ? false : "no Chrome, Edge or Chromium installed" }, () => {
    const dir = join(workDir, "tumble");
    const normal = ludra("play", dir, "--duration", "1s", "--screenshot", "1s", "--out", "shots", "--json");
    assert.equal(normal.code, 0, normal.out);
    const debug = ludra("play", dir, "--duration", "1s", "--screenshot", "1s", "--out", "shots-debug", "--debug", "--json");
    assert.equal(debug.code, 0, debug.out);
    const [plain, overlay] = [join(dir, "shots", "t-1.00s.png"), join(dir, "shots-debug", "t-1.00s.png")].map((p) => readFileSync(p));
    assert.equal(plain!.subarray(1, 4).toString(), "PNG");
    assert.notDeepEqual(plain, overlay, "the debug view draws over the frame");
  });
});
