import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  actionsUsed,
  evaluateAssertion,
  InputScript,
  parseAssertion,
  runTest,
  simulate,
  unkillableTeams,
  unwinnableWaves,
  validateScene,
  World,
  type EntityDef,
  type GameEvent,
  type SceneDef,
  type Script,
} from "../src/index.ts";
import { defaultChoices } from "../src/solve.ts";

/** A top-down arena: no gravity, walls all round. */
function arena(entities: EntityDef[], extra: Record<string, unknown> = {}): SceneDef {
  const { scene, diagnostics } = validateScene({ world: { width: 640, height: 480, gravity: 0 }, ...extra, entities });
  assert.ok(scene, JSON.stringify(diagnostics.filter((d) => d.severity === "error"), null, 2));
  return scene;
}

function run(s: SceneDef, inputs = "", seconds = 1, scripts?: Map<string, Script>): World {
  const w = new World(s, { scripts });
  simulate(w, InputScript.parse(inputs), Math.round(seconds * 60));
  return w;
}

function more(w: World, inputs: string, frames: number): void {
  const script = InputScript.parse(inputs);
  const start = w.frame;
  for (let i = 0; i < frames; i++) w.step(script.at(w.frame - start));
}

const events = <T extends GameEvent["type"]>(w: World, type: T) => w.events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

const ship = (extra: Record<string, unknown> = {}, at = { x: 320, y: 400 }): EntityDef => ({
  id: "ship",
  components: { transform: at, body: { type: "kinematic", width: 20, height: 20 }, topdown: { speed: 200 }, health: { max: 3, invulnerable: 1 }, ...extra },
});

const rock = (id: string, x: number, y: number, health: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): EntityDef => ({
  id,
  components: { transform: { x, y }, body: { type: "kinematic", width: 30, height: 30, sensor: true }, health: { max: 2, ...health }, ...extra },
});

const wall = (id: string, x: number, y: number, width: number, height: number): EntityDef => ({ id, components: { transform: { x, y }, body: { type: "static", width, height } } });

const PREFABS = {
  bolt: { components: { body: { type: "kinematic", width: 4, height: 10, sensor: true }, projectile: { speed: 600, life: 2 }, damage: { amount: 1 } } },
  spark: { components: { body: { type: "kinematic", width: 6, height: 6, sensor: true }, projectile: { speed: 120, life: 5 }, damage: { amount: 1, to: ["player"] } } },
  coin: { components: { body: { type: "static", width: 10, height: 10, sensor: true }, collectible: { score: 1 } } },
};

describe("health and damage", () => {
  test("a bullet takes health, fires hit, and at 0 the target is dead: removed, its points scored, its drop spawned", () => {
    const s = arena([ship({ shooter: { projectile: "bolt", rate: 4, aim: -90 } }), rock("rock", 320, 100, { score: 7, drop: "coin" })], { prefabs: PREFABS });
    const w = run(s, "action:1s", 1.5);
    const hits = events(w, "hit");
    assert.deepEqual(hits.map((h) => [h.entity, h.amount, h.health, h.by]), [["rock", 1, 1, "ship"], ["rock", 1, 0, "ship"]]);
    assert.equal(events(w, "dead").length, 1);
    assert.equal(w.get("rock"), undefined);
    assert.equal(w.score, 7);
    assert.ok(w.entities.some((e) => e.collectible), "the drop is there");
    assert.equal(w.snapshot().alive?.enemy ?? 0, 0);
  });

  test("teams: an enemy's shots pass through enemies and hurt the player; the player's never hurt itself", () => {
    const s = arena(
      [
        ship({ shooter: { projectile: "bolt", rate: 10, aim: -90 } }, { x: 320, y: 400 }),
        rock("turret", 320, 100, { max: 99 }, { shooter: { projectile: "spark", rate: 2, aim: "target" } }),
        rock("buddy", 320, 250, { max: 5, team: "enemy" }),
      ],
      { prefabs: PREFABS },
    );
    const w = run(s, "", 4);
    assert.equal(w.get("buddy")!.health!.current, 5, "sparks fly through the turret's own team");
    assert.ok(w.get("ship")!.health!.current < 3, "and hit the ship");
    const fired = run(s, "action:0.5s", 0.6);
    assert.ok(events(fired, "hit").every((h) => h.entity !== "ship"), "the ship's bolts never hit the ship");
  });

  test("invulnerable time spaces the hits of something that stays in contact", () => {
    const thorn: EntityDef = { id: "thorn", components: { transform: { x: 320, y: 400 }, body: { type: "static", width: 40, height: 40, sensor: true }, damage: { amount: 1, to: ["player"] } } };
    const w = run(arena([ship(), thorn]), "", 2.6);
    assert.deepEqual(events(w, "hit").map((h) => h.frame), [1, 61, 121], "once a second, while invulnerable 1 s");
    const once = run(arena([ship(), { ...thorn, components: { ...thorn.components, damage: { amount: 1, once: true } } }]), "", 2.6);
    assert.equal(events(once, "hit").length, 1, "once: one hit per target, ever");
  });

  test("onZero: respawn sends a non-player home with full health; event leaves it at 0 for a script", () => {
    const thorn: EntityDef = { id: "thorn", components: { transform: { x: 100, y: 100 }, body: { type: "static", width: 30, height: 30, sensor: true }, damage: { amount: 5 } } };
    const respawner = rock("golem", 100, 100, { max: 2, onZero: "respawn" }, { body: { type: "kinematic", width: 30, height: 30, sensor: true, vx: 0 } });
    respawner.components.transform = { x: 300, y: 100 };
    respawner.components.body = { type: "kinematic", width: 30, height: 30, sensor: true, vx: -300 };
    thorn.components.damage = { amount: 5, to: ["enemy"] };
    const w = run(arena([thorn, respawner]), "", 0.75);
    assert.equal(events(w, "dead").length, 1);
    const golem = w.get("golem")!;
    assert.equal(golem.health!.current, 2, "full again");
    assert.ok(Math.abs(golem.transform.x - 300) < 10, "back home (and moving again)");

    const waiting = rock("statue", 100, 100, { onZero: "event" });
    const w2 = run(arena([thorn, waiting]), "", 0.2);
    assert.equal(w2.get("statue")!.health!.current, 0);
    assert.equal(w2.snapshot().entities.statue!.health, 0);
    assert.equal(w2.snapshot().alive?.enemy ?? 0, 0, "dead, though still there");
  });

  test("a player at 0 dies like from a hazard: a life lost, back at the start, full health; out of lives the game is over", () => {
    const spikes: EntityDef = { id: "spikes", components: { transform: { x: 400, y: 400 }, body: { type: "static", width: 40, height: 40, sensor: true }, damage: { amount: 3 } } };
    const { scene } = validateScene({ world: { width: 640, height: 480, gravity: 0, lives: 2 }, entities: [ship(), spikes] });
    const w = run(scene!, "right:0.5s", 0.6);
    const die = events(w, "die");
    assert.equal(die.length, 1);
    assert.equal(die[0]!.cause, "spikes");
    assert.equal(w.lives, 1);
    assert.equal(w.get("ship")!.health!.current, 3, "full again, and a moment of grace");
    more(w, "", 120);
    assert.equal(w.lost, true);
  });

  test("health.lose: the base falling ends the game", () => {
    const base = rock("base", 100, 100, { max: 1, team: "base", lose: true });
    const raider = rock("raider", 160, 100, { max: 1 }, { body: { type: "kinematic", width: 30, height: 30, sensor: true, vx: -120 }, damage: { amount: 1, to: ["base"] } });
    const w = run(arena([base, raider]), "", 1);
    assert.equal(w.lost, true);
    assert.equal(events(w, "gameover")[0]!.entity, "base");
  });

  test("hazard.damage hurts a player with health (spaced by its invulnerable time) and still kills one without", () => {
    const lava = (damage: number): EntityDef => ({ id: "lava", components: { transform: { x: 320, y: 400 }, body: { type: "static", width: 40, height: 40, sensor: true }, hazard: { damage } } });
    const hurt = run(arena([ship(), lava(1)]), "", 1.1);
    assert.equal(events(hurt, "hit").length, 2);
    assert.equal(hurt.deaths, 0);
    const old = run(arena([ship(), lava(0)]), "", 0.1);
    assert.ok(old.deaths >= 1 && events(old, "hit").length === 0, "damage 0 kills, as before");
    const plain = ship();
    delete plain.components.health;
    const bare = run(arena([plain, lava(1)]), "", 0.1);
    assert.ok(bare.deaths >= 1, "no health: killed outright");
  });

  test("knockback pushes the target away and holds it a moment against its own controls", () => {
    const ram: EntityDef = { id: "ram", components: { transform: { x: 290, y: 400 }, body: { type: "kinematic", width: 20, height: 20, sensor: true, vx: 60 }, damage: { amount: 1, knockback: 300, to: ["player"] } } };
    const w = run(arena([ship(), ram]), "left:1s", 0.2);
    const ship1 = w.get("ship")!;
    assert.ok(ship1.transform.x > 320, `pushed right despite holding left: ${ship1.transform.x}`);
  });
});

describe("projectiles", () => {
  const fire = (extra: Record<string, unknown>, prefab: Record<string, unknown> = {}, more: EntityDef[] = []) =>
    arena([ship({ shooter: { projectile: "bolt", rate: 1, aim: 0, ...extra } }, { x: 100, y: 240 }), ...more], {
      prefabs: { bolt: { components: { body: { type: "kinematic", width: 6, height: 6, sensor: true }, projectile: { speed: 300, life: 2, ...prefab }, damage: { amount: 1 } } } },
    });

  test("fly straight at their speed and disappear after their life", () => {
    const w = run(fire({}), "action:2f", 0.5);
    const bolt = w.entities.find((e) => e.projectile)!;
    assert.equal(bolt.body!.vx, 300);
    assert.ok(Math.abs(bolt.transform.x - (100 + 12 + 300 * 0.5)) < 6, "about half a second of flight: " + bolt.transform.x);
    more(w, "", 120);
    assert.equal(w.entities.filter((e) => e.projectile).length, 0);
  });

  test("leave the world and are gone", () => {
    const w = run(fire({}, { life: 10 }), "action:2f", 2.5);
    assert.equal(w.entities.filter((e) => e.projectile).length, 0);
  });

  test("stop at a wall, or bounce off it while they have bounces", () => {
    const stopped = run(fire({}, {}, [wall("wall", 300, 240, 20, 200)]), "action:2f", 1);
    assert.equal(stopped.entities.filter((e) => e.projectile).length, 0);
    const bounced = run(fire({}, { bounce: 1 }, [wall("wall", 300, 240, 20, 200)]), "action:2f", 1);
    const bolt = bounced.entities.find((e) => e.projectile)!;
    assert.ok(bolt.body!.vx < 0 && bolt.transform.x < 290, "coming back");
  });

  test("pierce passes through that many targets before it is used up", () => {
    const targets = [rock("a", 200, 240, { max: 5 }), rock("b", 260, 240, { max: 5 }), rock("c", 320, 240, { max: 5 })];
    const one = run(fire({}, {}, targets), "action:2f", 1);
    assert.deepEqual(events(one, "hit").map((h) => h.entity), ["a"]);
    const two = run(fire({}, { pierce: 1 }, targets), "action:2f", 1);
    assert.deepEqual(events(two, "hit").map((h) => h.entity), ["a", "b"]);
  });

  test("homing turns toward the nearest target it can hurt", () => {
    const off = [rock("high", 400, 120, { max: 5 })];
    const straight = run(fire({}, {}, off), "action:2f", 1.5);
    assert.equal(events(straight, "hit").length, 0);
    const homing = run(fire({}, { homing: 360 }, off), "action:2f", 1.5);
    assert.deepEqual(events(homing, "hit").map((h) => h.entity), ["high"]);
  });

  test("a dynamic projectile arcs under gravity (a grenade)", () => {
    const { scene } = validateScene({
      world: { width: 640, height: 480 },
      prefabs: { grenade: { components: { body: { type: "dynamic", width: 6, height: 6, sensor: true }, projectile: { speed: 300, life: 3 } } } },
      entities: [{ id: "thrower", components: { transform: { x: 100, y: 300 }, body: { type: "static", width: 20, height: 20 }, shooter: { projectile: "grenade", rate: 1, aim: -45, trigger: "always" } } }],
    });
    const w = new World(scene!);
    const ys: number[] = [];
    for (let i = 0; i < 40; i++) {
      w.step(new Set());
      const g = w.entities.find((e) => e.projectile);
      if (g) ys.push(g.transform.y);
    }
    const top = Math.min(...ys);
    assert.ok(ys.at(-1)! > top + 1, "up, then down");
  });
});

describe("shooters", () => {
  const prefabs = { prefabs: PREFABS };
  const angleOf = (e: { body?: { vx: number; vy: number } }) => Math.round((Math.atan2(e.body!.vy, e.body!.vx) * 180) / Math.PI);
  const shots = (w: World) => w.entities.filter((e) => e.projectile);

  test("a player fires while action is held, at its rate; anything else fires on its own", () => {
    const w = run(arena([ship({ shooter: { projectile: "bolt", rate: 4, aim: -90 } })], prefabs), "action:1s", 1);
    assert.equal(events(w, "shoot").length, 4, "0, 0.25, 0.5, 0.75 s");
    const idle = run(arena([ship({ shooter: { projectile: "bolt", rate: 4, aim: -90 } })], prefabs), "", 1);
    assert.equal(events(idle, "shoot").length, 0);
    const turret = run(arena([rock("turret", 100, 100, {}, { shooter: { projectile: "spark", rate: 2, aim: 0, delay: 0.5 } })], prefabs), "", 1.5);
    assert.deepEqual(events(turret, "shoot").map((e) => e.frame), [30, 60, 90], "after its delay, twice a second");
  });

  test("aim target leads a moving target (lead auto: anything but a player), so towers hit fast creeps", () => {
    const dart = { dart: { components: { body: { type: "kinematic", width: 6, height: 6, sensor: true }, projectile: { speed: 300, life: 2 }, damage: { amount: 1 } } } };
    const runner: Script = { update: ({ self }) => void (self.vx = 160) };
    const scene = (lead?: string) =>
      arena(
        [
          rock("tower", 320, 60, { team: "player" }, { shooter: { projectile: "dart", rate: 2, aim: "target", ...(lead ? { lead } : {}) } }),
          rock("creep", 60, 300, { max: 99, team: "enemy", invulnerable: 0 }, { script: { src: "runner.ts" } }),
        ],
        { prefabs: dart },
      );
    const scripts = new Map<string, Script>([["runner.ts", runner]]);
    const hits = (w: World) => events(w, "hit").filter((e) => e.entity === "creep").length;
    const led = run(scene(), "", 2.5, scripts);
    const straight = run(scene("never"), "", 2.5, scripts);
    assert.ok(hits(led) >= 4, `leading hits: ${hits(led)} of ${events(led, "shoot").length}`);
    assert.ok(hits(straight) < hits(led), `straight shots miss more: ${hits(straight)} vs ${hits(led)}`);
    assert.equal(run(scene(), "", 2.5, scripts).snapshot().entities.creep!.health, led.snapshot().entities.creep!.health, "deterministic");
  });

  test("aim facing follows the keys a player last pressed; stick only while held", () => {
    const facing = run(arena([ship({ shooter: { projectile: "bolt", rate: 1, aim: "facing" } })], prefabs), "up:3f, action:2f", 0.2);
    assert.equal(angleOf(shots(facing)[0]!), -90);
    const stick = run(arena([ship({ shooter: { projectile: "bolt", rate: 10, aim: "stick" } })], prefabs), "down+left+action:2f, wait:0.2s, action:2f", 0.3);
    assert.deepEqual(shots(stick).map(angleOf), [135, 135], "the facing it last had when no key is held");
  });

  test("aim target goes for the nearest thing it can hurt, and range waits until it is close", () => {
    const tower = rock("tower", 100, 100, { max: 9 }, { shooter: { projectile: "spark", rate: 1, aim: "target", range: 200 } });
    const far = run(arena([ship({}, { x: 500, y: 400 }), tower], prefabs), "", 1);
    assert.equal(events(far, "shoot").length, 0, "out of range");
    const near = run(arena([ship({}, { x: 220, y: 220 }), tower], prefabs), "", 0.1);
    const [spark] = shots(near);
    assert.equal(angleOf(spark!), 45);
  });

  test("aim pointer follows world.pointer once the game has one, facing until then", () => {
    const s = arena([ship({ shooter: { projectile: "bolt", rate: 1, aim: "pointer" } })], prefabs);
    const before = run(s, "action:2f", 0.1);
    assert.equal(angleOf(shots(before)[0]!), 0, "no pointer: facing (right)");
    const w = run(s, "action+move:320,100:2f", 0.05);
    assert.equal(angleOf(shots(w)[0]!), -90);
  });

  test("a pattern fans or rings its shots, and spin turns it between volleys", () => {
    const fan = run(arena([rock("boss", 320, 240, {}, { shooter: { projectile: "spark", rate: 1, aim: 90, pattern: { count: 3, spread: 60 } } })], prefabs), "", 0.05);
    assert.deepEqual(shots(fan).map(angleOf), [60, 90, 120]);
    const ring = run(arena([rock("boss", 320, 240, {}, { shooter: { projectile: "spark", rate: 1, aim: 0, pattern: { count: 4, spread: 360 } } })], prefabs), "", 0.05);
    assert.deepEqual(shots(ring).map(angleOf), [0, 90, -180, -90]);
    const spiral = run(arena([rock("boss", 320, 240, {}, { shooter: { projectile: "spark", rate: 2, aim: 0, pattern: { count: 1, spin: 60 } } })], prefabs), "", 0.55);
    assert.deepEqual(shots(spiral).map(angleOf), [1, 31], "turned by 30° in the half second between them");
  });

  test("hitscan hurts the first thing with health on the line, and a wall stops it", () => {
    const gun = { shooter: { hitscan: true, rate: 1, aim: 0, damage: 2 } };
    const w = run(arena([ship(gun, { x: 100, y: 240 }), rock("near", 300, 240, { max: 5 }), rock("far", 500, 240, { max: 5 })]), "action:2f", 0.1);
    assert.deepEqual(events(w, "hit").map((h) => [h.entity, h.amount]), [["near", 2]]);
    assert.equal(events(w, "shoot")[0]!.hit, "near");
    const blocked = run(arena([ship(gun, { x: 100, y: 240 }), wall("wall", 200, 240, 20, 100), rock("near", 300, 240, { max: 5 })]), "action:2f", 0.1);
    assert.equal(events(blocked, "hit").length, 0);
    assert.ok(Math.abs(events(blocked, "shoot")[0]!.tx! - 190) < 1, "the ray ends on the wall");
  });
});

describe("melee", () => {
  const brawler = (melee: Record<string, unknown> = {}, at = { x: 300, y: 240 }) => ship({ melee: { damage: 1, windup: 0.1, active: 0.1, recovery: 0.2, ...melee } }, at);

  test("a press winds up, strikes what is in front (once per swing), then recovers", () => {
    const w = run(arena([brawler(), rock("dummy", 340, 240, { max: 9 })]), "action:2f", 1);
    const [swing] = events(w, "swing");
    assert.equal(swing!.frame, 7, "after the windup's 6 frames");
    assert.deepEqual(events(w, "hit").map((h) => h.frame), [7], "one hit for one swing, though the strike lasts 6 frames");
    const behind = run(arena([brawler(), rock("dummy", 260, 240, { max: 9 })]), "action:2f", 1);
    assert.equal(events(behind, "hit").length, 0, "nothing behind it is struck");
    const turned = run(arena([brawler(), rock("dummy", 260, 240, { max: 9 })]), "left:2f, action:2f", 1);
    assert.equal(events(turned, "hit").length, 1, "until it turns round");
  });

  test("a press during a swing is kept and swings again as soon as it can", () => {
    const w = run(arena([brawler(), rock("dummy", 340, 240, { max: 9 })]), "action:2f, wait:4f, action:2f", 1.5);
    assert.deepEqual(events(w, "swing").map((s) => s.frame), [7, 32]);
  });

  test("anything else swings when a target is in reach", () => {
    const guard = rock("guard", 300, 240, { max: 9 }, { melee: { damage: 1, windup: 0, active: 0.1, recovery: 0.5 } });
    const w = run(arena([ship({}, { x: 340, y: 240 }), guard]), "", 0.5);
    assert.ok(events(w, "swing").length >= 1);
    assert.equal(w.get("ship")!.health!.current, 2);
  });
});

describe("spawners and follow", () => {
  const slime = { components: { body: { type: "kinematic", width: 16, height: 16, sensor: true }, health: { max: 1 } } };

  test("a spawner makes its prefab every so often, up to its count, waiting while max are alive", () => {
    const den = (spawner: Record<string, unknown>): EntityDef => ({ id: "den", components: { transform: { x: 100, y: 100 }, spawner: { prefab: "slime", ...spawner } } });
    const counted = run(arena([den({ every: 0.5, count: 3 })], { prefabs: { slime } }), "", 3);
    assert.deepEqual(events(counted, "spawn").map((e) => [e.frame, e.entity]), [[1, "den-1"], [31, "den-2"], [61, "den-3"]]);
    const capped = run(arena([den({ every: 0.1, max: 2 })], { prefabs: { slime } }), "", 2);
    assert.equal(events(capped, "spawn").length, 2);
    capped.entities.filter((e) => e.health).forEach((e) => (e.health!.current = 0));
    more(capped, "", 20);
    assert.equal(events(capped, "spawn").length, 4, "dead ones make room");
  });

  test("area scatters by the world's seed: the same every run, different with another seed", () => {
    const at = (seed: number) => {
      const s = arena([{ id: "den", components: { transform: { x: 300, y: 200 }, spawner: { prefab: "slime", every: 0.1, count: 5, area: { width: 200, height: 100 } } } }], { world: { width: 640, height: 480, gravity: 0, seed }, prefabs: { slime } });
      return events(run(s, "", 1), "spawn").map((e) => `${e.x.toFixed(2)},${e.y.toFixed(2)}`);
    };
    assert.deepEqual(at(1), at(1));
    assert.notDeepEqual(at(1), at(2));
    assert.ok(at(1).every((p) => {
      const [x, y] = p.split(",").map(Number);
      return x! >= 200 && x! <= 400 && y! >= 150 && y! <= 250;
    }));
  });

  test("follow walks a path point by point and does what end says", () => {
    const walker = (end: string): EntityDef => ({ id: "w", components: { transform: { x: 100, y: 100 }, body: { type: "kinematic", width: 10, height: 10, sensor: true }, follow: { path: [[200, 100], [200, 200]], speed: 100, end } } });
    const stop = run(arena([walker("stop")]), "", 3);
    assert.deepEqual([stop.get("w")!.transform.x, stop.get("w")!.transform.y].map(Math.round), [200, 200]);
    const gone = run(arena([walker("remove")]), "", 3);
    assert.equal(gone.get("w"), undefined);
    const loop = run(arena([walker("loop")]), "", 2.5);
    assert.ok(loop.get("w")!.transform.y < 200, "heading back to the first point");
  });

  test("follow to: walks around a wall to the entity", () => {
    const s = arena([
      wall("wall", 320, 240, 40, 300),
      { id: "base", components: { transform: { x: 500, y: 240 }, body: { type: "static", width: 30, height: 30, sensor: true } } },
      { id: "creep", components: { transform: { x: 140, y: 240 }, body: { type: "dynamic", width: 16, height: 16 }, follow: { to: "base", speed: 150 } } },
    ]);
    const w = run(s, "", 6);
    const creep = w.get("creep")!;
    assert.ok(Math.abs(creep.transform.x - 500) < 20 && Math.abs(creep.transform.y - 240) < 20, `${creep.transform.x}, ${creep.transform.y}`);
  });

  test("a spawner's path is walked by what it spawns", () => {
    const s = arena([{ id: "gate", components: { transform: { x: 50, y: 50 }, spawner: { prefab: "slime", count: 1, path: [[50, 300]] } } }], { prefabs: { slime } });
    const w = run(s, "", 4);
    assert.equal(Math.round(w.get("gate-1")!.transform.y), 300);
  });
});

describe("waves", () => {
  const grunt = { components: { body: { type: "kinematic", width: 16, height: 16, sensor: true }, health: { max: 1 } } };
  const thorn: EntityDef = { id: "thorn", components: { transform: { x: 100, y: 100 }, body: { type: "static", width: 60, height: 60, sensor: true }, damage: { amount: 1, to: ["enemy"] } } };
  const waves = [
    { name: "first", spawn: [{ prefab: "grunt", count: 2, every: 0.5, x: 100, y: 100 }] },
    { delay: 1, spawn: [{ prefab: "grunt", count: 1, from: "thorn" }], win: true },
  ];

  test("start in order: the next one a delay after the one before is cleared; clearing a win wave wins", () => {
    const w = run(arena([thorn], { prefabs: { grunt }, waves }), "", 3);
    assert.deepEqual(events(w, "wave").map((e) => [e.wave, e.name, e.frame]), [[1, "first", 1], [2, "", 32 + 60]]);
    assert.deepEqual(events(w, "waveclear").map((e) => [e.wave, e.last]), [[1, false], [2, true]]);
    assert.equal(w.won, true);
    assert.equal(w.snapshot().wave, 2);
  });

  test("what waves spawn has names tests can use: wave<n>-<prefab>-<k>, or the group's id", () => {
    const named = [
      { spawn: [{ prefab: "grunt", count: 2, every: 0.1, x: 500, y: 400 }, { prefab: "grunt", count: 1, x: 500, y: 300 }, { prefab: "grunt", id: "queen", x: 300, y: 300 }, { prefab: "grunt", id: "guard", count: 2, every: 0, x: 200, y: 300 }] },
    ];
    const w = run(arena([], { prefabs: { grunt }, waves: named }), "", 0.5);
    assert.deepEqual(events(w, "spawn").map((e) => e.entity).sort(), ["guard-1", "guard-2", "queen", "wave1-grunt-1", "wave1-grunt-2", "wave1-grunt-3"]);
    assert.ok(validateScene({ prefabs: { grunt }, waves: [{ spawn: [{ prefab: "grunt", id: "a b", x: 0, y: 0 }] }], entities: [] }).diagnostics.some((d) => d.path === "waves[0].spawn[0].id"));
  });

  test("at starts a wave on the clock, even while the one before is still out", () => {
    const timed = [{ spawn: [{ prefab: "grunt", x: 500, y: 400 }] }, { at: 1, spawn: [{ prefab: "grunt", x: 500, y: 300 }] }];
    const w = run(arena([], { prefabs: { grunt }, waves: timed }), "", 1.5);
    assert.deepEqual(events(w, "wave").map((e) => e.frame), [1, 60]);
    assert.equal(w.snapshot().alive!.enemy, 2);
    assert.equal(events(w, "waveclear").length, 0);
  });

  test("tests can assert wave, alive and health, and runTest lists the waves cleared", () => {
    const s = arena([thorn], { prefabs: { grunt }, waves });
    const result = runTest(s, { name: "plays through", duration: "3s", assert: ["wave == 2", "alive.enemy == 0", "won == true", "events.wave == 1 at 0.1s"] });
    assert.equal(result.pass, true, JSON.stringify(result.results));
    assert.deepEqual(result.waves, [1, 2]);
  });
});

describe("assertions", () => {
  test("health.<id>, alive.<team> and wave", () => {
    const s = arena([ship(), rock("rock", 100, 100)]);
    const w = run(s, "", 0.1);
    const check = (source: string) => evaluateAssertion(parseAssertion(source), w.snapshot(), w.events);
    assert.equal(check("health.ship == 3").pass, true);
    assert.equal(check("health.rock >= 2").pass, true);
    assert.equal(check("health.gone == 0").pass, true, "gone reads as 0");
    assert.equal(check("alive.enemy == 1").pass, true);
    assert.equal(check("alive.player == 1").pass, true);
    assert.equal(check("alive.ghosts == 0").pass, true);
    assert.match(check("wave == 1").message, /no "waves"/);
    const noHealth = new World(arena([wall("wall", 10, 10, 10, 10)]));
    assert.match(evaluateAssertion(parseAssertion("health.wall == 1"), noHealth.snapshot(), []).message, /no "health"/);
  });
});

describe("scripts", () => {
  test("world.damage, world.heal, world.alive, world.wave and self.health", () => {
    const seen: unknown[] = [];
    const medic: Script = {
      update({ world, self }) {
        if (world.frame === 2) seen.push(world.damage("rock", 1), self.health, world.alive("enemy"), world.wave);
        if (world.frame === 3) world.heal("rock", 5);
        if (world.frame === 4) seen.push(world.get("rock")!.health, world.get("rock")!.maxHealth, world.damage("rock", 9));
      },
    };
    const s = arena([{ id: "medic", components: { transform: { x: 0, y: 0 }, health: { max: 4 }, script: { src: "medic.ts" } } }, rock("rock", 100, 100, { max: 2 })]);
    const w = run(s, "", 0.1, new Map([["medic.ts", medic]]));
    assert.deepEqual(seen, [true, 4, 2, 0, 2, 2, true]);
    assert.equal(events(w, "dead").length, 1);
    assert.equal(events(w, "hit")[0]!.from, "medic");
  });
});

describe("games from before combat", () => {
  test("a script may still emit hit or shoot itself, and events.<name> counts it", () => {
    const old: Script = { update: ({ world }) => world.frame === 1 && world.emit("hit", { power: 2 }) };
    const s = arena([{ id: "old", components: { transform: { x: 0, y: 0 }, script: { src: "old.ts" } } }]);
    const result = runTest(s, { name: "old", duration: "0.1s", assert: ["events.hit == 1"] }, { scripts: new Map([["old.ts", old]]) });
    assert.equal(result.pass, true, JSON.stringify(result));
  });
});

describe("saving and determinism", () => {
  const bulletHell = () =>
    arena(
      [
        ship({ shooter: { projectile: "bolt", rate: 6, aim: -90 } }, { x: 320, y: 420 }),
        rock("boss", 320, 80, { max: 40 }, { shooter: { projectile: "spark", rate: 3, aim: "target", pattern: { count: 7, spread: 120, spin: 45 } }, follow: { path: [[150, 80], [490, 80]], speed: 90, end: "loop" }, body: { type: "kinematic", width: 40, height: 30, sensor: true } }),
        { id: "nest", components: { transform: { x: 320, y: 30 }, spawner: { prefab: "mite", every: 0.7, max: 4, area: { width: 300 }, path: [[320, 470]] } } },
        { ...ship(), id: "knight", components: { transform: { x: 100, y: 420 }, body: { type: "kinematic", width: 20, height: 20 }, melee: { damage: 1 }, health: { max: 3, team: "player" } } },
      ],
      {
        prefabs: { ...PREFABS, mite: { components: { body: { type: "kinematic", width: 12, height: 12, sensor: true }, health: { max: 1 }, damage: { amount: 1, to: ["player"], knockback: 120 }, follow: { speed: 60, end: "remove" } } } },
        waves: [{ spawn: [{ prefab: "mite", count: 4, every: 0.4, x: 200, y: 20, path: [[200, 470]] }] }, { delay: 0.5, spawn: [{ prefab: "mite", count: 3, every: 0.2, x: 440, y: 20, path: [[440, 470]] }] }],
      },
    );
  const inputs = "action+left:1s, action+right:1.5s, up+action:0.5s, down:0.5s, action+left:2s";

  test("the same inputs give the same fight, frame for frame", () => {
    const a = run(bulletHell(), inputs, 6);
    const b = run(bulletHell(), inputs, 6);
    assert.equal(JSON.stringify(a.snapshot()), JSON.stringify(b.snapshot()));
    assert.equal(JSON.stringify(a.events), JSON.stringify(b.events));
    assert.ok(events(a, "hit").length > 10 && events(a, "spawn").length > 5 && events(a, "wave").length >= 1, "a real fight: " + [events(a, "hit").length, events(a, "spawn").length, events(a, "wave").length]);
  });

  test("save and restore mid-fight give back the exact future", () => {
    const script = InputScript.parse(inputs);
    const reference = new World(bulletHell());
    for (let f = 0; f < 360; f++) reference.step(script.at(f));
    const world = new World(bulletHell());
    for (let f = 0; f < 150; f++) world.step(script.at(f));
    const save = world.save();
    const at = JSON.stringify(world.snapshot());
    for (let f = 150; f < 300; f++) world.step(new Set(["right", "action"]));
    world.restore(save);
    assert.equal(JSON.stringify(world.snapshot()), at);
    for (let f = 150; f < 360; f++) world.step(script.at(f));
    assert.equal(JSON.stringify(world.snapshot()), JSON.stringify(reference.snapshot()));
    assert.equal(JSON.stringify(world.events), JSON.stringify(reference.events));
    assert.deepEqual(world.entities.map((e) => [e.id, e.health?.current, e.shooter?.cooldown, e.melee?.phase, e.projectile?.left, e.follow?.index, e.spawner?.timer]), reference.entities.map((e) => [e.id, e.health?.current, e.shooter?.cooldown, e.melee?.phase, e.projectile?.left, e.follow?.index, e.spawner?.timer]));
  });

  test("scenes without combat snapshot exactly as before (no new keys)", () => {
    const w = run(arena([wall("wall", 10, 10, 10, 10)]), "", 0.1);
    assert.deepEqual(Object.keys(w.snapshot()), ["frame", "time", "score", "deaths", "won", "lost", "lives", "entities"]);
  });
});

describe("checking scenes", () => {
  const codes = (raw: unknown) => validateScene(raw).diagnostics.filter((d) => d.code !== "W_NO_PLAYER").map((d) => `${d.code} ${d.path}`);

  test("shooters: aim, a projectile that exists, a sane pattern", () => {
    const bad = codes({
      prefabs: { bolt: PREFABS.bolt },
      entities: [
        { id: "a", components: { transform: { x: 0, y: 0 }, shooter: { aim: "up" } } },
        { id: "b", components: { transform: { x: 0, y: 0 }, shooter: { projectile: "laser", aim: 45 } } },
        { id: "c", components: { transform: { x: 0, y: 0 }, shooter: { projectile: "bolt", pattern: { count: 0, spread: -5, spinn: 3 } } } },
      ],
    });
    assert.ok(bad.includes("E_INVALID_FIELD entities[0].components.shooter.aim"), bad.join("\n"));
    assert.ok(bad.includes("E_SHOOTER_NO_PROJECTILE entities[0].components.shooter.projectile"));
    assert.ok(bad.includes("E_UNKNOWN_PREFAB entities[1].components.shooter.projectile"));
    assert.ok(bad.includes("E_INVALID_FIELD entities[2].components.shooter.pattern.count"));
    assert.ok(bad.includes("E_INVALID_FIELD entities[2].components.shooter.pattern.spread"));
    assert.ok(bad.includes("W_UNKNOWN_FIELD entities[2].components.shooter.pattern.spinn"));
    assert.deepEqual(codes({ prefabs: { bolt: PREFABS.bolt }, entities: [{ id: "ok", components: { transform: { x: 0, y: 0 }, shooter: { projectile: "bolt", aim: -90 } } }] }), []);
  });

  test("a spawned prefab is checked as if it were placed: a broken bullet fails check, not the game", () => {
    const found = codes({
      prefabs: { bolt: { components: { body: { type: "static", width: 4, height: 4 }, projectile: { speed: "fast" } } } },
      entities: [{ id: "gun", components: { transform: { x: 0, y: 0 }, shooter: { projectile: "bolt" } } }],
    });
    assert.ok(found.includes("E_INVALID_FIELD prefabs.bolt.components.projectile.speed"), found.join("\n"));
    assert.ok(found.includes("E_PROJECTILE_STATIC prefabs.bolt.components.body.type"));
    assert.ok(found.includes("W_PROJECTILE_SOLID prefabs.bolt.components.body.sensor"));
  });

  test("spawners, follow and waves", () => {
    const found = codes({
      prefabs: { blob: { components: { body: { type: "static", width: 4, height: 4 } } } },
      waves: [
        { spawn: [{ prefab: "nope", x: 0, y: 0 }] },
        { spawn: [{ prefab: "blob", from: "nowhere" }] },
        { spawn: [{ prefab: "blob" }], at: -1 },
        { spawn: [{ prefab: "blob", x: 0, y: 0, path: [[1, 1]] }] },
        { spawn: [] },
      ],
      entities: [
        { id: "den", components: { transform: { x: 0, y: 0 }, spawner: { prefab: "ghost" } } },
        { id: "walker", components: { transform: { x: 0, y: 0 }, body: { width: 4, height: 4 }, follow: {} } },
      ],
    });
    for (const expected of [
      "E_UNKNOWN_PREFAB waves[0].spawn[0].prefab",
      "E_WAVE_FROM waves[1].spawn[0].from",
      "E_WAVE_FROM waves[2].spawn[0]",
      "E_INVALID_FIELD waves[2].at",
      "E_FOLLOW_NEEDS_MOVING_BODY waves[3].spawn[0].path",
      "E_WAVES waves[4].spawn",
      "E_UNKNOWN_PREFAB entities[0].components.spawner.prefab",
      "E_FOLLOW_NEEDS_MOVING_BODY entities[1].components.body.type",
      "W_FOLLOW_NOWHERE entities[1].components.follow",
    ]) {
      assert.ok(found.includes(expected), `${expected}\n${found.join("\n")}`);
    }
  });

  test("health and damage fields, and a hazard that is also damage", () => {
    const found = codes({
      entities: [
        { id: "a", components: { transform: { x: 0, y: 0 }, health: { max: 0, onZero: "explode" } } },
        { id: "b", components: { transform: { x: 0, y: 0 }, body: { width: 4, height: 4, sensor: true }, hazard: {}, damage: { to: [""] } } },
      ],
    });
    assert.ok(found.includes("E_INVALID_FIELD entities[0].components.health.max"), found.join("\n"));
    assert.ok(found.includes("E_INVALID_FIELD entities[0].components.health.onZero"));
    assert.ok(found.includes("W_HAZARD_AND_DAMAGE entities[1].components"));
    assert.ok(found.includes("E_INVALID_FIELD entities[1].components.damage.to"));
  });

  test("an enemy nothing can hurt, and the waves it makes unwinnable", () => {
    const scene = {
      prefabs: { tank: { components: { health: { max: 5 } } }, bolt: { components: { damage: { to: ["robot"] } } } },
      waves: [{ spawn: [{ prefab: "tank", x: 0, y: 0 }] }],
      entities: [{ id: "hero", components: { platformer: {}, shooter: { projectile: "bolt" } } }],
    };
    assert.deepEqual(unkillableTeams(scene, false), [{ team: "enemy", ids: ["prefab tank"] }]);
    assert.deepEqual(unwinnableWaves(scene, false), [{ wave: 1, prefabs: ["tank"], team: "enemy" }]);
    assert.deepEqual(unkillableTeams(scene, true), [], "a script can kill anything");
    const armed = { ...scene, prefabs: { ...scene.prefabs, bolt: { components: { damage: {} } } } };
    assert.deepEqual(unkillableTeams(armed, false), []);
  });
});

describe("tools", () => {
  test("players with a weapon get its button on screen and in fuzz and solve", () => {
    const { scene } = validateScene({ prefabs: PREFABS, entities: [ship({ shooter: { projectile: "bolt" } })] });
    assert.ok(actionsUsed([scene!]).includes("action"));
    const w = new World(scene!);
    assert.ok(defaultChoices(w.get("ship")!).some((c) => c.includes("action") && c.includes("up")));
    const platformer = new World(validateScene({ world: { gravity: 1800 }, entities: [{ id: "p", components: { transform: { x: 0, y: 0 }, body: { type: "dynamic", width: 10, height: 10 }, platformer: {}, melee: {} } }] }).scene!);
    assert.ok(defaultChoices(platformer.get("p")!).some((c) => c.includes("action") && c.includes("right")));
  });
});

describe("scripts and shooters (v1.0)", () => {
  test("world.spawn makes a prefab that fires its own prefab", () => {
    const prefabs = { ...PREFABS, turret: { components: { body: { type: "kinematic", width: 20, height: 20 }, health: { max: 2 }, shooter: { projectile: "spark", rate: 4, aim: 90 } } } };
    const maker: Script = { start: ({ world }) => void world.spawn({ prefab: "turret", components: { transform: { x: 320, y: 100 } } }) };
    const s = arena([{ id: "maker", components: { transform: { x: 0, y: 0 }, script: { src: "maker.ts" } } }], { prefabs });
    const w = run(s, "", 0.6, new Map([["maker.ts", maker]]));
    assert.ok(events(w, "shoot").length >= 2);
  });

  test("a script changes its shooter: a boss's second phase", () => {
    const phases: Script = {
      update({ self }) {
        if (self.health! <= 5 && self.shooter!.pattern.count === 1) {
          self.shooter!.pattern.count = 5;
          self.shooter!.pattern.spread = 90;
          self.shooter!.rate = 2;
        }
      },
    };
    const boss = rock("boss", 320, 240, { max: 10 }, { shooter: { projectile: "spark", rate: 1, aim: 90 }, script: { src: "boss.ts" } });
    const w = new World(arena([boss], { prefabs: PREFABS }), { scripts: new Map([["boss.ts", phases]]) });
    simulate(w, InputScript.parse(""), 2);
    const live = () => w.entities.filter((e) => e.projectile && !e.removed).length;
    const before = live();
    w.get("boss")!.health!.current = 5;
    simulate(w, InputScript.parse(""), 70);
    assert.equal(w.get("boss")!.shooter!.pattern.count, 5);
    assert.equal(w.get("boss")!.shooter!.rate, 2);
    assert.ok(live() >= before + 5, `${before} then ${live()}`);
  });

  test("bad shooter changes are refused with a reason", () => {
    const bad = (change: (shooter: NonNullable<import("../src/index.ts").ScriptEntity["shooter"]>) => void): string => {
      const s = arena([rock("boss", 320, 240, {}, { shooter: { projectile: "spark", rate: 1, aim: 90 }, script: { src: "b.ts" } })], { prefabs: PREFABS });
      try {
        run(s, "", 0.05, new Map([["b.ts", { start: ({ self }) => change(self.shooter!) } satisfies Script]]));
      } catch (error) {
        return String(error);
      }
      return "";
    };
    assert.match(bad((g) => (g.projectile = "missile")), /does not exist.*bolt/);
    assert.match(bad((g) => ((g as { aim: unknown }).aim = "up")), /facing/);
    assert.match(bad((g) => ((g as { shots: number }).shots = 3)), /can't be changed/);
    assert.match(bad((g) => (g.rate = 0)), /above 0/);
  });
});
