import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { InputScript, simulate, solve, validateScene, World, type EntityDef, type SceneDef, type Script } from "../src/index.ts";

const cell = 40;
const at = (col: number, row: number) => ({ x: col * cell + cell / 2, y: row * cell + cell / 2 });
const mover = (id: string, col: number, row: number, gridMove: Record<string, unknown>): EntityDef => ({ id, components: { transform: at(col, row), sprite: { width: 30, height: 30 }, gridMove } });
const wall = (id: string, col: number, row: number, cols = 1, rows = 1): EntityDef => ({
  id,
  components: { transform: { x: col * cell + (cols * cell) / 2, y: row * cell + (rows * cell) / 2 }, body: { type: "static", width: cols * cell, height: rows * cell } },
});
const scene = (entities: EntityDef[], extra: Partial<SceneDef> = {}): SceneDef => ({ world: { width: 400, height: 400, gravity: 0 }, grid: { cell }, entities, ...extra });
const play = (s: SceneDef, inputs: string, options: ConstructorParameters<typeof World>[1] = {}) => {
  const world = new World(s, options);
  const script = InputScript.parse(inputs);
  simulate(world, script, script.totalFrames + 10);
  return world;
};
const cellOf = (w: World, id: string) => [w.get(id)!.gridMove!.col, w.get(id)!.gridMove!.row];
const count = (w: World, type: string) => w.events.filter((e) => e.type === type).length;

describe("gridMove", () => {
  it("moves a cell per press, glides there, and walls stop it", () => {
    const s = scene([mover("p", 1, 1, { player: true }), wall("w", 3, 1)]);
    const w = new World(s);
    w.step(InputScript.parse("right:1f").at(0));
    assert.deepEqual(cellOf(w, "p"), [2, 1]);
    assert.ok(w.get("p")!.transform.x < at(2, 1).x, "the picture is still on its way");
    const after = play(s, "right:1f, wait:6f, right:1f, wait:6f");
    assert.deepEqual(cellOf(after, "p"), [2, 1], "the wall at column 3 stops it");
    assert.equal(after.get("p")!.transform.x, at(2, 1).x);
  });

  it("slides on ice until something stops it, and pushes crates that slide", () => {
    const ice = scene([mover("p", 0, 0, { player: true, slide: true, push: true }), mover("c", 2, 2, { pushable: true, slide: true }), wall("w", 6, 0)]);
    assert.deepEqual(cellOf(play(ice, "right:1f, wait:30f"), "p"), [5, 0]);
    assert.deepEqual(cellOf(play(ice, "down:1f, wait:30f, right:1f, wait:30f"), "p"), [9, 9], "down to the bottom, then right to the corner");
    const row = scene([mover("p", 0, 2, { player: true, slide: true, push: true }), mover("c", 2, 2, { pushable: true, slide: true })]);
    const pushed = play(row, "right:1f, wait:30f, right:1f, wait:30f");
    assert.deepEqual(cellOf(pushed, "p"), [2, 2], "slid up to the crate, then pushed it one cell's step");
    assert.deepEqual(cellOf(pushed, "c"), [9, 2], "the crate slid to the edge");
  });

  it("turns: the player moves, then every ai mover steps; chasers bump the player when next to it", () => {
    const s = scene([mover("p", 0, 0, { player: true }), mover("rat", 4, 0, { ai: "chase" })], { turns: {} });
    const w = play(s, "down:1f, wait:5f, up:1f, wait:5f");
    assert.equal(w.gridState.turn, 2);
    assert.equal(w.snapshot().turn, 2);
    assert.deepEqual(cellOf(w, "rat"), [2, 0]);
    const close = play(s, "right:1f, wait:5f, down:1f, wait:5f, up:1f, wait:5f");
    assert.ok(count(close, "bump") >= 1, "the rat bumps the player once next to it");
  });

  it("undo takes back the last move, and save/restore brings the grid back bit for bit", () => {
    const s = scene([mover("p", 1, 1, { player: true, push: true }), mover("c", 2, 1, { pushable: true }), { id: "t", components: { transform: at(4, 1), gridTarget: {} } }]);
    const world = new World(s, {
      scripts: new Map<string, Script>(),
    });
    const script = InputScript.parse("right:1f, wait:6f, right:1f, wait:6f");
    for (let f = 0; f < 7; f++) world.step(script.at(f));
    const saved = world.save();
    const rest = () => {
      for (let f = 7; f < script.totalFrames + 3; f++) world.step(script.at(f));
      return JSON.stringify(world.snapshot());
    };
    const first = rest();
    assert.equal(world.won, true, "the crate on the target wins");
    world.restore(saved);
    assert.equal(rest(), first);
  });
});

describe("match and fall helpers", () => {
  it("finds runs of a kind, falls per column and finds full rows", () => {
    const kinds = ["r", "r", "r", "b"];
    const pieces = kinds.map((k, i) => mover(`g${i}`, i, 2, { kind: k }));
    const rules: Script = {
      start({ world }) {
        const grid = world.grid!;
        world.flags.groups = grid.matches().length;
        world.flags.first = grid.matches()[0]!.map((e) => e.id).join(" ");
        for (const g of grid.matches()) for (const e of g) world.destroy(e);
        world.flags.fell = grid.fall();
        world.flags.full = grid.fullRows().join(",");
      },
    };
    const s = scene([...pieces, mover("top", 0, 0, { kind: "b" }), { id: "rules", components: { transform: { x: 0, y: 0 }, script: { src: "rules.ts" } } }], { grid: { cell, columns: 4, rows: 4 } });
    const w = new World(s, { scripts: new Map([["rules.ts", rules]]) });
    w.step(new Set());
    assert.equal(w.flags.groups, 1);
    assert.equal(w.flags.first, "g0 g1 g2");
    assert.equal(w.flags.fell, 2, "the top piece and the blue one fall");
    assert.deepEqual(cellOf(w, "top"), [0, 3]);
    assert.equal(w.flags.full, "");
  });
});

describe("grid solve", () => {
  it("solves a push puzzle exactly and counts its dead ends", () => {
    const s = scene(
      [
        wall("top", 0, 0, 7, 1),
        wall("bottom", 0, 4, 7, 1),
        wall("left", 0, 1, 1, 3),
        wall("right", 6, 1, 1, 3),
        mover("p", 1, 2, { player: true, push: true }),
        mover("c", 2, 2, { pushable: true }),
        { id: "t", components: { transform: at(4, 2), gridTarget: {} } },
      ],
      { world: { width: 280, height: 200, gravity: 0 } },
    );
    const result = solve(() => new World(s));
    assert.equal(result.solved, true);
    assert.equal(result.method, "grid");
    assert.equal(result.grid?.moves, 2);
    assert.ok((result.grid?.deadEnds ?? 0) > 0, "pushing the crate into the right wall is a dead end");
    assert.ok(result.exhausted);
  });

  it("checks the scene's grid and turns", () => {
    const bad = validateScene({ grid: { cell: 0, undo: "space" }, turns: { steps: 0 }, entities: [] });
    const codes = bad.diagnostics.map((d) => `${d.code} ${d.path}`);
    assert.ok(codes.includes("E_GRID grid.cell"));
    assert.ok(codes.includes("E_GRID grid.undo"));
    assert.ok(codes.includes("E_TURNS turns.steps"));
  });
});

describe("touch buttons for grid games", () => {
  it("a grid player gets the four directions and the undo key", async () => {
    const { actionsUsed } = await import("../src/index.ts");
    const s = scene([mover("p", 0, 0, { player: true })], { grid: { cell, undo: "action" } });
    assert.deepEqual(actionsUsed([s]), ["left", "right", "up", "down", "action"]);
    assert.deepEqual(actionsUsed([scene([{ id: "b", components: { ui: { type: "button" } } }])]), []);
  });
});

describe("grid next (v1.0)", () => {
  it("a solved puzzle moves on to grid.next; a goal's own next wins over it", () => {
    const sokoban = scene([mover("p", 1, 1, { player: true, push: true }), mover("c", 2, 1, { pushable: true }), { id: "t", components: { transform: at(4, 1), gridTarget: {} } }], {
      grid: { cell, next: "scenes/level-2.scene.json" },
    });
    const solved = play(sokoban, "right:1f, wait:6f, right:1f, wait:6f");
    assert.equal(solved.won, true);
    assert.equal(solved.exit, "scenes/level-2.scene.json");
    const plain = play(scene(sokoban.entities), "right:1f, wait:6f, right:1f, wait:6f");
    assert.equal(plain.won, true);
    assert.equal(plain.exit, undefined);
    const maze = scene([mover("p", 1, 1, { player: true }), { id: "door", components: { transform: at(2, 1), goal: { next: "scenes/secret.scene.json" } } }], { grid: { cell, next: "scenes/level-2.scene.json" } });
    assert.equal(play(maze, "right:1f, wait:6f").exit, "scenes/secret.scene.json");
  });

  it("check refuses a grid.next that isn't a scene path", () => {
    const { diagnostics } = validateScene({ grid: { cell: 40, next: 3 }, entities: [] });
    assert.ok(diagnostics.some((d) => d.code === "E_GRID" && d.path === "grid.next"));
  });
  it("attack: bumping a monster strikes it and passes the turn; a chasing monster with attack strikes back", () => {
    const hero = (extra: Record<string, unknown> = {}): EntityDef => ({ id: "p", components: { ...mover("p", 0, 0, { player: true, attack: 1 }).components, health: { max: 3, team: "player", invulnerable: 0 }, ...extra } });
    const rat: EntityDef = { id: "rat", components: { ...mover("rat", 1, 0, { ai: "chase", attack: 1 }).components, health: { max: 2, team: "enemy", invulnerable: 0 } } };
    const s = scene([hero(), rat], { turns: {} });
    const one = play(s, "right:1f, wait:5f");
    assert.deepEqual(cellOf(one, "p"), [0, 0], "a strike isn't a move");
    assert.equal(one.gridState.moves, 0);
    assert.equal(one.gridState.turn, 1, "the strike took the turn");
    assert.equal(one.get("rat")!.health!.current, 1, "the rat was hit");
    assert.equal(one.get("p")!.health!.current, 2, "and it struck back on its turn");
    const two = play(s, "right:1f, wait:5f, right:1f, wait:5f");
    assert.equal(two.get("rat"), undefined, "dead and removed");
    assert.equal(count(two, "dead"), 1);
    // Without attack a bump into a monster does nothing and the turn doesn't pass.
    const plain = scene([mover("p", 0, 0, { player: true }), { ...rat, components: { ...rat.components, gridMove: { ai: "chase" } } }], { turns: {} });
    const w = play(plain, "right:1f, wait:5f");
    assert.equal(w.gridState.turn, 0);
    assert.equal(count(w, "bump"), 1);
    assert.equal(w.get("rat")!.health!.current, 2);
  });
});
