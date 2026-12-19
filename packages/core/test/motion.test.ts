import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { evaluateAssertion, InputScript, parseAssertion, simulate, validateScene, World, type SceneDef, type Script } from "../src/index.ts";
import { solveRace } from "../src/race.ts";
import { gateIndices, pathShape, pointAlong } from "../src/track.ts";

const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));

function scene(raw: unknown): SceneDef {
  const { scene, diagnostics } = validateScene(raw);
  assert.ok(scene, JSON.stringify(diagnostics.filter((d) => d.severity === "error"), null, 2));
  return scene;
}

function run(s: SceneDef, inputs = "", seconds = 1): World {
  const w = new World(s);
  simulate(w, InputScript.parse(inputs), Math.round(seconds * 60));
  return w;
}

const events = (w: World, type: string) => w.events.filter((e) => e.type === type);

/** An open floor with one car, for driving feel. */
function lot(vehicle: Record<string, unknown> = {}, extra: Record<string, unknown>[] = []): SceneDef {
  return scene({
    world: { width: 4000, height: 4000, gravity: 0 },
    entities: [{ id: "car", components: { transform: { x: 2000, y: 2000 }, body: { type: "dynamic", width: 28, height: 28 }, vehicle } }, ...extra],
  });
}

describe("vehicle (2D)", () => {
  test("gas speeds it up to its top speed, facing right at rotation 0", () => {
    const w = run(lot(), "up:4s", 4);
    const car = w.get("car")!;
    assert.ok(Math.abs(car.vehicle!.speed - 420) < 1e-9, `speed ${car.vehicle!.speed}`);
    assert.ok(car.transform.x > 2900, `x ${car.transform.x}`);
    assert.ok(Math.abs(car.transform.y - 2000) < 1e-9);
  });

  test("it doesn't fall in a world with gravity, and stands still without gas", () => {
    const w = new World(scene({ world: { gravity: 1800 }, entities: [{ id: "car", components: { transform: { x: 400, y: 200 }, body: { type: "dynamic", width: 28, height: 28 }, vehicle: {} } }] }));
    simulate(w, InputScript.parse(""), 60);
    assert.equal(w.get("car")!.transform.y, 200);
  });

  test("steering turns it, more the faster it goes, and not at all standing still", () => {
    const still = run(lot(), "right:1s", 1).get("car")!;
    assert.equal(still.transform.rotation, 0);
    const moving = run(lot(), "up:1s, up+right:0.5s", 1.5).get("car")!;
    assert.ok(moving.transform.rotation > 40 && moving.transform.rotation < 90, `rotation ${moving.transform.rotation}`);
  });

  test("brake stops it, then it backs up no faster than reverse", () => {
    const w = run(lot(), "up:1s, down:3s", 4);
    const v = w.get("car")!.vehicle!;
    assert.equal(v.speed, -160);
  });

  test("drifting keeps more of the slide than gripping", () => {
    const slide = (inputs: string) => {
      const w = run(lot(), inputs, 1.8);
      const car = w.get("car")!;
      const h = (car.transform.rotation * Math.PI) / 180;
      return Math.abs(-car.body!.vx * Math.sin(h) + car.body!.vy * Math.cos(h));
    };
    assert.ok(slide("up:1.5s, up+action+right:0.3s") > slide("up:1.5s, up+right:0.3s") * 2);
  });

  test("boost: jump goes past top speed for boostTime, with a boost event; boosts run out", () => {
    const w = run(lot({ boosts: 1 }), "up:3s, up+jump:0.1s, up:0.4s", 3.5);
    assert.equal(events(w, "boost").length, 1);
    assert.ok(w.get("car")!.vehicle!.speed > 420);
    const twice = run(lot({ boosts: 1 }), "up:3s, up+jump:0.1s, up:1.5s, up+jump:0.1s, up:0.2s", 5);
    assert.equal(events(twice, "boost").length, 1);
  });

  test("a long drift ends in a mini-turbo; wiggling the steering doesn't charge one", () => {
    const long = run(lot(), "up:1.5s, up+action+right:1s, up:0.2s", 2.7);
    assert.deepEqual(events(long, "boost").map((e) => (e as { kind: string }).kind), ["drift"]);
    const wiggle = run(lot(), "up:1.5s, up+action+right:0.3s, up+action+left:0.3s, up+action+right:0.3s, up:0.2s", 2.6);
    assert.equal(events(wiggle, "boost").length, 0);
  });

  test("autoGas drives with no keys", () => {
    assert.ok(run(lot({ autoGas: true }), "", 1).get("car")!.vehicle!.speed > 300);
  });

  test("walls stop it (arcade bodies collide)", () => {
    const w = run(lot({}, [{ id: "wall", components: { transform: { x: 2300, y: 2000 }, body: { type: "static", width: 40, height: 400 } } }]), "up:3s", 3);
    const car = w.get("car")!;
    assert.ok(car.transform.x <= 2300 - 20 - 14 + 1e-6, `x ${car.transform.x}`);
  });
});

describe("track and race", () => {
  const racing = () => scene(fixture("racing.scene.json"));

  test("paths: length, points along it and gates", () => {
    const shape = pathShape([[0, 0], [100, 0], [100, 100]], false, false);
    assert.equal(shape.length, 200);
    assert.deepEqual(pointAlong(shape, 150, false), { x: 100, y: 50, z: 0, dx: 0, dy: 1 });
    assert.deepEqual(gateIndices({ points: [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]], loop: true, every: 2 }), [0, 2, 4]);
    assert.deepEqual(gateIndices({ points: [[0, 0], [1, 0], [2, 0], [3, 0]], loop: false, every: 2 }), [0, 2, 3]);
  });

  test("two drivers race the fixture: gates in order, laps with times, places, a finish", () => {
    const w = run(racing(), "", 40);
    const finishes = events(w, "finish") as { entity: string; place: number; raceTime: number }[];
    assert.deepEqual(finishes.map((f) => [f.entity, f.place]).sort(), [["rival", 2], ["rookie", 1]].sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
    const laps = events(w, "lap") as { entity: string; lap: number; lapTime: number }[];
    assert.equal(laps.filter((l) => l.entity === "rival").length, 2);
    for (const lap of laps) assert.ok(lap.lapTime > 5 && lap.lapTime < 15, `lap ${lap.lapTime}`);
    // Gates come in order, 1..8, then the line.
    const rivalGates = (events(w, "gate") as { entity: string; gate: number }[]).filter((g) => g.entity === "rival").map((g) => g.gate);
    assert.deepEqual(rivalGates.slice(0, 8), [1, 2, 3, 4, 5, 6, 7, 8]);
    const snap = w.snapshot();
    assert.equal(snap.race!.player!.place, 3);
    assert.equal(snap.race!.rival!.finished, true);
    assert.equal(w.won, false);
  });

  test("assertions read the race", () => {
    const w = run(racing(), "", 40);
    const check = (source: string) => evaluateAssertion(parseAssertion(source), w.snapshot(), w.events);
    assert.equal(check("race.rookie.place == 1").pass, true);
    assert.equal(check("race.rival.lap == 2").pass, true);
    assert.equal(check("race.player.lap == 0").pass, true);
    assert.equal(check("race.rival.best < 12").pass, true);
    assert.equal(check("race.nobody.place == 1").pass, false);
  });

  test("solve finds a lap: the player wins, and the inputs replay to the same finish", () => {
    const s = racing();
    const result = solveRace(() => new World(s), { budget: 600_000 });
    assert.ok(result.solved, JSON.stringify({ ...result, inputs: undefined }));
    assert.equal(result.laps.length, 2);
    assert.ok(result.best! < 9, `best lap ${result.best}`);
    const w = run(s, result.inputs!, result.frame! / 60 + 0.1);
    assert.equal(w.won, true);
    assert.equal(w.snapshot().race!.player!.place, 1);
    assert.deepEqual(w.snapshot().race!.player!.best, result.best);
  });

  test("winPlace: a sprint finished second with winPlace 1 is game over; first wins", () => {
    const sprint = (playerSpeed: number) =>
      scene({
        world: { width: 3000, height: 600, gravity: 0 },
        entities: [
          { id: "strip", components: { transform: { x: 0, y: 0 }, track: { points: [[100, 300], [2500, 300]], loop: false, laps: 1, winPlace: 1 } } },
          { id: "me", components: { transform: { x: 80, y: 260 }, body: { type: "dynamic", width: 28, height: 28 }, vehicle: { maxSpeed: playerSpeed } } },
          { id: "ai", components: { transform: { x: 80, y: 340 }, body: { type: "dynamic", width: 28, height: 28 }, vehicle: { maxSpeed: 300 }, driver: { skill: 1, rubberBand: 0 } } },
        ],
      });
    const slow = run(sprint(200), "up:20s", 20);
    assert.equal(slow.lost, true);
    assert.equal(slow.won, false);
    const fast = run(sprint(420), "up:20s", 20);
    assert.equal(fast.won, true);
    assert.equal((events(fast, "win")[0] as { goal: string }).goal, "strip");
  });

  test("countdown: nobody moves until it's over, and lap times start then", () => {
    const raw = fixture("racing.scene.json") as { entities: { components: Record<string, Record<string, unknown>> }[] };
    raw.entities[0]!.components.track!.countdown = 2;
    const w = run(scene(raw), "up:3s", 1.9);
    assert.equal(w.get("player")!.transform.x, 720);
    assert.equal(w.get("rival")!.transform.x, 720);
    const later = run(scene(raw), "", 40);
    const lap = (events(later, "lap") as { entity: string; lapTime: number; frame: number }[])[0]!;
    assert.ok(Math.abs(lap.lapTime - (lap.frame - 120) / 60) < 1e-3);
  });

  test("off the road, top speed drops to offroad × maxSpeed", () => {
    const s = scene({
      world: { width: 4000, height: 4000, gravity: 0 },
      entities: [
        { id: "road", components: { transform: { x: 0, y: 0 }, track: { points: [[0, 1000], [4000, 1000]], loop: false, laps: 1, width: 100 } } },
        { id: "car", components: { transform: { x: 100, y: 2000 }, body: { type: "dynamic", width: 28, height: 28 }, vehicle: {} } },
      ],
    });
    assert.equal(run(s, "up:4s", 4).get("car")!.vehicle!.speed, 210);
  });

  test("saved bit for bit: restoring mid-race goes on exactly as before", () => {
    const s = racing();
    const a = new World(s);
    const script = InputScript.parse("up:2s, up+right:0.5s, up+action+right:0.6s, up:3s");
    for (let i = 0; i < 120; i++) a.step(script.at(a.frame));
    const save = a.save();
    for (let i = 0; i < 600; i++) a.step(script.at(a.frame));
    const first = JSON.stringify(a.snapshot()) + JSON.stringify(a.events);
    a.restore(save);
    for (let i = 0; i < 600; i++) a.step(script.at(a.frame));
    assert.equal(JSON.stringify(a.snapshot()) + JSON.stringify(a.events), first);
  });
});

describe("follow", () => {
  const path = (follower: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    scene({
      world: { gravity: 0 },
      entities: [
        { id: "lane", components: { transform: { x: 0, y: 0 }, track: { points: [[100, 100], [300, 100], [300, 300]], loop: false, laps: 0 } } },
        { id: "creep", components: { transform: { x: 100, y: 100 }, body: { type: "kinematic", width: 20, height: 20 }, follow: follower, ...extra } },
      ],
    });

  test("walks the path at its speed and arrives at the end", () => {
    const w = run(path({ speed: 100 }), "", 1);
    assert.ok(Math.abs(w.get("creep")!.transform.x - 200) < 1e-6);
    const done = run(path({ speed: 100 }), "", 5);
    assert.ok(Math.abs(done.get("creep")!.transform.y - 300) < 1e-6);
    assert.equal(events(done, "arrive").length, 1);
  });

  test('end "remove" takes it away at the end (an enemy that got through)', () => {
    const w = run(path({ speed: 200, end: "remove" }), "", 3);
    assert.equal(w.get("creep"), undefined);
    assert.equal(events(w, "arrive").length, 1);
  });
test("points of its own, no track needed; end loop goes round and never arrives", () => {
    const own = scene({ world: { gravity: 0 }, entities: [{ id: "g", components: { transform: { x: 0, y: 0 }, body: { type: "kinematic", width: 10, height: 10 }, follow: { path: [[0, 0], [100, 0]], speed: 50 } } }] });
    const w = run(own, "", 3);
    assert.ok(Math.abs(w.get("g")!.transform.x - 100) < 1e-6);
    assert.equal((events(w, "arrive")[0] as { path: string }).path, "path");
    const loop = scene({ world: { gravity: 0 }, entities: [{ id: "g", components: { transform: { x: 0, y: 0 }, body: { type: "kinematic", width: 10, height: 10 }, follow: { path: [[0, 0], [100, 0]], speed: 50, end: "loop" } } }] });
    const l = run(loop, "", 3);
    assert.equal(events(l, "arrive").length, 0);
    assert.ok(Math.abs(l.get("g")!.transform.x - 50) < 1e-6, `x ${l.get("g")!.transform.x}`);
  });

  test('"to" walks around a wall to an entity (world.findPath), and arrives there', () => {
    const s = scene({
      world: { gravity: 0 },
      entities: [
        { id: "wall", components: { transform: { x: 300, y: 270 }, body: { type: "static", width: 40, height: 400 } } },
        { id: "base", components: { transform: { x: 500, y: 270 } } },
        { id: "creep", components: { transform: { x: 100, y: 270 }, body: { type: "kinematic", width: 20, height: 20 }, follow: { to: "base", speed: 200, end: "remove" } } },
      ],
    });
    let crossedWall = false;
    const w = new World(s);
    simulate(w, InputScript.parse(""), 600, (x) => {
      const c = x.get("creep");
      if (c && Math.abs(c.transform.x - 300) < 30 && Math.abs(c.transform.y - 270) < 200) crossedWall = true;
    });
    assert.equal(crossedWall, false, "it went around, not through");
    assert.equal((events(w, "arrive")[0] as { path: string } | undefined)?.path, "base");
    assert.equal(w.get("creep"), undefined);
  });

  test("a dynamic follower in a side view walks along x and falls; saved bit for bit", () => {
    const s = scene({
      entities: [
        { id: "ground", components: { transform: { x: 480, y: 520 }, body: { type: "static", width: 960, height: 40 } } },
        { id: "walker", components: { transform: { x: 100, y: 400 }, body: { type: "dynamic", width: 20, height: 30 }, follow: { path: [[100, 300], [600, 300]], speed: 100 } } },
      ],
    });
    const w = run(s, "", 2);
    const walker = w.get("walker")!;
    assert.ok(walker.body!.grounded && Math.abs(walker.transform.x - 300) < 1, `at ${walker.transform.x}, ${walker.transform.y}`);
    const a = new World(s);
    for (let i = 0; i < 40; i++) a.step(new Set());
    const save = a.save();
    for (let i = 0; i < 200; i++) a.step(new Set());
    const first = JSON.stringify(a.snapshot()) + JSON.stringify(a.events);
    a.restore(save);
    for (let i = 0; i < 200; i++) a.step(new Set());
    assert.equal(JSON.stringify(a.snapshot()) + JSON.stringify(a.events), first);
  });

  test("check: paths of points, a missing target, a static follower", () => {
    const codes = (follow: Record<string, unknown>, type = "kinematic") => validateScene({ entities: [{ id: "f", components: { transform: { x: 0, y: 0 }, body: { type, width: 10, height: 10 }, follow } }] }).diagnostics.map((d) => d.code);
    assert.ok(codes({ to: "nobody" }).includes("E_FOLLOW_TO"));
    assert.ok(codes({ path: [[0, 0, 0]] }).includes("E_FOLLOW_PATH"));
    assert.ok(codes({ path: 7 }).includes("E_INVALID_FIELD") || codes({ path: 7 }).some((c) => c.startsWith("E_")));
    assert.ok(codes({}).includes("W_FOLLOW_NOWHERE"));
    assert.ok(codes({ path: [[0, 0], [5, 5]] }, "static").includes("E_FOLLOW_NEEDS_MOVING_BODY"));
    assert.deepEqual(codes({ path: [[0, 0], [5, 5]] }).filter((c) => c.startsWith("E_")), []);
  });
});


describe("motion check", () => {
  const codes = (raw: unknown) => validateScene(raw).diagnostics.map((d) => d.code);

  test("a driver needs a track that exists", () => {
    const car = { transform: { x: 0, y: 0 }, body: { type: "dynamic", width: 20, height: 20 }, vehicle: {} };
    assert.ok(codes({ world: { gravity: 0 }, entities: [{ id: "ai", components: { ...car, driver: {} } }] }).includes("E_DRIVER_NO_TRACK"));
    assert.ok(codes({ world: { gravity: 0 }, entities: [{ id: "ai", components: { ...car, driver: { track: "nope" } } }] }).includes("E_DRIVER_TRACK"));
  });

  test("vehicles need a dynamic body and one controller; grip is a share", () => {
    assert.ok(codes({ entities: [{ id: "c", components: { transform: { x: 0, y: 0 }, body: { type: "static", width: 20, height: 20 }, vehicle: {} } }] }).includes("E_VEHICLE_NEEDS_DYNAMIC_BODY"));
    assert.ok(codes({ entities: [{ id: "c", components: { transform: { x: 0, y: 0 }, body: { type: "dynamic", width: 20, height: 20 }, vehicle: {}, topdown: {} } }] }).includes("E_TWO_CONTROLLERS"));
    assert.ok(codes({ entities: [{ id: "c", components: { transform: { x: 0, y: 0 }, body: { type: "dynamic", width: 20, height: 20 }, vehicle: { grip: 3 } } }] }).includes("E_VEHICLE_RANGE"));
  });

  test("tracks need points, and an open track races once", () => {
    assert.ok(codes({ entities: [{ id: "t", components: { transform: { x: 0, y: 0 }, track: { points: [[0, 0]] } } }] }).includes("E_TRACK_POINTS"));
    assert.ok(codes({ entities: [{ id: "t", components: { transform: { x: 0, y: 0 }, track: { points: [[0, 0], [0, 0], [5, 5]] } } }] }).includes("E_TRACK_POINTS"));
    assert.ok(codes({ entities: [{ id: "t", components: { transform: { x: 0, y: 0 }, track: { points: [[0, 0], [9, 0]], loop: false, laps: 3 } } }] }).includes("W_SPRINT_LAPS"));
    assert.ok(codes({ world: { dimensions: 3 }, entities: [{ id: "t", components: { transform: { x: 0, y: 0 }, track: { points: [[0, 0], [9, 0], [9, 9]] } } }] }).includes("E_TRACK_POINTS"));
  });

  test("the racing fixture is clean, and a player car counts as a player", () => {
    const diagnostics = validateScene(fixture("racing.scene.json")).diagnostics;
    assert.deepEqual(diagnostics, []);
  });
});

describe("beat and notes", () => {
  const rhythm = () => scene(fixture("rhythm.scene.json"));
  /** Presses each note's lane `late` frames after its time, as an input script. */
  function playChart(w: World, late = 0, skip: number[] = []): string {
    const notes = w.get("stage")!.beat!.chartNotes;
    const tokens: string[] = [];
    let frame = 0;
    notes.forEach((n, i) => {
      if (skip.includes(i)) return;
      const at = Math.round(n.time * 60) + late;
      if (at > frame) tokens.push(`wait:${at - frame}f`);
      tokens.push(`${n.lane}:2f`);
      frame = at + 2;
    });
    return tokens.join(", ");
  }

  test("the clock follows the music's tempo: a beat event every half second at 120 BPM", () => {
    const w = run(rhythm(), "", 3);
    const beats = events(w, "beat") as { beat: number; frame: number }[];
    assert.deepEqual(beats.slice(0, 4).map((b) => [b.beat, b.frame]), [[0, 1], [1, 31], [2, 61], [3, 91]]);
  });

  test("pressing on the beat: every note perfect, the chart cleared, the scene won", () => {
    const probe = new World(rhythm());
    const w = run(rhythm(), playChart(probe), 7);
    const tally = w.snapshot().notes!;
    assert.deepEqual(tally, { perfect: 8, good: 0, miss: 0, combo: 8, maxCombo: 8, hit: 8, total: 8 });
    assert.equal(w.won, true);
    const check = (source: string) => evaluateAssertion(parseAssertion(source), w.snapshot(), w.events).pass;
    assert.ok(check("notes.miss == 0") && check("notes.perfect == 8") && check("events.note == 8"));
  });

  test("4 frames late is good, 8 frames late is a miss; the offset is reported", () => {
    const probe = new World(rhythm());
    const good = run(rhythm(), playChart(probe, 4), 7);
    assert.equal(good.snapshot().notes!.good, 8);
    const note = events(good, "note")[0] as { judge: string; offset: number };
    assert.equal(note.judge, "good");
    assert.ok(Math.abs(note.offset - 4 / 60) < 1e-3);
    const late = run(rhythm(), playChart(probe, 8), 7);
    assert.equal(late.snapshot().notes!.miss, 8);
    assert.equal(late.lost, true);
  });

  test("skipping notes breaks the combo; under clear is game over", () => {
    const probe = new World(rhythm());
    const w = run(rhythm(), playChart(probe, 0, [2, 3, 5]), 7);
    const tally = w.snapshot().notes!;
    assert.equal(tally.miss, 3);
    assert.equal(tally.maxCombo, 2);
    assert.equal(w.lost, true);
  });

  test("world.beat for scripts: phase and onBeat", () => {
    const seen: { index: number; phase: number; onBeat: boolean }[] = [];
    const s = scene({ ...(fixture("rhythm.scene.json") as object), entities: [...(fixture("rhythm.scene.json") as { entities: unknown[] }).entities, { id: "watcher", components: { transform: { x: 0, y: 0 }, script: { src: "w.ts" } } }] });
    const w = new World(s, {
      scripts: new Map([["w.ts", { update: ({ world }: { world: { beat: { index: number; phase: number; onBeat: boolean } } }) => void seen.push({ ...world.beat }) }]]) as never,
    });
    simulate(w, InputScript.parse(""), 61);
    assert.equal(seen[0]!.onBeat, true);
    assert.equal(seen[15]!.phase, 0.5);
    assert.equal(seen.filter((b) => b.onBeat).length, 3);
  });

  test("saved bit for bit mid-chart", () => {
    const probe = new World(rhythm());
    const script = InputScript.parse(playChart(probe, 2));
    const a = new World(rhythm());
    for (let i = 0; i < 170; i++) a.step(script.at(a.frame));
    const save = a.save();
    for (let i = 0; i < 200; i++) a.step(script.at(a.frame));
    const first = JSON.stringify(a.snapshot()) + JSON.stringify(a.events);
    a.restore(save);
    for (let i = 0; i < 200; i++) a.step(script.at(a.frame));
    assert.equal(JSON.stringify(a.snapshot()) + JSON.stringify(a.events), first);
  });

  test("bpm from the scene's music, or set; 120 without music", () => {
    const one = (beat: Record<string, unknown>, music?: unknown) => new World(scene({ ...(music ? { music } : {}), entities: [{ id: "b", components: { transform: { x: 0, y: 0 }, beat } }] })).get("b")!.beat!.bpm;
    assert.equal(one({}, { tempo: 96, tracks: [{ notes: "C4" }] }), 96);
    assert.equal(one({ bpm: 140 }), 140);
    assert.equal(one({}), 120);
  });
});

describe("beat check", () => {
  const codes = (beat: Record<string, unknown>) => validateScene({ entities: [{ id: "b", components: { transform: { x: 0, y: 0 }, beat } }] }).diagnostics.map((d) => d.code);
  test("lanes are actions, chart strings are steps, windows nest", () => {
    assert.ok(codes({ notes: [{ beat: 1, lane: "kick" }] }).includes("E_NOTE_LANE"));
    assert.ok(codes({ notes: [{ lane: "left" }] }).includes("E_NOTE_BEAT"));
    assert.ok(codes({ chart: { left: "x-o-" } }).includes("E_CHART_STEPS"));
    assert.ok(codes({ chart: { drum: "x---" } }).includes("E_NOTE_LANE"));
    assert.ok(codes({ perfect: 0.2, good: 0.1 }).includes("E_BEAT_WINDOWS"));
    assert.deepEqual(validateScene(fixture("rhythm.scene.json")).diagnostics.filter((d) => d.code !== "W_NO_PLAYER"), []);
  });
});

describe("look input", () => {
  test('"look:dx,dy" turns in one frame; with a duration it is spread over it; held actions go first', async () => {
    const { lookOf } = await import("../src/input.ts");
    const flick = InputScript.parse("look:90,-10");
    assert.equal(flick.totalFrames, 1);
    assert.deepEqual(lookOf(flick.at(0)), { dx: 90, dy: -10 });
    const slow = InputScript.parse("wait:2f, up+look:-30,6:0.5s");
    assert.equal(slow.totalFrames, 32);
    assert.deepEqual(lookOf(slow.at(2)), { dx: -1, dy: 0.2 });
    assert.ok(slow.at(2).has("up"));
    assert.equal(lookOf(slow.at(0)), undefined);
  });

  test("bad looks are explained", () => {
    assert.throws(() => InputScript.parse("look:90"), /look:dx,dy/);
    assert.throws(() => InputScript.parse("look+up:1,2"), /must come last/);
  });

  test("look and the pointer ride together on one frame", async () => {
    const { lookOf, pointerOf } = await import("../src/input.ts");
    const s = InputScript.parse("move:10,20, look:5,0");
    assert.deepEqual(pointerOf(s.at(1)), { x: 10, y: 20, down: false });
    assert.deepEqual(lookOf(s.at(1)), { dx: 5, dy: 0 });
  });
});

describe("follow from where it stands", () => {
  const one = (follow: Record<string, unknown>) =>
    scene({ world: { gravity: 0 }, entities: [{ id: "c", components: { transform: { x: 0, y: 0 }, body: { type: "kinematic", width: 10, height: 10 }, follow } }] });

  test("a one-point path (a spawner's) walks there, then arrives and is removed", () => {
    const w = new World(one({ path: [[100, 0]], speed: 50, end: "remove" }));
    simulate(w, InputScript.parse(""), 60);
    assert.ok(Math.abs(w.get("c")!.transform.x - 50) < 1e-6, `x ${w.get("c")!.transform.x}`);
    simulate(w, InputScript.parse(""), 70);
    assert.equal(w.get("c"), undefined);
    assert.equal(events(w, "arrive").length, 1);
  });

  test("a path that starts elsewhere is walked to, not jumped to", () => {
    const w = new World(one({ path: [[0, 100], [100, 100]], speed: 60 }));
    simulate(w, InputScript.parse(""), 1);
    const c = w.get("c")!;
    assert.ok(Math.abs(c.transform.y - 1) < 1e-6 && c.transform.x === 0, `at ${c.transform.x}, ${c.transform.y}`);
  });
});

describe("scripts read cars and tracks (v1.0)", () => {
  test("a script reads its car's speed and the track's points, and tunes the car", () => {
    const seen: Record<string, unknown> = {};
    const tuner: Script = {
      update({ self, world }) {
        const car = self.vehicle!;
        seen.speed = car.speed;
        seen.drifting = car.drifting;
        seen.off = car.offTrack;
        seen.control = (car as unknown as Record<string, unknown>).control;
        const track = world.get("loop")!.track!;
        seen.points = track.points.length;
        if (world.frame === 10) car.maxSpeed = 100;
      },
    };
    const s = scene({
      world: { width: 4000, height: 4000, gravity: 0 },
      entities: [
        { id: "loop", components: { transform: { x: 0, y: 0 }, track: { points: [[0, 0], [1000, 0], [1000, 1000], [0, 1000]], laps: 1 } } },
        { id: "car", components: { transform: { x: 2000, y: 2000 }, body: { type: "dynamic", width: 28, height: 28 }, vehicle: { maxSpeed: 400 }, script: { src: "tuner.ts" } } },
      ],
    });
    const w = new World(s, { scripts: new Map([["tuner.ts", tuner]]) });
    simulate(w, InputScript.parse("up:3s"), 120);
    assert.equal(seen.points, 4);
    assert.equal(seen.drifting, false);
    assert.equal(seen.control, undefined);
    // Off the road, top speed is offroad (0.5) × the 100 the script set.
    assert.equal(seen.off, true);
    assert.ok((seen.speed as number) > 45 && (seen.speed as number) <= 51, String(seen.speed));
    assert.throws(() => {
      const w2 = new World(s, { scripts: new Map([["tuner.ts", { start: ({ self }) => void ((self.vehicle as unknown as { speed: number }).speed = 5) } satisfies Script]]) });
      w2.step(InputScript.parse("").at(0));
    }, /can't be changed/);
  });
});
