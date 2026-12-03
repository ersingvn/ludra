import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { InputScript, parseAssertion, runTest, ScriptError, simulate, World, type EntityDef, type Script, type SceneDef } from "../src/index.ts";

const ground: EntityDef = {
  id: "ground",
  components: { transform: { x: 480, y: 520 }, body: { type: "static", width: 960, height: 40 } },
};
const player: EntityDef = {
  id: "player",
  components: { transform: { x: 100, y: 482 }, body: { type: "dynamic", width: 20, height: 36 }, platformer: {} },
};

function scripted(id: string, src: string, extra: EntityDef["components"] = {}, params?: Record<string, unknown>): EntityDef {
  return { id, components: { transform: { x: 400, y: 487 }, script: { src, ...(params ? { params } : {}) }, ...extra } };
}

function run(scene: SceneDef, scripts: Record<string, Script>, inputs = "", seconds = 1): World {
  const world = new World(scene, { scripts });
  simulate(world, InputScript.parse(inputs), Math.round(seconds * 60));
  return world;
}

const chase: Script = {
  update({ self, world, params }) {
    const target = world.player();
    if (target) self.vx = Math.sign(target.x - self.x) * (params.speed as number);
  },
};

describe("script hooks", () => {
  test("update runs every frame and can steer a body", () => {
    const enemy = scripted("enemy", "chase.ts", { body: { type: "kinematic", width: 20, height: 20, sensor: true } }, { speed: 60 });
    const world = run({ entities: [ground, player, enemy] }, { "chase.ts": chase });
    assert.ok(Math.abs(world.get("enemy")!.transform.x - (400 - 60)) < 2, "moved toward the player at 60px/s for 1s");
  });

  test("start runs once and state persists into snapshots", () => {
    const counter: Script = {
      start: ({ self }) => {
        self.state.starts = ((self.state.starts as number) ?? 0) + 1;
        self.state.ticks = 0;
      },
      update: ({ self }) => {
        self.state.ticks = (self.state.ticks as number) + 1;
      },
    };
    const world = run({ entities: [scripted("counter", "counter.ts")] }, { "counter.ts": counter }, "", 0.5);
    assert.deepEqual(world.snapshot().entities.counter!.state, { starts: 1, ticks: 30 });
  });

  test("touch fires once when touching starts, including solids", () => {
    const door: Script = {
      touch: ({ self, world }, other) => {
        if (other.id === "player") {
          self.state.bumps = ((self.state.bumps as number) ?? 0) + 1;
          world.destroy(self);
        }
      },
    };
    const doorEntity = scripted("door", "door.ts", { body: { type: "static", width: 20, height: 80 } });
    doorEntity.components.transform = { x: 200, y: 460 };
    const world = run({ entities: [ground, player, doorEntity] }, { "door.ts": door }, "right:1s");
    assert.equal(world.get("door"), undefined, "the door opened when the player walked into it");
    assert.ok(world.get("player")!.transform.x > 250, "and the player walked through");
  });

  test("input is available to scripts, and spawned entities run their own scripts", () => {
    const gun: Script = {
      update({ self, world, input }) {
        if (input.pressed("action")) {
          world.spawn({
            components: {
              transform: { x: self.x, y: self.y },
              body: { type: "kinematic", width: 6, height: 6, sensor: true, vx: 300 },
              script: { src: "bullet.ts" },
            },
          });
          world.emit("shoot");
        }
      },
    };
    const bullet: Script = {
      update({ self, world }) {
        if (self.x > 600) world.destroy(self);
      },
    };
    const world = run({ entities: [ground, scripted("gun", "gun.ts")] }, { "gun.ts": gun, "bullet.ts": bullet }, "action, wait:0.1s, action, wait:2s", 3);
    assert.equal(world.events.filter((e) => e.type === "custom" && e.name === "shoot").length, 2);
    assert.equal(
      world.entities.filter((e) => e.id.startsWith("gun-")).length,
      0,
      "bullets were spawned with generated ids and destroyed themselves past x=600",
    );
  });

  test("win() completes the level and freezes the world", () => {
    const timer: Script = {
      update({ world }) {
        if (world.time >= 0.5) world.win();
      },
    };
    const world = run({ entities: [scripted("timer", "timer.ts")] }, { "timer.ts": timer }, "", 2);
    assert.equal(world.won, true);
    assert.equal(world.events.find((e) => e.type === "win")?.time, 0.5);
  });

  test("random() is deterministic per seed", () => {
    const roll: Script = {
      start: ({ self, world }) => {
        self.state.rolls = [world.random(), world.random()];
      },
    };
    const rolls = (seed: number) =>
      run({ world: { seed }, entities: [scripted("dice", "dice.ts")] }, { "dice.ts": roll }, "", 0.1).snapshot().entities.dice!.state!.rolls;
    assert.deepEqual(rolls(7), rolls(7));
    assert.notDeepEqual(rolls(7), rolls(8));
  });

  test("world.math: deterministic trigonometry for game logic (v1.0)", () => {
    const aim: Script = {
      start: ({ self, world }) => {
        const m = world.math;
        self.state.angle = m.atan2(1, 1);
        self.state.dir = [m.cos(Math.PI / 3), m.sin(Math.PI / 6)];
      },
    };
    const state = run({ entities: [scripted("turret", "aim.ts")] }, { "aim.ts": aim }, "", 0.1).snapshot().entities.turret!.state!;
    assert.ok(Math.abs((state.angle as number) - Math.PI / 4) < 1e-15);
    for (const v of state.dir as number[]) assert.ok(Math.abs(v - 0.5) < 1e-15);
  });
});

describe("script errors", () => {
  test("a throwing hook reports the file, entity, hook and frame", () => {
    const broken: Script = {
      update: ({ world }) => {
        if (world.frame === 3) throw new Error("boom");
      },
    };
    assert.throws(
      () => run({ entities: [scripted("bad", "broken.ts")] }, { "broken.ts": broken }),
      (err: Error) => err instanceof ScriptError && /broken\.ts \(update on entity "bad", frame 3\): boom/.test(err.message),
    );
  });

  test("misusing the API explains the fix", () => {
    const badSpawn: Script = { start: ({ world }) => void world.spawn({ components: { body: { width: 10 } } }) };
    assert.throws(
      () => run({ entities: [scripted("spawner", "spawn.ts")] }, { "spawn.ts": badSpawn }),
      (err: Error) => /invalid entity/.test(err.message) && /height is required/.test(err.message) && /requires a "transform"/.test(err.message),
    );
    const badEmit: Script = { start: ({ world }) => world.emit("jump") };
    assert.throws(() => run({ entities: [scripted("e", "emit.ts")] }, { "emit.ts": badEmit }), /built-in event/);
  });

  test("an entity whose script is not loaded fails at construction", () => {
    assert.throws(() => new World({ entities: [scripted("x", "missing.ts")] }), /missing\.ts .*not loaded/);
  });
});

describe("assertions on scripts", () => {
  test("state, strings and custom events can be asserted", () => {
    const boss: Script = {
      update({ self, world }) {
        self.state.phase = world.time < 1 ? "calm" : "angry";
        if (world.frame % 30 === 0) world.emit("roar");
      },
    };
    const result = runTest(
      { entities: [scripted("boss", "boss.ts")] },
      { name: "boss", duration: "2s", assert: ['boss.state.phase == "calm" at 0.5s', 'boss.state.phase == "angry"', "events.roar == 4", "boss.state.hp == 3"] },
      { scripts: { "boss.ts": boss } },
    );
    assert.deepEqual(
      result.results.map((r) => r.pass),
      [true, true, true, false],
    );
    assert.match(result.results[3]!.message, /not set/);
    assert.deepEqual(parseAssertion("door.state.open == true").subject, { kind: "state", id: "door", key: "open" });
  });

  test("a script error fails the test with its message instead of crashing", () => {
    const broken: Script = {
      update: () => {
        throw new Error("nope");
      },
    };
    const result = runTest({ entities: [scripted("bad", "b.ts")] }, { name: "t", assert: ["score == 0"] }, { scripts: { "b.ts": broken } });
    assert.equal(result.pass, false);
    assert.match(result.error ?? "", /b\.ts \(update on entity "bad", frame 1\): nope/);
  });
});

describe("ctx.events", () => {
  test("an update sees each event once, with its details, and save/restore keeps the place", () => {
    const seen: string[] = [];
    const log: Script = {
      update({ events, world }) {
        for (const e of events) if (e.name === "bump" || e.name === "ping") seen.push(`${world.frame}:${e.name}:${e.entity}:${JSON.stringify(e.data)}`);
      },
    };
    const pinger: Script = {
      update({ world }) {
        if (world.frame === 3) world.emit("ping", { n: 1 });
      },
    };
    const cell = 40;
    const scene: SceneDef = {
      world: { width: 400, height: 400, gravity: 0 },
      grid: { cell },
      entities: [
        // The pinger runs after the logger, so its event reaches the logger's next update.
        { id: "log", components: { transform: { x: 0, y: 0 }, script: { src: "log.ts" } } },
        { id: "pinger", components: { transform: { x: 0, y: 0 }, script: { src: "ping.ts" } } },
        { id: "p", components: { transform: { x: 20, y: 20 }, sprite: { width: 30, height: 30 }, gridMove: { player: true } } },
        { id: "rock", components: { transform: { x: 60, y: 20 }, sprite: { width: 30, height: 30 }, gridMove: {} } },
      ],
    };
    const world = new World(scene, { scripts: { "log.ts": log, "ping.ts": pinger } });
    const inputs = InputScript.parse("wait:1f, right:1f, wait:10f");
    for (let f = 0; f < 3; f++) world.step(inputs.at(f));
    const saved = world.save();
    for (let f = 3; f < 10; f++) world.step(inputs.at(f));
    assert.deepEqual(seen, ['2:bump:p:{"other":"rock"}', '4:ping:pinger:{"n":1}'], "the bump the same frame (grid runs before scripts), the ping on the next update");
    const first = [...seen];
    seen.length = 0;
    world.restore(saved);
    for (let f = 3; f < 10; f++) world.step(inputs.at(f));
    assert.deepEqual(seen, first.slice(1), "after restore: the same events, none twice");
  });

  test("changing an event's data changes nothing", () => {
    const mutate: Script = {
      update({ events }) {
        for (const e of events) if (e.name === "ping") (e.data as { n: number }).n = 99;
      },
    };
    const ping: Script = {
      update({ world }) {
        if (world.frame === 1) world.emit("ping", { n: 1 });
      },
    };
    const world = run({ entities: [scripted("ping", "ping.ts"), scripted("m", "m.ts")] }, { "ping.ts": ping, "m.ts": mutate }, "", 0.1);
    const event = world.events.find((e) => e.type === "custom") as { data: { n: number } };
    assert.equal(event.data.n, 1);
  });
});

describe("component views (v1.0 fix E)", () => {
  test("team, gridMove, melee phase, clickable.enabled and grid x/y are there for scripts", () => {
    const seen: Record<string, unknown> = {};
    const probe: Script = {
      update({ self, world }) {
        const gem = world.get("gem")!;
        if (world.frame === 1) {
          seen.team = world.get("brute")!.team;
          seen.noTeam = gem.team;
          seen.kind = gem.gridMove!.kind;
          seen.cell = [gem.gridMove!.col, gem.gridMove!.row];
          gem.gridMove!.kind = "star";
          world.get("button")!.clickable!.enabled = false;
          seen.grid = [world.grid!.x, world.grid!.y];
          assert.throws(() => (gem.gridMove!.ai = "fly" as "chase"), /gridMove.ai must be/);
          assert.throws(() => ((gem.gridMove as { col: number }).col = 3), /can't be changed/);
        }
        const phase = world.get("brute")!.melee!.phase;
        if (phase === "windup") seen.windup = true;
        void self;
      },
    };
    const scene: SceneDef = {
      world: { width: 400, height: 400, gravity: 0 },
      grid: { cell: 40, x: 20, y: 10 },
      entities: [
        { id: "probe", components: { transform: { x: 0, y: 0 }, script: { src: "probe.ts" } } },
        { id: "gem", components: { transform: { x: 40, y: 30 }, sprite: { width: 30, height: 30 }, gridMove: { kind: "red" } } },
        { id: "button", components: { transform: { x: 300, y: 300 }, sprite: { width: 40, height: 40 }, clickable: {} } },
        { id: "hero", components: { transform: { x: 200, y: 200 }, body: { type: "kinematic", width: 20, height: 20 }, topdown: {}, health: { max: 9 } } },
        { id: "brute", components: { transform: { x: 172, y: 200 }, body: { type: "kinematic", width: 20, height: 20 }, health: { max: 3, team: "enemy" }, melee: { windup: 0.3 } } },
      ],
    };
    const world = new World(scene, { scripts: { "probe.ts": probe } });
    simulate(world, InputScript.parse("wait:2f, click:300,300"), 40);
    assert.equal(seen.team, "enemy");
    assert.equal(seen.noTeam, undefined);
    assert.equal(seen.kind, "red");
    assert.deepEqual(seen.cell, [0, 0]);
    assert.equal(world.get("gem")!.gridMove!.kind, "star");
    assert.deepEqual(seen.grid, [20, 10]);
    assert.equal(world.events.filter((e) => e.type === "click").length, 0, "a disabled clickable ignores the click");
    assert.equal(seen.windup, true, "the brute's wind-up is readable");
  });

  test("flight: now is readable, tuning writable, the rest refused", () => {
    const seen: number[] = [];
    const pilot: Script = {
      update({ self }) {
        seen.push(self.flight!.now);
        self.flight!.maxSpeed = 30;
        assert.throws(() => ((self.flight as { now: number }).now = 5), /can't be changed/);
      },
    };
    const world = new World(
      { world: { gravity: 0 }, entities: [{ id: "p", components: { transform: { x: 0, y: 0 }, body: { type: "dynamic", width: 2, height: 1 }, flight: { speed: 20 }, script: { src: "pilot.ts" } } }] },
      { scripts: { "pilot.ts": pilot } },
    );
    world.step(new Set());
    assert.deepEqual(seen, [20]);
    assert.equal(world.get("p")!.flight!.maxSpeed, 30);
  });
});

describe("unset assertions", () => {
  test("flags.x == null and <id>.state.<key> == null say whether it is set at all", () => {
    const setter: Script = { update: ({ world, self }) => void (world.frame === 2 && ((world.flags.oil = false), (self.state.lit = 0))) };
    const scene: SceneDef = { entities: [scripted("lamp", "lamp.ts")] };
    const check = (inputs: string, asserts: string[]) => runTest(scene, { name: "t", duration: "0.1s", inputs, assert: asserts }, { scripts: { "lamp.ts": setter } });
    const result = check("", ["flags.oil != null", "lamp.state.lit != null", "flags.never == null", "lamp.state.never == null", "flags.oil == false"]);
    assert.ok(result.pass, JSON.stringify(result.results));
    const early = runTest(scene, { name: "t", duration: "1f", assert: ["flags.oil == null", "lamp.state.lit == null"] }, { scripts: { "lamp.ts": setter } });
    assert.ok(early.pass, JSON.stringify(early.results));
    assert.throws(() => parseAssertion("score == null"), /only flags/);
    assert.throws(() => parseAssertion("flags.oil > null"), /== or !=/);
  });
});

