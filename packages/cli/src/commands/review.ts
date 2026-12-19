import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { findPlayer, fuzz, gridPuzzle, InputScript, isSoundPreset, measureWindows, physicsEngineName, runTest, solveGridPuzzle, unkillableTeams, World, type SceneDef, type Script, type TestCase, type TestResult, type WorldOptions } from "@ludra/core";
import { colorsOfProject, hasLeftPalette, missingFromDirection, offPalette, readDirection, templateDirection } from "../direction.ts";
import { listTemplates } from "./new.ts";
import { paint } from "../format.ts";
import { collectFeedback } from "./feedback.ts";
import { describeMark } from "./replay.ts";
import { captureScreenshots, findBrowser } from "../headless.ts";
import { decodePng } from "../png.ts";
import { closeEnough, isClear, measurePresence, TINY_SHARE, type Presence } from "../readability.ts";
import { listScenes, loadGame, loadProject, type Game, type Project } from "../project.ts";
import { reviewShipping } from "../shipping.ts";
import { reviewMotion } from "../motion-review.ts";
import { areAlike, averageProfile, hueOverlap, hueProfile, repeatedTiles } from "../variety.ts";

/**
 * `ludra review`: the signs of a slop game, found automatically. Where `check`
 * asks "is it valid?" and `test` asks "does it work?", review asks "is it
 * finished?": proven, felt, styled and named. Issues should be fixed before a
 * game is called done; ideas are worth considering.
 */

type Area = "proof" | "fair" | "feel" | "looks" | "readable" | "players" | "shipping" | "identity";
type Level = "issue" | "idea";

export interface Finding {
  level: Level;
  area: Area;
  code: string;
  /** The scene or file it is about. */
  where: string;
  message: string;
  fix: string;
}

const AREAS: Record<Area, string> = {
  proof: "Proof: is it shown to work?",
  fair: "Fair: can a person beat it, and can it never trap them?",
  feel: "Feel: does every moment answer the player?",
  looks: "Looks: does it have a style of its own?",
  readable: "Readable: can a player see what matters?",
  players: "Players: what did people say when they played it?",
  shipping: "Shipping: will it run well where players are, phones included?",
  identity: "Identity: is it a game, or a project folder?",
};

/** Events players cause or feel directly: silence on these reads as unfinished. */
const IMPORTANT_EVENTS = new Set(["collect", "die", "stomp", "win", "gameover", "checkpoint", "jump", "spot", "talk", "pickup", "lap", "finish", "boost", "note", "hit", "dead", "wave"]);
const LISTED = 5;

interface SceneInfo {
  label: string;
  game: Game;
  results: TestResult[];
  /** The test case behind each result. */
  cases: TestCase[];
  /** Listed in ludra.json's "testScenes": only tests play it, so it isn't reviewed as a level. */
  testOnly: boolean;
}

export async function review(dir: string, options: { json?: boolean; strict?: boolean; fast?: boolean }): Promise<number> {
  const project = loadProject(dir);
  const findings: Finding[] = [];
  const add = (level: Level, area: Area, code: string, where: string, message: string, fix: string) =>
    findings.push({ level, area, code, where, message, fix });

  // Load every scene; review only makes sense for a game that passes check.
  const scenes: SceneInfo[] = [];
  for (const label of listScenes(project)) {
    const { game, diagnostics } = await loadGame(project, label);
    if (!game) {
      const errors = diagnostics.filter((d) => d.severity === "error").length;
      add("issue", "proof", "R_CHECK_FAILS", label, `The scene has ${errors} error(s), so it can't be reviewed.`, "Run `ludra check` and fix them first.");
      continue;
    }
    scenes.push({ label, game, results: [], cases: [], testOnly: project.config.testScenes.includes(label) });
  }

  const tests = readTests(project);
  for (const problem of tests.problems) add("issue", "proof", "R_TESTS_UNREADABLE", problem.file, problem.message, "Fix the JSON in that test file.");
  for (const c of tests.cases) {
    const scene = scenes.find((s) => s.label === (c.scene ?? project.entryLabel));
    if (!scene) continue;
    scene.results.push(runTest(scene.game.scene, c, { scripts: scene.game.scripts }));
    scene.cases.push(c);
  }

  if (tests.cases.length === 0) {
    add("issue", "proof", "R_NO_TESTS", "tests/", "There are no tests, so nothing shows the game works.", 'Add tests/gameplay.test.json, starting with one that proves a level can be won: "won == true", "deaths == 0".');
  }
  const failing = scenes.flatMap((s) => s.results.filter((r) => !r.pass).map((r) => `"${r.name}"`));
  if (failing.length > 0) {
    add("issue", "proof", "R_FAILING_TESTS", "tests/", `${failing.length} test(s) fail: ${list(failing)}.`, "Run `ludra test` and fix the game (not the test) until they pass.");
  }

  for (const name of project.config.testScenes) {
    if (!scenes.some((s) => s.label === name) && !listScenes(project).includes(name)) {
      add("issue", "proof", "R_UNKNOWN_TEST_SCENE", "ludra.json", `"testScenes" lists ${name}, which isn't a scene of this game.`, `Scenes: ${list(listScenes(project))}. Paths are relative to the folder with ludra.json.`);
    }
  }
  // Levels: every scene but the ones only tests play.
  const levels = scenes.filter((s) => !s.testOnly);
  // A button shared by several scenes (an inventory bar) is seen once a test clicks it in any of them.
  const clickedAnywhere = new Set(scenes.flatMap((s) => s.results.flatMap((r) => r.clicked ?? [])));
  for (const scene of levels) {
    reviewScene(project, scene, tests.cases.length > 0, add, clickedAnywhere);
    reviewFairness(scene, add, !options.fast);
    reviewMotion(scene.label, scene.game.scene, scene.game.scripts, scene.results, tests.cases.length > 0, add);
  }
  if (!options.fast) await reviewReadability(project, levels, add);
  reviewDirection(project, add);
  reviewPlayers(project, add);
  await reviewShipping(project, levels.map((s) => ({ label: s.label, scene: s.game.scene, scripts: s.game.scripts, cases: s.cases })), add);

  // Identity.
  const folder = basename(project.dir);
  if (project.config.name === "untitled" || project.config.name === folder) {
    add("idea", "identity", "R_FOLDER_NAME", "ludra.json", `The game is called "${project.config.name}", the name of its folder.`, 'Give it a real title in ludra.json ("name"), the one players will see.');
  }

  const issues = findings.filter((f) => f.level === "issue").length;
  const ideas = findings.length - issues;
  if (options.json) {
    console.log(JSON.stringify({ ok: issues === 0, issues, ideas, findings }, null, 2));
  } else {
    print(project, findings, issues, ideas);
  }
  return options.strict && issues > 0 ? 1 : 0;
}

/**
 * What people said while playing, on the game as it is now: a mark on an older version may be
 * about something already changed. Only `ludra feedback` shows those.
 */
function reviewPlayers(project: Project, add: Add): void {
  const { sessions, scenes } = collectFeedback(project);
  if (sessions === 0) {
    add("idea", "players", "R_NO_PLAYTEST", "recordings/", "Nobody has played this game yet, as far as Ludra knows.", "Have a person play it with `ludra dev` and mark moments with 1 2 3 4 N, then read `ludra feedback`.");
    return;
  }
  for (const scene of scenes) {
    for (const crash of scene.crashes) {
      if (crash.count > crash.older) add("issue", "proof", "R_PLAYER_CRASH", scene.scene, `A player's run crashed: ${crash.error}`, `See it with \`${crash.replay}\`, and keep it fixed with --test.`);
    }
    const felt = scene.marks.filter((m) => m.kind !== "great" && m.count > m.older);
    if (felt.length > 0) {
      const count = felt.reduce((sum, m) => sum + m.count - m.older, 0);
      add("idea", "players", "R_PLAYER_MARKS", scene.scene, `Players marked ${count} moment${count === 1 ? "" : "s"} on this version: ${list(felt.map((m) => describeMark(m.kind)))}.`, "Read `ludra feedback`, see each moment with its command, and change the game there.");
    }
    const loved = scene.marks.filter((m) => m.kind === "great" && m.count > m.older);
    if (loved.length > 0) {
      add("idea", "players", "R_PLAYER_LOVED", scene.scene, `Players loved ${loved.reduce((sum, m) => sum + m.count - m.older, 0)} moment(s) here.`, "Keep them as they are, and make more of what worked. `ludra feedback` has where.");
    }
  }
}

function reviewScene(project: Project, info: SceneInfo, hasTests: boolean, add: (level: Level, area: Area, code: string, where: string, message: string, fix: string) => void, clickedAnywhere: ReadonlySet<string>): void {
  const { label, game, results } = info;
  const { scene, scripts } = game;
  const sources = scriptSources(project, scene);
  const hooksOf = (src: string) => Object.keys(scripts.get(src) ?? {}) as (keyof Script)[];
  const uses = (hook: keyof Script) => scene.entities.some((e) => e.components.script && hooksOf(String(e.components.script.src)).includes(hook));

  // ---------------------------------------------------------------- proof
  const code = [...sources.values()];
  const canWin = scene.entities.some((e) => e.components.goal) || code.some((c) => /\bwin\(\s*\)/.test(c));
  // A room you only pass through is done when a test leaves it (world.goto) the right way.
  const canLeave = code.some((c) => /\bgoto\(/.test(c));
  // "Without dying" only means something where the player can die.
  const deadly = canDie(scene, code);
  const proves = (r: TestResult, ...needed: RegExp[]) => r.pass && needed.every((re) => r.results.some((a) => re.test(a.source.replace(/\s+/g, " "))));
  const unharmed = deadly ? [/^deaths == 0\b/] : [];
  const proven = results.some((r) => proves(r, /^won == true\b/, ...unharmed) || (canLeave && r.events.includes("goto") && proves(r, ...unharmed)));
  if (canWin && hasTests && !proven) {
    const what = canLeave ? "won (or, for a room you pass through, left)" : "won";
    add("issue", "proof", "R_NO_WIN_PROOF", label, `No passing test proves this scene can be ${what}${deadly ? " without dying" : ""}.`, `Add a test with a full route and "won == true"${deadly ? ', "deaths == 0"' : ""}${canLeave ? " (or one that walks out through world.goto)" : ""}. For long routes, write a small autopilot (see the skill).`);
  }

  // A mechanic is tested when an assertion names one of its entities or the events it emits.
  const asserted = results.flatMap((r) => r.results.map((a) => a.source)).join("\n");
  for (const [src, code] of sources) {
    const hooks = hooksOf(src);
    if (!hooks.some((h) => h === "start" || h === "update" || h === "touch")) continue; // only draws
    const ids = scene.entities.filter((e) => e.components.script?.src === src).map((e) => e.id);
    const emitted = [...code.matchAll(/\bemit\(\s*["'`]([^"'`]+)["'`]/g)].map((m) => m[1]!);
    const mentioned = ids.some((id) => asserted.includes(`${id}.`)) || emitted.some((name) => asserted.includes(`events.${name}`));
    if (hasTests && !mentioned) {
      add("issue", "proof", "R_UNTESTED_MECHANIC", label, `${src} (on ${list(ids)}) has no test that checks what it does.`, `Add a test that isolates it and asserts its effect: ${ids[0] ? `"${ids[0]}.state.<key> == ..."` : ""}${emitted[0] ? ` or "events.${emitted[0]} >= 1"` : ""}.`);
    }
  }

  // Someone to talk to that no test talks to: nobody has read the conversation through.
  const talkedTo = new Set(results.flatMap((r) => r.talked ?? []));
  const unheard = scene.entities.filter((e) => e.components.dialogue && !talkedTo.has(e.id)).map((e) => e.id);
  if (hasTests && unheard.length > 0) {
    add("issue", "proof", "R_UNTESTED_DIALOGUE", label, `No test talks to ${list(unheard)}, so nobody has played the conversation through.`, `Add a test that walks up, presses action and picks the choices (e.g. "inputs": "right:0.5s, action:2f, wait:0.2s, action:2f, down:2f, action:2f"), asserting "events.talk >= 1" and the flags or items it sets ("flags.<name> == ...").`);
  }

  // Waves no test plays through: nobody knows they can be beaten.
  const clearedWaves = new Set(results.filter((r) => r.pass).flatMap((r) => r.waves ?? []));
  const unplayed = (scene.waves ?? []).map((_, i) => i + 1).filter((n) => !clearedWaves.has(n));
  if (hasTests && unplayed.length > 0) {
    add("issue", "proof", "R_UNTESTED_WAVE", label, `No passing test clears wave${unplayed.length === 1 ? "" : "s"} ${list(unplayed.map(String))}, so nobody has shown ${unplayed.length === 1 ? "it" : "they"} can be beaten.`, `Add a test that plays through (an autopilot script, or inputs that fire and dodge) and asserts "events.waveclear >= ${Math.max(...unplayed)}" and "alive.enemy == 0".`);
  }
  // Something with health nothing can hurt: an enemy that can't be killed, a wave that never ends.
  const scripted = [...sources.values()].some((code) => /\b(damage|kill|destroy)\(/.test(code));
  for (const { team, ids } of unkillableTeams(scene, scripted)) {
    add("issue", "fair", "R_UNKILLABLE", label, `Nothing can hurt the "${team}" team (${list(ids)}): no bullet, sword, spike or script deals damage to it, so it can never be killed.`, `Give the player a way: a "shooter" whose projectile has "damage", a "melee", or "damage" with "to": ["${team}"]. Or, if it is meant to be invulnerable, remove its "health".`);
  }

  // A button no test presses: nobody has seen what it does.
  const clicked = new Set(results.flatMap((r) => r.clicked ?? []));
  const unpressed = scene.entities.filter((e) => e.components.ui?.type === "button" && e.components.ui.visible !== false && !clicked.has(e.id) && !clickedAnywhere.has(e.id)).map((e) => e.id);
  if (hasTests && unpressed.length > 0) {
    add("issue", "proof", "R_UNCLICKED_BUTTON", label, `No test clicks ${list(unpressed)}, so nobody has seen what ${unpressed.length === 1 ? "it does" : "they do"}.`, `Add a test that clicks it on the screen ("inputs": "click:screen:<x>,<y>", the middle of the button) and asserts its effect ("events.click >= 1" and what it changes).`);
  }

  // A grid puzzle whose goal can't be reached: the exact search tried every arrangement.
  const grid = reviewGridPuzzle(game.scene, game.scripts);
  if (grid) add("issue", "fair", "R_PUZZLE_UNSOLVABLE", label, grid, "Run `ludra solve` to see it, and move a crate, a wall or a target until it says SOLVED.");

  // ---------------------------------------------------------------- feel
  const fired = new Set(results.flatMap((r) => r.events));
  const drawn = [...sources.values()].flatMap((code) => [...code.matchAll(/\brecent\(\s*["'`]([^"'`]+)["'`]/g)].map((m) => m[1]!));
  // Nothing lands where nothing falls: a top-down world bumping into things isn't a landing.
  const falls = scene.world?.gravity !== 0;
  const silent = [...fired].filter((name) => name !== "goto" && !(name === "land" && !falls) && !scene.effects?.[name] && !drawn.includes(name));
  const important = silent.filter((name) => IMPORTANT_EVENTS.has(name));
  if (important.length > 0) {
    add("issue", "feel", "R_SILENT_EVENT", label, `These events happen in play but nothing answers them: ${list(important)}.`, 'Give each an "effects" entry (particles in the source\'s color, a sound, shake for big moments) or react to it in a draw hook with ctx.recent("<name>").');
  }
  const minor = silent.filter((name) => !IMPORTANT_EVENTS.has(name));
  if (minor.length > 0) {
    add("idea", "feel", "R_QUIET_EVENT", label, `These events have no feedback yet: ${list(minor)}.`, "Small touches (a puff on land, a blip on bounce, a flash for custom events) make a game feel alive.");
  }
  const mute = Object.entries(scene.effects ?? {}).filter(([name, effect]) => IMPORTANT_EVENTS.has(name) && effect && !effect.sound).map(([name]) => name);
  if (mute.length > 0) {
    add("idea", "feel", "R_NO_SOUND", label, `These effects have no sound: ${list(mute)}.`, 'Give each a sound of the game\'s own ("sounds") or play one from a sound hook.');
  }
  const ownSounds = Object.keys(scene.sounds ?? {}).length > 0 || uses("sound");
  const effectSounds = Object.values(scene.effects ?? {}).map((effect) => effect?.sound).filter((sound): sound is string => typeof sound === "string" && sound !== "");
  if (!ownSounds && effectSounds.length > 0 && effectSounds.every((sound) => isSoundPreset(sound))) {
    add("issue", "feel", "R_STOCK_SOUNDS", label, "Every sound is a built-in preset, the same beeps as every other Ludra game.", 'Design the game\'s own sounds in "sounds" (tone and noise layers, "vary" so repeats differ) to fit its world: wood, metal, magic, slime. Run `ludra components sounds`.');
  }
  if (!scene.music && !uses("sound")) {
    add("issue", "feel", "R_NO_MUSIC", label, "The game has no music.", 'Write music that fits the mood: "music" with tracks of notes (a bass line, a melody, drums), an audio file, or adaptive music in a sound hook. Run `ludra components sounds`.');
  }

  // ---------------------------------------------------------------- looks
  // ui elements (buttons, text, bars) are the game's own interface too.
  if (!uses("drawUI") && !scene.entities.some((e) => e.components.ui)) {
    add("issue", "looks", "R_DEFAULT_HUD", label, "It uses the engine's default HUD and end screens.", "Write a drawUI hook: show what matters in this game (lives as hearts, crystals as icons, a meter), a title card and a win screen, in a font that fits the mood.");
  } else if ((!scene.fonts || Object.keys(scene.fonts).length === 0) && ![...sources.values()].some((code) => code.includes("pixelText"))) {
    add("idea", "looks", "R_SYSTEM_FONT", label, "The interface uses the system font.", 'Load a display font that fits the mood: "fonts": { "<Family>": "google" }.');
  }
  if (scene.world?.dimensions === 3) {
    review3DLooks(scene, uses("render"), hooksOf, label, add);
  } else {
    review2DLooks(scene, hooksOf, label, add);
    for (const { image, cells } of repeatedTiles(project.dir, scene)) {
      add("issue", "looks", "R_REPEATED_TILES", label, `${image} repeats ${cells} times in solid blocks: the eye finds that grid at once.`, `Draw 2 or 3 more cells of the same size that join up, and list them: a sprite's "variants", or "variants" in a tilemap legend entry.`);
    }
  }
  if (!scene.postfx && !uses("render")) {
    add("idea", "looks", "R_NO_POSTFX", label, "No post-processing.", 'A finishing shader ("postfx") ties a look together: bloom for anything that glows, a grade for mood, scanlines for arcade. In 3D, a render hook can run three.js post-processing (ctx.addon, ctx.setRender).');
  }
  if (!scene.name) {
    add("idea", "identity", "R_UNNAMED_SCENE", label, "The scene has no name.", 'Add "name" (e.g. "Crystal Grove") to the scene.');
  }
}

/**
 * Frames of random play per scene (sessions plus the softlock searches), looking for crashes and
 * softlocks. A fixed amount of work rather than a few seconds, so a busy machine finds what an idle
 * one does. Rapier's frames cost about ten times arcade's, so it gets fewer: each takes a few
 * seconds on an ordinary machine.
 */
const FUZZ_WORK: Record<string, number> = { arcade: 200_000, rapier: 25_000, rapier3d: 25_000 };
/** Only a safety net for a scene whose frames are far slower than usual: normally never reached. */
const FUZZ_MAX_SECONDS = 60;

/**
 * Fair: the win test's route, press by press, must leave a person room to be a little early or
 * late; random play must never crash a script or trap the player where it can neither win nor die.
 */
function reviewFairness(info: SceneInfo, add: Add, play: boolean): void {
  const { label, game, results, cases } = info;
  const make = () => new World(game.scene, { scripts: game.scripts });
  const route = winRoute(results, cases);
  const inputs = route >= 0 ? cases[route]?.inputs : undefined;
  if (inputs) {
    const script = InputScript.parse(inputs);
    const frames = Array.from({ length: script.totalFrames }, (_, f) => script.at(f));
    const windows = measureWindows(make, frames, (w) => w.won);
    const at = (frame: number) => `${(frame / 60).toFixed(2)}s`;
    const exact = windows.filter((w) => w.width <= 2);
    if (exact.length > 0) {
      add("issue", "fair", "R_FRAME_PERFECT", label, `In "${results[route]!.name}", ${list(exact.map((w) => `the ${w.action} at ${at(w.frame)} (${w.width} frame${w.width === 1 ? "" : "s"}${w.why ? `: ${w.why}` : ""})`))} must be pressed on the exact frame: no person can.`, "Give the move room: a shorter gap, a wider ledge, coyote time, a slower hazard. Run `ludra solve` to see whether another route is easier.");
    }
    const tight = windows.filter((w) => w.width > 2 && w.width <= 6);
    if (tight.length > 0) {
      add("idea", "fair", "R_TIGHT_TIMING", label, `In "${results[route]!.name}", ${list(tight.map((w) => `the ${w.action} at ${at(w.frame)} (${w.width} frames)`))} only work${tight.length === 1 ? "s" : ""} within 0.1 s.`, "Fine for a hard moment, unfair early on. Widen it where the level is meant to be easy.");
    }
  }
  if (!play) return;
  let result;
  try {
    const until = Date.now() + FUZZ_MAX_SECONDS * 1000;
    const work = FUZZ_WORK[physicsEngineName(game.scene)] ?? FUZZ_WORK.rapier;
    result = fuzz(make, { sessions: 200, seconds: 30, work, deadline: () => Date.now() > until });
  } catch {
    return; // no player: nothing to play
  }
  for (const crash of result.crashes) {
    add("issue", "proof", "R_CRASH", label, `Random play crashes a script: ${crash.message}`, `Reproduce it with ludra play --inputs "${crash.inputs}" and fix the script.`);
  }
  for (const loop of result.deathLoops) {
    add("issue", "fair", "R_DEATH_LOOP", label, `The player can die again and again at (${Math.round(loop.x)}, ${Math.round(loop.y)}): ${loop.deaths} deaths in a row to ${loop.cause}, each within half a second of the last.`, `See it with ludra play --inputs "${loop.inputs}". Respawn somewhere safe, give a moment of grace after respawning ("invulnerable"), or make what killed them stop hunting.`);
  }
  for (const trap of result.softlocks) {
    const where = `(${trap.x}, ${trap.y}${trap.z !== undefined ? `, ${trap.z}` : ""})`;
    add("issue", "fair", "R_SOFTLOCK", label, `The player can get stuck at ${where}: from there the game can't be won, and nothing kills them.`, `See it with ludra play --inputs "${trap.inputs}" --screenshot end. Give a way out (a ladder, a spring, a lower ledge) or make it cost a life (a hazard, a fall limit).`);
  }
}

/** Why a grid puzzle can't be solved, when the exact search proves it can't; undefined otherwise. */
function reviewGridPuzzle(scene: SceneDef, scripts: WorldOptions["scripts"]): string | undefined {
  const world = new World(scene, { scripts });
  const { puzzle } = gridPuzzle(world.entities, world.gridDef, world.turns);
  if (!puzzle) return undefined;
  const found = solveGridPuzzle(puzzle, { budget: 500_000 });
  if (found.solved || !found.exhausted) return undefined;
  return `The puzzle can't be solved: every one of its ${found.states} reachable arrangements was tried, and none ${puzzle.targets.length > 0 ? "puts a crate on every target" : "reaches the goal"}.`;
}

/** The first passing test that wins, whose inputs are a real way through the scene. */
function winRoute(results: TestResult[], cases: TestCase[]): number {
  // A person's recorded run isn't the level's intended route, and may start with a carry.
  return results.findIndex((r, i) => r.pass && !cases[i]?.recording && r.results.some((a) => /^won == true\b/.test(a.source.replace(/\s+/g, " "))));
}

interface Subject {
  name: string;
  ids: string[];
  level: Level;
  fix: string;
}

/** What a player has to pick out of a frame, and how much it matters when they can't. */
function subjectsOf({ game }: SceneInfo): Subject[] {
  const withComponent = (name: "hazard" | "goal" | "collectible") => game.scene.entities.filter((e) => e.components[name]).map((e) => e.id);
  // In first person the player is the camera: there is no one on screen to pick out.
  const firstPerson = game.scene.entities.some((e) => e.components.camera3d?.mode === "firstPerson");
  const player = firstPerson ? undefined : findPlayer(new World(game.scene, { scripts: game.scripts }))?.id;
  const subjects: Subject[] = [
    { name: "The player", ids: player ? [player] : [], level: "issue", fix: "Give the player a color or outline that stands out from every background it crosses, or a light of its own." },
    { name: "The hazards", ids: withComponent("hazard"), level: "issue", fix: "What hurts must be seen in time: a warning color no safe thing uses, a glow, a dark outline." },
    { name: "The goal", ids: withComponent("goal"), level: "idea", fix: "Make the place to reach stand out: a brighter color, a glow, a beacon." },
    { name: "The collectibles", ids: withComponent("collectible"), level: "idea", fix: "Make them catch the eye: a brighter color, a glow, a sparkle." },
  ];
  return subjects.filter((s) => s.ids.length > 0);
}

/**
 * Readable: draws moments along the route with and without each thing that matters, so the
 * difference is exactly where it is on screen and what is behind it. A thing is only called
 * unclear if it is unclear at half the moments it's on screen or more; passing a dark corner is fine.
 */
async function reviewReadability(project: Project, scenes: SceneInfo[], add: Add): Promise<void> {
  if (scenes.length === 0) return;
  if (!findBrowser()) {
    add("idea", "readable", "R_NOT_LOOKED", "frames", "Nobody looked at the frames: no Chrome, Edge or Chromium was found.", "Install one, or set LUDRA_BROWSER, to have review measure what a player can see.");
    return;
  }
  const profiles: { label: string; hue: number[] }[] = [];
  for (const info of scenes) {
    const subjects = subjectsOf(info);
    if (subjects.length === 0) continue;
    const route = winRoute(info.results, info.cases);
    const inputs = (route >= 0 ? info.cases[route]?.inputs : undefined) ?? "";
    const length = InputScript.parse(inputs).totalFrames;
    const frames = [...new Set([MOMENT, ...[1, 2].map((n) => Math.max(MOMENT, Math.floor((length * n) / 3)))])];
    let captured;
    try {
      captured = await captureScreenshots(project, { scene: info.label, inputs, frames, hide: subjects.map((s) => s.ids) });
    } catch (err) {
      add("idea", "readable", "R_NOT_LOOKED", info.label, `Could not draw the scene to measure it: ${(err as Error).message}`, "Run `ludra play --screenshot end` to see what goes wrong.");
      continue;
    }
    const decoded = (png: string) => decodePng(Buffer.from(png.slice(png.indexOf(",") + 1), "base64"));
    const seen: Presence[][] = subjects.map(() => []);
    const hues: number[][] = [];
    for (const frame of captured.frames) {
      let before = decoded(frame.png);
      hues.push(hueProfile(before));
      frame.without!.forEach(({ png, after }, i) => {
        const whole = decoded(after);
        seen[i]!.push(measurePresence(before, decoded(png), whole));
        before = whole;
      });
    }
    profiles.push({ label: info.label, hue: averageProfile(hues) });
    subjects.forEach((subject, i) => {
      const moments = seen[i]!.filter((p) => p.pixels > 0);
      if (subject.name === "The player" && moments.length === 0) {
        add("issue", "readable", "R_PLAYER_NOT_DRAWN", info.label, "The player can't be seen in the frames measured: it is off screen, or the same color as what's behind it.", "Keep the player in view with a camera that follows it, and draw it in a color that stands out.");
      }
      if (moments.length === 0) return;
      // A player missing from a moment is as hard to find as one that blends in.
      const measured = subject.name === "The player" ? seen[i]! : closeEnough(moments);
      const unclear = measured.filter((p) => !isClear(p));
      if (unclear.length * 2 >= measured.length) {
        const best = unclear.reduce((a, b) => (b.contrast > a.contrast ? b : a));
        add(subject.level, "readable", "R_LOW_CONTRAST", info.label, `${subject.name} ${subject.name.endsWith("s") ? "blend into what's behind them" : "blends into what's behind it"} (contrast ${best.contrast.toFixed(2)}:1).`, subject.fix);
      }
      if (subject.name === "The player" && moments.every((p) => p.share < TINY_SHARE)) {
        add("idea", "readable", "R_TINY_PLAYER", info.label, `The player covers only ${(moments[0]!.share * 100).toFixed(2)}% of the screen.`, "Move the camera closer or make the character bigger: it should be easy to find at a glance.");
      }
    });
  }
  // Each level a place of its own: the same colors all the way through read as one long level.
  profiles.forEach((level, i) => {
    const twin = profiles.slice(0, i).find((other) => areAlike(hueOverlap(level.hue, other.hue)));
    if (twin) add("idea", "looks", "R_ALIKE_LEVELS", level.label, `It looks like ${twin.label}: their colors overlap ${Math.round(hueOverlap(level.hue, twin.hue) * 100)}%.`, "Give each level its own theme from game.md's palette: a wall color, an accent, a light. A player should know where they are from one frame.");
  });
}

/** Looks that come from a decision: game.md says what this game is, and the art is held to its palette. */
function reviewDirection(project: Project, add: Add): void {
  const direction = readDirection(project.dir);
  if (!direction) {
    add("issue", "looks", "R_NO_DIRECTION", "game.md", "Nothing says what this game means to look like, so its look is whatever came easiest.", 'Write game.md before more art: "## Promise" (what a player remembers), then "## Look" with "- style:", "- type:" and "- palette:". Choose them for this game: a low window with "pixelated" gives a tighter look than smooth SVG at full size.');
    return;
  }
  // A game just made from a template still has its folder's name (an idea of its own): it is the
  // template's in every way, game.md included. Once it is named, game.md should be its own too.
  const named = project.config.name !== "{{name}}" && project.config.name !== basename(project.dir);
  const template = named ? templateDirection(project.dir, listTemplates()) : undefined;
  if (template) {
    add("issue", "identity", "R_TEMPLATE_DIRECTION", "game.md", `game.md is still the ${template} template's: its promise and look describe that game, not this one.`, 'Rewrite game.md for this game: "## Promise" (what a player remembers) and "## Look" (style, type, palette), then hold the art to it.');
  }
  const missing = missingFromDirection(direction);
  if (missing.length > 0) {
    add("issue", "looks", "R_THIN_DIRECTION", "game.md", `game.md hasn't decided: ${list(missing)}.`, "Decide them for this game, then make the art agree.");
    return;
  }
  const measured = offPalette(colorsOfProject(project.dir), direction.palette!);
  if (hasLeftPalette(measured)) {
    add("idea", "looks", "R_OFF_PALETTE", "game.md", `${measured.off.length} of ${measured.weighed} colors in the art are in no palette of game.md: ${list(measured.off)}.`, "Bring them to the palette, or change the palette in game.md if the art found something better.");
  }
}

/** The first moment measured: late enough for a title card to have started fading. */
const MOMENT = 60;
type Add = (severity: "issue" | "idea", area: Area, code: string, where: string, message: string, fix: string) => void;

/** 2D: a painted backdrop, and art instead of flat colored shapes. */
function review2DLooks(scene: SceneDef, hooksOf: (src: string) => (keyof Script)[], label: string, add: Add): void {
  const hasBackdrop =
    scene.entities.some((e) => (e.components.sprite && Number(e.components.sprite.layer ?? 0) < 0) || (!e.components.body && e.components.script && hooksOf(String(e.components.script.src)).includes("draw")));
  if (!hasBackdrop) {
    add("issue", "looks", "R_FLAT_BACKDROP", label, "Behind the game there is only a flat background color.", "Paint a backdrop: a sprite on layer -1 (sky, hills, floor tiles) or an entity with only a draw hook (gradients, a sun, stars, parallax).");
  }
  const plain = scene.entities
    // An invisible sprite (opacity 0: a hotspot's size) isn't seen as a shape at all.
    .filter((e) => e.components.sprite && !e.components.sprite.image && e.components.sprite.opacity !== 0 && !(e.components.script && hooksOf(String(e.components.script.src)).includes("draw")))
    .map((e) => e.id);
  if (plain.length > 0) {
    add("issue", "looks", "R_PLAIN_SHAPES", label, `${plain.length} entit${plain.length === 1 ? "y is" : "ies are"} drawn as flat colored shapes: ${list(plain)}.`, "Give them SVG art (sprite.image) or a draw hook.");
  }
}

/** 3D: its own light and sky, things you can see, and materials chosen for them. */
function review3DLooks(scene: SceneDef, rendersItself: boolean, hooksOf: (src: string) => (keyof Script)[], label: string, add: Add): void {
  if (!scene.entities.some((e) => e.components.light)) {
    add("issue", "looks", "R_DEFAULT_LIGHTING", label, "The scene has no lights of its own, so it gets the engine's default sky and sun.", 'Light it for its mood: a "directional" sun (warm at dusk, cold at night), a "hemisphere" fill in the sky\'s colors, "point" lights on torches and crystals.');
  }
  if (!scene.environment?.sky && !rendersItself) {
    add("issue", "looks", "R_DEFAULT_SKY", label, "Behind the world is the engine's default sky.", 'Give it a sky that fits: "environment": { "sky": ["<top>", "<horizon>"], "fog": { ... } }, or paint one in a render hook.');
  }
  const visible = (e: SceneDef["entities"][number]) => e.components.mesh || (e.components.script && hooksOf(String(e.components.script.src)).includes("render"));
  const invisible = scene.entities.filter((e) => e.components.body && !e.components.body.sensor && !visible(e)).map((e) => e.id);
  if (invisible.length > 0) {
    add("idea", "looks", "R_INVISIBLE_BODIES", label, `${invisible.length} solid bod${invisible.length === 1 ? "y has" : "ies have"} no mesh, so players can't see them: ${list(invisible)}.`, 'Give each a "mesh" (or draw it in a render hook), unless it is meant to be an invisible wall.');
  }
  const DEFAULT_COLOR = "#c8ccd6";
  const meshes = scene.entities.filter((e) => e.components.mesh);
  const plain = meshes.filter((e) => (e.components.mesh!.color ?? DEFAULT_COLOR) === DEFAULT_COLOR && !e.components.mesh!.texture).map((e) => e.id);
  if (plain.length > 0) {
    add("issue", "looks", "R_DEFAULT_MATERIALS", label, `${plain.length} mesh${plain.length === 1 ? " uses" : "es use"} the default grey material: ${list(plain)}.`, "Choose a material for each: color, roughness and metalness (stone, grass, metal, crystal), emissive for what glows, or a texture.");
  }
}

/**
 * Whether the player can die here at all: something hurts (a hazard, damage that reaches the
 * player), it can fall out of the world, or a script kills or damages. Where nothing can, a win
 * "without dying" is just a win.
 */
function canDie(scene: SceneDef, code: readonly string[]): boolean {
  const all = [...scene.entities.map((e) => e.components), ...Object.values(scene.prefabs ?? {}).map((p) => (p as { components?: Record<string, any> }).components ?? {})] as Record<string, any>[];
  const hurtsPlayer = (damage: { to?: unknown } | undefined) => !!damage && (!Array.isArray(damage.to) || damage.to.length === 0 || damage.to.includes("player"));
  if (all.some((c) => c.hazard || hurtsPlayer(c.damage))) return true;
  if (code.some((c) => /\b(kill|damage|killPlayer)\(/.test(c))) return true;
  // Falling: any world with gravity (2D falls off the bottom; 3D below world.fallLimit).
  return scene.world?.gravity !== 0;
}

/** Source code of the scripts a scene uses, by path. */
function scriptSources(project: Project, scene: SceneDef): Map<string, string> {
  const sources = new Map<string, string>();
  for (const e of scene.entities) {
    const src = e.components.script?.src;
    if (typeof src !== "string" || sources.has(src)) continue;
    const file = resolve(project.dir, src);
    if (existsSync(file)) sources.set(src, readFileSync(file, "utf8"));
  }
  return sources;
}

function readTests(project: Project): { cases: TestCase[]; problems: { file: string; message: string }[] } {
  const dir = join(project.dir, "tests");
  const cases: TestCase[] = [];
  const problems: { file: string; message: string }[] = [];
  if (!existsSync(dir)) return { cases, problems };
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".test.json")).sort()) {
    try {
      const parsed = JSON.parse(readFileSync(join(dir, file), "utf8"));
      if (!Array.isArray(parsed.tests)) throw new Error('expected { "tests": [...] }');
      cases.push(...parsed.tests);
    } catch (err) {
      problems.push({ file: `tests/${file}`, message: `Could not read it: ${(err as Error).message}` });
    }
  }
  return { cases, problems };
}

function list(items: string[]): string {
  return items.length <= LISTED ? items.join(", ") : `${items.slice(0, LISTED).join(", ")} and ${items.length - LISTED} more`;
}

function print(project: Project, findings: Finding[], issues: number, ideas: number): void {
  console.log(paint("bold", `Review of ${project.config.name}`));
  for (const area of Object.keys(AREAS) as Area[]) {
    const inArea = findings.filter((f) => f.area === area).sort((a, b) => (a.level === b.level ? 0 : a.level === "issue" ? -1 : 1));
    console.log(`\n${paint("bold", AREAS[area])}`);
    if (inArea.length === 0) {
      console.log(paint("green", "  ✓ nothing to flag"));
      continue;
    }
    for (const f of inArea) {
      const mark = f.level === "issue" ? paint("red", "✗") : paint("yellow", "○");
      console.log(`  ${mark} ${paint("dim", `[${f.where}]`)} ${f.message}`);
      console.log(`    ${paint("dim", "→")} ${f.fix}`);
    }
  }
  const summary = `\n${issues} issue(s), ${ideas} idea(s).`;
  if (issues === 0) {
    console.log(paint("green", `${summary} Nothing marks this as unfinished.${ideas > 0 ? " The ideas are worth a look." : ""}`));
    console.log(`That means it isn't broken, not that it's good. Look at the frames: do they keep the promise in game.md?`);
  }
  else console.log(paint("red", `${summary} Fix the issues before calling the game done.`));
}
