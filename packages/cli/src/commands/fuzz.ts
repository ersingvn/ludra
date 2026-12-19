import { FPS, fuzz as play, parseDuration, unwinnableWaves, World, type FuzzFinding, type FuzzResult } from "@ludra/core";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fixed, paint } from "../format.ts";
import { CliError, loadProject, requireGame } from "../project.ts";
import { parse, positiveInteger, searchTime } from "./solve.ts";

export interface FuzzCommandOptions {
  scene?: string;
  sessions?: string;
  time?: string;
  seconds?: string;
  seed?: string;
  "no-softlocks"?: boolean;
  json?: boolean;
}

/** Events every click causes: not news about what the clicks did. */
const QUIET = new Set(["click", "press", "release", "hover", "unhover"]);

/** Death places shown per cause. */
const PLACES_SHOWN = 3;

/** `ludra fuzz`: random play that finds crashes, softlocks and where players die. Exit 1 on crashes or softlocks. */
export async function fuzz(dir: string, options: FuzzCommandOptions): Promise<number> {
  const project = loadProject(dir);
  const { scene, scripts } = await requireGame(project, options.scene);
  const seconds = parse("--time", () => searchTime(options.time ?? "60s"));
  const sessions = options.sessions === undefined ? undefined : positiveInteger("--sessions", options.sessions);
  const perSession = options.seconds === undefined ? undefined : parse("--seconds", () => parseDuration(options.seconds!));
  const seed = options.seed === undefined ? undefined : positiveInteger("--seed", options.seed);

  const started = Date.now();
  const ends = started + seconds * 1000;
  let result: FuzzResult;
  try {
    result = play(() => new World(scene, { scripts }), {
      deadline: () => Date.now() > ends,
      sessions,
      seconds: perSession,
      seed,
      // The first search for a win gets as long as solve would: softlocks mean nothing until it wins.
      startBudget: 2_000_000,
      startDeadline: () => Date.now() > started + (seconds * 1000) / 3,
      ...(options["no-softlocks"] ? { softlocks: false } : {}),
    });
  } catch (err) {
    throw new CliError((err as Error).message);
  }
  const elapsed = (Date.now() - started) / 1000;
  // Waves with an enemy nothing can hurt can never be cleared, whatever anyone plays.
  const sources = [...scripts.keys()].map((src) => {
    try {
      return readFileSync(join(project.dir, src), "utf8");
    } catch {
      return "";
    }
  });
  const unwinnable = unwinnableWaves(scene, sources.some((code) => /\b(damage|kill|destroy)\(/.test(code)));
  // A level that can't be won is as broken as one that crashes.
  const failed = result.crashes.length > 0 || result.softlocks.length > 0 || result.deathLoops.length > 0 || result.winnable === false || unwinnable.length > 0;
  /** Whether a softlock search ran: only for a goal to reach, once a win from the start was found. */
  const softlocksChecked = !options["no-softlocks"] && result.hasGoal && result.winnable === true;

  if (options.json) {
    console.log(JSON.stringify({ ...result, ...(scene.waves ? { unwinnableWaves: unwinnable } : {}), seconds: Math.round(elapsed * 100) / 100 }, null, 2));
    return failed ? 1 : 0;
  }

  const where = relative(process.cwd(), project.dir).replaceAll("\\", "/") || ".";
  const lines = [
    `Played ${result.sessions} random sessions: ${result.frames.toLocaleString("en-US")} frames in ${fixed(elapsed)}s, ` +
      `${result.cells.toLocaleString("en-US")} distinct places, ${result.wins} lucky ${result.wins === 1 ? "win" : "wins"}.` +
      (result.outOfTime ? paint("yellow", ` Stopped by --time ${options.time ?? "60s"}; give it longer to play more.`) : ""),
  ];

  for (const crash of result.crashes) {
    lines.push("", `${paint("red", "✗ CRASH")} ${crash.message}`);
    lines.push(`  at ${place(crash)} after ${time(crash.frame)}. Reproduce it:`);
    lines.push(`  ludra play ${where} --inputs "${crash.inputs}"`);
  }

  for (const trap of result.softlocks) {
    lines.push("", `${paint("red", "✗ SOFTLOCK")} at ${place(trap)}: the player can get here (after ${time(trap.frame)}) but can never win from here, and doesn't die.`);
    lines.push(`  ludra play ${where} --inputs "${trap.inputs}" --screenshot end`);
    lines.push(`  ${paint("cyan", "fix:")} give the player a way out (a ladder, a spring, a ledge low enough to jump) or make falling there cost a life (a hazard or world.fallLimit).`);
  }

  for (const loop of result.deathLoops) {
    lines.push("", `${paint("red", "✗ DEATH LOOP")} at ${place(loop)}: the player died ${loop.deaths} times in a row there, each within ${fixed(0.5, 1)}s of the last (to ${loop.cause}). That is a trap, not difficulty.`);
    lines.push(`  ludra play ${where} --inputs "${loop.inputs}" --duration ${fixed(loop.frame / FPS + 2, 1)}s`);
    lines.push(`  ${paint("cyan", "fix:")} give the player room to recover: respawn somewhere safe (a checkpoint away from it), a moment of grace after respawning ("invulnerable"), or a hazard that stops hunting after a kill.`);
  }

  if (result.winnable === false) {
    lines.push("", `${paint("red", "✗ UNWINNABLE")}: the level can't be won from the start, so softlocks weren't looked for.`);
    lines.push(`  Run \`ludra solve ${where}\` to see the closest a player gets.`);
  } else if (result.winnable === undefined && !options["no-softlocks"] && result.hasGoal && !result.chart && !result.pointer) {
    lines.push("", paint("yellow", "Softlocks weren't checked: the first search for a win ran out of budget (or can't steer this player). Run `ludra solve`; once it wins, fuzz looks for softlocks."));
  }
  if (!result.hasGoal && result.wins === 0 && !result.chart) {
    lines.push("", paint("dim", "Random play never won. Normal for a game won by skill (a match, a fight, a run of waves): prove a win with a test whose inputs come from an autopilot (see the skill's \"Finding winning inputs\"), asserting \"won == true\"."));
  }
  if (result.wins > 0 && result.sessions > 0 && result.wins / result.sessions >= 0.25) {
    lines.push("", paint("yellow", `Random play won ${result.wins} of ${result.sessions} sessions: if a win should take skill or a plan, it is too easy.`));
  }

  for (const wave of unwinnable) {
    lines.push("", `${paint("red", "✗ UNWINNABLE WAVE")} ${wave.wave}: it spawns ${wave.prefabs.map((p) => `"${p}"`).join(", ")} (team "${wave.team}"), and nothing in the game can hurt that team.`);
    lines.push(`  ${paint("cyan", "fix:")} give the player a weapon that reaches it (a "shooter" whose projectile has "damage", a "melee"), or "damage" with "to": ["${wave.team}"].`);
  }
  if (result.waves) {
    lines.push("", paint("bold", "Waves") + paint("dim", " (random play: reached / cleared; a careless player rarely clears hard ones)"));
    for (const w of result.waves) {
      const note = w.reached > 0 && w.cleared === 0 ? paint("dim", "  never cleared by chance: prove it with a test") : w.reached >= 20 && w.cleared >= 0.9 * w.reached ? paint("yellow", "  cleared by random play almost every time: too easy?") : "";
      lines.push(`  wave ${w.wave}: ${w.reached} / ${w.cleared}${note}`);
    }
  }
  if (result.pointer) {
    const p = result.pointer;
    lines.push("", paint("bold", "Pointer and grid") + paint("dim", ` ${p.clicks} clicks, ${p.drags} drags, ${p.moves} grid moves`));
    if (p.deadEnds > 0 && p.deadEnd) {
      lines.push(`  ${p.deadEnds} dead ${p.deadEnds === 1 ? "end" : "ends"} reached: arrangements the puzzle can't be solved from (normal in a push puzzle, with undo and R to restart). One:`);
      lines.push(`  ludra play ${where} --inputs "${p.deadEnd.inputs}" --screenshot end`);
    }
    const caused = Object.entries(p.events).filter(([name]) => !QUIET.has(name)).sort((a, b) => b[1] - a[1]);
    lines.push(`  what the clicks did: ${caused.length > 0 ? caused.slice(0, 8).map(([name, n]) => `${name} ×${n}`).join(", ") : "nothing but clicks"}`);
    if (p.drags === 0 && p.clicks > 0) lines.push(paint("dim", "  no drags: nothing here has clickable.drag or clickable.select"));
  }
  if (result.chart) {
    const c = result.chart;
    lines.push("", paint("bold", "Rhythm") + paint("dim", ` random mashing of ${c.lanes.join(", ")} against ${c.notes} notes`));
    lines.push(`  hits ${Math.round(c.hit * 100)}% of the notes on average, ${Math.round(c.best * 100)}% at best; ${c.wins} of ${result.sessions} sessions cleared the chart${c.wins > 0 ? paint("yellow", ": mashing passes, so raise \"clear\" or tighten the timing") : ""}.`);
    lines.push(paint("dim", "  `ludra solve` plays the chart note by note and prints it as a test."));
  }

  if (result.deaths.length > 0) {
    lines.push("", paint("bold", "Where players die") + paint("dim", " (deaths are difficulty, not bugs)"));
    for (const d of result.deaths) {
      const places = d.places.slice(0, PLACES_SHOWN).map((p) => `${place(p)} ×${p.count}`);
      lines.push(`  ${d.cause} ×${d.count}${places.length ? `: most at ${places.join(", ")}` : ""}`);
    }
  }

  if (!failed && result.winnable !== false) lines.push("", paint("green", softlocksChecked ? "✓ No crashes, softlocks or death loops found." : `✓ No crashes or death loops found${result.hasGoal && !result.pointer && !result.chart ? " (softlocks not checked)" : ""}.`));
  console.log(lines.join("\n"));
  return failed ? 1 : 0;
}

function place(p: Pick<FuzzFinding, "x" | "y" | "z">): string {
  return p.z === undefined ? `(${Math.round(p.x)}, ${Math.round(p.y)})` : `(${round(p.x)}, ${round(p.y)}, ${round(p.z)})`;
}

function time(frame: number): string {
  return `${fixed(frame / FPS, 2)}s`;
}

function round(n: number): string {
  return String(Math.round(n * 10) / 10);
}

