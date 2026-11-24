import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { InputScript, InputScriptError, inputKey, Recorder, replayScene, simulate, World, withPointer, type EntityDef, type SceneDef, type Take } from "../src/index.ts";

const box = (id: string, x: number, y: number, size = 40, extra: Record<string, Record<string, unknown>> = {}): EntityDef => ({
  id,
  components: { transform: { x, y }, body: { type: "static", width: size, height: size, sensor: true }, ...extra },
});

const SCENE: SceneDef = { entities: [box("wall", 480, 270, 400), box("coin", 300, 200, 20)] };

function frames(text: string) {
  const script = InputScript.parse(text);
  return Array.from({ length: script.totalFrames }, (_, f) => script.at(f).pointer);
}

describe("pointer input scripts", () => {
  it("click presses for one frame and lets go on the next", () => {
    assert.deepEqual(frames("click:100,200"), [
      { x: 100, y: 200, down: true },
      { x: 100, y: 200, down: false },
    ]);
  });

  it("press holds until release, and the place carries through waits", () => {
    const f = frames("press:10,20, wait:2f, move:30,40, release");
    assert.deepEqual(f, [
      { x: 10, y: 20, down: true },
      { x: 10, y: 20, down: true },
      { x: 10, y: 20, down: true },
      { x: 30, y: 40, down: true },
      { x: 30, y: 40, down: false },
    ]);
  });

  it("drag presses, moves in a straight line over its time, and lets go", () => {
    const f = frames("drag:0,0>100,50:4f");
    assert.equal(f.length, 6);
    assert.deepEqual(f[0], { x: 0, y: 0, down: true });
    assert.deepEqual(f[2], { x: 50, y: 25, down: true });
    assert.deepEqual(f[4], { x: 100, y: 50, down: true });
    assert.deepEqual(f[5], { x: 100, y: 50, down: false });
  });

  it("screen: places are on the screen, x,y@sx,sy gives both, and actions go in front", () => {
    assert.deepEqual(frames("click:screen:5,6")[0], { sx: 5, sy: 6, down: true });
    assert.deepEqual(frames("move:1.5,2@3,-4")[0], { x: 1.5, y: 2, sx: 3, sy: -4, down: false });
    const script = InputScript.parse("right+press:1,2:3f");
    assert.equal(script.totalFrames, 3);
    assert.ok(script.at(1).has("right"));
    assert.deepEqual(script.at(1).pointer, { x: 1, y: 2, down: true });
  });

  it("explains mistakes", () => {
    assert.throws(() => InputScript.parse("click"), InputScriptError);
    assert.throws(() => InputScript.parse("drag:1,2"), /x1,y1>x2,y2/);
    assert.throws(() => InputScript.parse("click:1,2,3"), /not a place/);
    assert.throws(() => InputScript.parse("press+right:1,2"), /must come last/);
  });

  it("leaves scripts without the pointer as they were", () => {
    const script = InputScript.parse("right:2f, jump");
    assert.equal(script.usesPointer, false);
    assert.equal(script.at(0).pointer, undefined);
    assert.ok(script.at(0).has("right"));
  });
});

describe("world.pointer", () => {
  it("knows where it is, when it went down and up, and what it's over", () => {
    const world = new World(SCENE);
    assert.equal(world.pointer.present, false);
    const script = InputScript.parse("move:300,200, press:300,200, release");
    world.step(script.at(0));
    assert.equal(world.pointer.over, "coin");
    assert.equal(world.pointer.down, false);
    world.step(script.at(1));
    assert.equal(world.pointer.pressed, true);
    world.step(script.at(2));
    assert.equal(world.pointer.released, true);
    assert.equal(world.pointer.down, false);
    // No pointer in the input: it stays where it was.
    world.step(new Set());
    assert.equal(world.pointer.x, 300);
    assert.equal(world.pointer.released, false);
    assert.deepEqual(world.snapshot().pointer, { x: 300, y: 200, down: false, over: "coin" });
  });

  it("turns screen points into world points through the camera", () => {
    const scene: SceneDef = {
      world: { width: 3000, height: 540 },
      entities: [
        { id: "hero", components: { transform: { x: 1500, y: 270 }, body: { type: "dynamic", width: 20, height: 20 }, topdown: {}, camera: {} } },
      ],
    };
    const world = new World(scene);
    world.step(InputScript.parse("move:screen:480,270").at(0));
    assert.equal(world.pointer.x, 1500);
    assert.equal(world.pointer.sx, 480);
    world.step(InputScript.parse("move:1000,100").at(0));
    assert.equal(world.pointer.sx, 1000 - (1500 - 480));
  });

  it("scripts read it, and over is the entity", () => {
    let seen: unknown;
    const scene: SceneDef = { entities: [box("coin", 300, 200, 20, { script: { src: "watch.ts" } })] };
    const world = new World(scene, {
      scripts: new Map([["watch.ts", { update: ({ world }) => (seen = world.pointer.pressed ? world.pointer.over?.id : seen) }]]),
    });
    simulate(world, InputScript.parse("click:300,200"), 3);
    assert.equal(seen, "coin");
  });

  it("comes back bit for bit through save and restore", () => {
    const world = new World(SCENE);
    const script = InputScript.parse("press:300,200, wait:2f, drag:300,200>500,300:10f");
    for (let f = 0; f < 3; f++) world.step(script.at(f));
    const saved = world.save();
    const go = () => {
      for (let f = 3; f < script.totalFrames; f++) world.step(script.at(f));
      return JSON.stringify(world.snapshot());
    };
    const first = go();
    world.restore(saved);
    assert.equal(go(), first);
  });

  it("is kept by recordings and hot reload, frame for frame", () => {
    const takes = new Map<number, Take>();
    const r = new Recorder({ session: "s", game: "g", entry: "main", version: () => "v", now: () => "t", save: (_, i, take) => takes.set(i, structuredClone(take)) });
    const world = new World(SCENE);
    r.begin(world, undefined);
    const played = [
      withPointer([], { x: 10, y: 10, sx: 10, sy: 10, down: false }),
      withPointer(["right"], { x: 10, y: 10, sx: 10, sy: 10, down: false }),
      withPointer(["right"], { x: 300.25, y: 200, sx: 300.25, sy: 200, down: true }),
      withPointer([], { x: 300.25, y: 200, sx: 300.25, sy: 200, down: true }),
      withPointer([], { x: 301, y: 201, sx: 301, sy: 201, down: false }),
      new Set<never>(),
    ];
    const keys: string[] = [];
    for (const input of played) {
      world.step(input);
      r.step(world, input);
      keys.push(inputKey(input));
    }
    r.flush();
    const take = takes.get(0)!;
    assert.match(take.inputs, /press:300\.25,200@300\.25,200/);
    const again = new World(SCENE);
    simulate(again, InputScript.parse(take.inputs), played.length);
    assert.deepEqual(again.snapshot(), world.snapshot());
    const replayed = replayScene(SCENE, keys);
    assert.deepEqual(replayed.world.snapshot(), world.snapshot());
  });
});
