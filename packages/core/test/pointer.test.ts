import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { InputScript, InputScriptError, inputKey, Recorder, replayScene, simulate, World, withPointer, type EntityDef, type SceneDef, type Script, type Take } from "../src/index.ts";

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

describe("clickable, selection and ui", () => {
  const unit = (id: string, x: number, y: number): EntityDef => ({ id, components: { transform: { x, y }, sprite: { width: 20, height: 20 }, clickable: { select: true } } });
  const RTS: SceneDef = {
    entities: [
      unit("a", 100, 100),
      unit("b", 140, 100),
      unit("c", 400, 400),
      { id: "end", components: { ui: { type: "button", anchor: "bottom-right", x: -10, y: -10, width: 100, height: 40, text: "End {selected}", emit: "endTurn" } } },
      { id: "hp", components: { transform: { x: 0, y: 0 }, ui: { type: "bar", value: "state.hp", max: 10 } } },
    ],
  };
  const run = (inputs: string, scene = RTS) => {
    const world = new World(scene);
    const script = InputScript.parse(inputs);
    simulate(world, script, script.totalFrames + 1);
    return world;
  };
  const count = (world: World, type: string) => world.events.filter((e) => (e.type === "custom" ? e.name : e.type) === type).length;

  it("a click selects one, a box selects all inside, a click on the ground commands them", () => {
    assert.deepEqual(run("click:100,100").interaction.selected, ["a"]);
    const boxed = run("drag:80,80>160,120:0.2s");
    assert.deepEqual(boxed.interaction.selected, ["a", "b"]);
    assert.deepEqual(boxed.snapshot().selected, ["a", "b"]);
    const commanded = run("drag:80,80>160,120:0.2s, click:600,300");
    assert.equal(count(commanded, "command"), 1);
    assert.deepEqual(commanded.interaction.selected, ["a", "b"], "a command keeps the selection");
  });

  it("a click on the very first frame lands on what start hooks placed", () => {
    const deal: Script = { start: ({ self }) => void ((self.x = 100), (self.y = 100)) };
    const world = new World({ entities: [{ id: "b", components: { transform: { x: 500, y: 500 }, sprite: { width: 40, height: 40 }, clickable: {}, script: { src: "deal.ts" } } }] }, { scripts: { "deal.ts": deal } });
    const script = InputScript.parse("click:100,100");
    simulate(world, script, script.totalFrames + 2);
    assert.equal(world.events.filter((e) => e.type === "click").length, 1);
  });

  it("units see the command in ctx.events (ids and where), and dead units leave the selection", () => {
    const orders: string[] = [];
    const unit: Script = {
      update({ self, events, world }) {
        if (self.state.kill && world.get("b")) world.destroy("b");
        for (const e of events) {
          if (e.name !== "command") continue;
          const ids = (e.data as { ids: string[] }).ids;
          if (ids.includes(self.id)) orders.push(`${self.id}>${e.x},${e.y}`);
          if (self.id === "a") self.state.kill = true;
        }
      },
    };
    const units = RTS.entities.map((e) => (e.id === "a" || e.id === "b" ? { ...e, components: { ...e.components, script: { src: "unit.ts" } } } : e));
    const world = new World({ ...RTS, entities: units }, { scripts: { "unit.ts": unit } });
    const script = InputScript.parse("drag:80,80>160,120:0.2s, click:600,300");
    simulate(world, script, script.totalFrames + 2);
    assert.deepEqual(orders, ["a>600,300", "b>600,300"]);
    assert.deepEqual(world.interaction.selected, ["a"]);
    assert.deepEqual(world.snapshot().selected, ["a"]);
  });

  it("buttons are hit on the screen, fire click and their emit, and fill their text", () => {
    const world = run("click:screen:900,510");
    assert.equal(count(world, "click"), 1);
    assert.equal(count(world, "endTurn"), 1);
    assert.equal(world.uiText(world.get("end")!), "End 0");
    world.get("hp")!.state.hp = 4;
    assert.equal(world.uiValue(world.get("hp")!), 4);
  });

  it("hover fires once as the pointer comes over", () => {
    assert.equal(count(run("move:100,100, wait:3f, move:101,100, move:300,300, move:100,100"), "hover"), 2);
  });

  it("shuffles with the seed, the same every run, and piles come back through save and restore", () => {
    const deck = (seed: number): SceneDef => ({
      world: { seed },
      entities: [
        { id: "d", components: { transform: { x: 0, y: 0 }, pile: { name: "draw", shuffle: true } } },
        ...Array.from({ length: 8 }, (_, i): EntityDef => ({ id: `k${i}`, components: { transform: { x: 0, y: 0 }, card: { face: String(i), pile: "draw" } } })),
      ],
    });
    const order = (seed: number) => new World(deck(seed)).interaction.piles.draw!.join();
    assert.equal(order(3), order(3));
    assert.notEqual(order(3), order(4));
    const world = new World(deck(3));
    const saved = world.save();
    const before = JSON.stringify(world.snapshot());
    world.interaction.piles.draw!.pop();
    world.restore(saved);
    assert.equal(JSON.stringify(world.snapshot()), before);
  });

  it("scripts deal, turn cards over and change ui; draw hooks can't", () => {
    const scene: SceneDef = {
      entities: [
        { id: "rules", components: { transform: { x: 0, y: 0 }, script: { src: "rules.ts" } } },
        { id: "label", components: { ui: { type: "text", text: "hi" } } },
        ...Array.from({ length: 4 }, (_, i): EntityDef => ({ id: `k${i}`, components: { transform: { x: 0, y: 0 }, card: { face: String(i), pile: "draw", up: false } } })),
      ],
    };
    const world = new World(scene, {
      scripts: new Map([
        [
          "rules.ts",
          {
            start: ({ world }) => {
              const hand = world.deck("draw").draw("hand", 2);
              hand[0]!.card!.up = true;
              world.get("label")!.ui!.text = `drew ${hand.map((c) => c.id).join(" ")}`;
            },
          },
        ],
      ]),
    });
    world.step(new Set());
    assert.deepEqual(world.interaction.piles.hand, ["k3", "k2"]);
    assert.equal(world.get("k3")!.card!.up, true);
    assert.equal(world.uiText(world.get("label")!), "drew k3 k2");
    assert.equal(world.events.filter((e) => e.type === "deal").length, 2);
  });
});

describe("look input (for part C's mouse look)", () => {
  it("turns by dx,dy degrees over the segment, exactly, with actions and a pointer alongside", async () => {
    const { lookOf } = await import("../src/index.ts");
    const script = InputScript.parse("look:90,-30:3f, up+look:1.5,0, press:10,20:1f&look:2,3:1f");
    const looks = Array.from({ length: script.totalFrames }, (_, f) => lookOf(script.at(f)));
    assert.equal(script.totalFrames, 5);
    assert.equal(looks.slice(0, 3).reduce((s, l) => s + l!.dx, 0), 90);
    assert.deepEqual(looks[3], { dx: 1.5, dy: 0 });
    assert.ok(script.at(3).has("up"));
    assert.deepEqual(looks[4], { dx: 2, dy: 3 });
    assert.deepEqual(script.at(4).pointer, { x: 10, y: 20, down: true });
    assert.throws(() => InputScript.parse("look"), /how far to turn/);
    assert.throws(() => InputScript.parse("press:1,2:2f&look:1,1:1f"), /different times/);
  });

  it("is kept by recordings and hot reload", async () => {
    const { lookOf, withInput } = await import("../src/index.ts");
    const takes = new Map<number, Take>();
    const r = new Recorder({ session: "s", game: "g", entry: "main", version: () => "v", now: () => "t", save: (_, i, take) => takes.set(i, structuredClone(take)) });
    const world = new World(SCENE);
    r.begin(world, undefined);
    const played = [withInput([], { look: { dx: 0.1, dy: 0.2 } }), withInput(["up"], { look: { dx: 0.1, dy: 0.2 } }), withInput([], { pointer: { x: 5, y: 5, down: true }, look: { dx: -1 / 3, dy: 0 } }), new Set<never>()];
    for (const input of played) {
      world.step(input);
      r.step(world, input);
    }
    r.flush();
    const script = InputScript.parse(takes.get(0)!.inputs);
    assert.deepEqual(Array.from({ length: played.length }, (_, f) => lookOf(script.at(f))), played.map((p) => lookOf(p)));
    assert.deepEqual(script.at(2).pointer, { x: 5, y: 5, down: true });
    const keys = played.map((p) => inputKey(p));
    assert.deepEqual(JSON.parse(keys[2]!.slice(1)).look, { dx: -1 / 3, dy: 0 }, "hot reload keys keep the look");
    assert.equal(replayScene(SCENE, keys).result, "kept");
  });
});

describe("buttons after the game ends (v1.0)", () => {
  const ENDED: SceneDef = {
    entities: [
      { id: "card", components: { transform: { x: 100, y: 100 }, sprite: { width: 40, height: 60 }, clickable: { drag: true } } },
      { id: "again", components: { ui: { type: "button", anchor: "center", width: 160, height: 40, text: "Play again", goto: "scenes/duel.scene.json" } } },
      { id: "quiet", components: { ui: { type: "button", anchor: "top-left", x: 10, y: 10, width: 100, height: 40, text: "Stats", emit: "stats" } } },
    ],
  };
  const lost = (inputs: string) => {
    const world = new World(ENDED);
    world.step(InputScript.parse("").at(0));
    (world as unknown as { lost: boolean }).lost = true;
    const script = InputScript.parse(inputs);
    for (let f = 0; f < script.totalFrames + 1; f++) world.step(script.at(f));
    return world;
  };

  it("a button still clicks once the game is lost, and its goto moves on", () => {
    const world = lost("click:screen:480,270");
    assert.equal(world.exit, "scenes/duel.scene.json");
    assert.equal(world.events.filter((e) => e.type === "click").length, 1);
    assert.equal(lost("click:screen:40,30").events.filter((e) => e.type === "custom").length, 1);
  });

  it("nothing else answers: no drags, no clicks on the world", () => {
    const world = lost("drag:100,100>300,300:0.2s");
    assert.deepEqual([world.get("card")!.transform.x, world.get("card")!.transform.y], [100, 100]);
    assert.equal(world.events.filter((e) => e.type === "drag" || e.type === "drop").length, 0);
  });
});

describe("drop hook (v1.0)", () => {
  const rules = {
    drop({ self, world }, where) {
      self.state.landed = `${where.on?.id ?? "nothing"} ${where.pile ?? "-"} from ${where.from ?? "-"}`;
      if (where.pile === "table" && self.card!.rank > 5) world.deck(where.from!).put(self);
    },
  } satisfies import("../src/index.ts").Script;
  const scene: SceneDef = {
    entities: [
      { id: "hand", components: { transform: { x: 100, y: 400 }, pile: { name: "hand", dx: 80 } } },
      { id: "table", components: { transform: { x: 500, y: 150 }, pile: { name: "table", drop: true } } },
      { id: "low", components: { transform: { x: 0, y: 0 }, card: { face: "3", rank: 3, pile: "hand" }, clickable: { drag: true }, script: { src: "card.ts" } } },
      { id: "high", components: { transform: { x: 0, y: 0 }, card: { face: "9", rank: 9, pile: "hand" }, clickable: { drag: true }, script: { src: "card.ts" } } },
    ],
  };
  const play = (card: string) => {
    const world = new World(scene, { scripts: new Map([["card.ts", rules]]) });
    world.step(new Set());
    const { x, y } = world.get(card)!.transform;
    const script = InputScript.parse(`drag:${x},${y}>500,150:0.2s`);
    for (let f = 0; f < script.totalFrames + 1; f++) world.step(script.at(f));
    return world;
  };

  it("runs on the dropped card with what it landed on; the script can refuse the move", () => {
    const low = play("low");
    assert.deepEqual(low.interaction.piles.table, ["low"]);
    assert.equal(low.get("low")!.state.landed, "table table from hand");
    const high = play("high");
    assert.deepEqual(high.interaction.piles.table, []);
    assert.ok(high.interaction.piles.hand!.includes("high"));
  });
});
