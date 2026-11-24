import { FPS, InputScript, pathShape, World, type SceneDef, type Script, type TestResult } from "@ludra/core";

/**
 * `ludra review` for v1.0 motion: races and rhythm charts. A race needs opponents that can get
 * round (a driver stuck on a wall is a race nobody loses), a test that wins it, and a chart has to
 * sit on the beat of its music, or the game feels wrong however well it plays.
 */

type Report = (level: "issue" | "idea", area: "proof" | "fair" | "feel", code: string, where: string, message: string, fix: string) => void;

/** Longest a race is simulated to see the opponents finish. */
const RACE_LIMIT_SECONDS = 300;

export function reviewMotion(label: string, scene: SceneDef, scripts: Map<string, Script>, results: readonly TestResult[], hasTests: boolean, add: Report): void {
  reviewRace(label, scene, scripts, results, hasTests, add);
  reviewChart(label, scene, results, hasTests, add);
}

function reviewRace(label: string, scene: SceneDef, scripts: Map<string, Script>, results: readonly TestResult[], hasTests: boolean, add: Report): void {
  const is3D = scene.world?.dimensions === 3;
  const track = scene.entities.find((e) => e.components.track && Number(e.components.track.laps ?? 3) > 0);
  if (!track) return;
  const t = track.components.track as { points: number[][]; loop?: boolean; laps?: number; countdown?: number };
  const drivers = scene.entities.filter((e) => e.components.driver && e.components.vehicle && (!e.components.driver.track || e.components.driver.track === track.id));
  const player = scene.entities.find((e) => e.components.vehicle && !e.components.driver);
  const asserted = results.flatMap((r) => r.results.map((a) => a.source)).join("\n");

  if (drivers.length === 0) {
    add("idea", "fair", "R_RACE_ALONE", label, `Nobody races the player on track "${track.id}": it is a time trial.`, 'Add opponents: vehicles with "driver": { "skill": 0.8 } (two or three, of different skill), or make it a time trial on purpose with a target lap time in drawUI.');
  } else {
    // Run the race with nobody at the player's wheel: every driver should get round.
    let world: World;
    try {
      world = new World(scene, { scripts });
    } catch {
      return;
    }
    const shape = pathShape(t.points, t.loop !== false, is3D);
    const laps = t.loop === false ? 1 : Number(t.laps ?? 3);
    const slowest = Math.min(...drivers.map((d) => Number(d.components.vehicle!.maxSpeed ?? (is3D ? 28 : 420))));
    const seconds = Math.min(RACE_LIMIT_SECONDS, Number(t.countdown ?? 0) + 20 + (laps * shape.length) / Math.max(1e-6, slowest * 0.25));
    const nothing = InputScript.parse("");
    const frames = Math.round(seconds * FPS);
    const finished = new Set<string>();
    try {
      for (let i = 0; i < frames && finished.size < drivers.length; i++) {
        world.step(nothing.at(world.frame));
        for (const e of world.events) if (e.type === "finish") finished.add(e.entity);
        if (world.lost || world.won) break;
      }
    } catch {
      return; // A crashing script is fuzz's and test's to report.
    }
    const stuck = drivers.map((d) => d.id).filter((id) => !finished.has(id));
    if (stuck.length === drivers.length) {
      add("issue", "fair", "R_RACE_NO_FINISHER", label, `No opponent finishes track "${track.id}" in ${Math.round(seconds)}s: they get stuck or miss a gate.`, `Watch them: \`ludra play --duration ${Math.round(seconds)}s --watch ${drivers[0]!.id}\`. Widen the track's corners or its "width", move walls off the line, or lay more points through tight turns.`);
    } else if (stuck.length > 0) {
      add("issue", "fair", "R_RACE_STUCK_DRIVER", label, `${stuck.join(", ")} never finish track "${track.id}" in ${Math.round(seconds)}s.`, `Watch them with \`ludra play --watch ${stuck[0]}\`: a wall on the line, a gate they miss, or a skill too low for a corner.`);
    }
  }

  if (player && hasTests) {
    const winsRace = results.some((r) => r.pass && r.results.some((a) => /^(won == true|race\.[\w-]+\.place\s*(==|<=|<))/.test(a.source.replace(/\s+/g, " "))));
    if (!winsRace) {
      add("issue", "proof", "R_RACE_UNPROVEN", label, `No passing test drives a winning race on track "${track.id}".`, "Run `ludra solve`: it drives the best line it can find and prints it as a test (\"won == true\"), with the lap times a good player can reach.");
    }
    if (drivers.length > 0 && !/race\.|events\.(lap|finish)/.test(asserted)) {
      add("idea", "proof", "R_RACE_UNCHECKED", label, "No test checks the race itself (laps, places).", 'Assert on it: "race.player.place == 1", "race.rival.lap == 3", "events.finish >= 2".');
    }
  }
}

/** Notes should land on the beat grid of the music they are played to. */
function reviewChart(label: string, scene: SceneDef, results: readonly TestResult[], hasTests: boolean, add: Report): void {
  const conductor = scene.entities.find((e) => e.components.beat);
  if (!conductor) return;
  const beat = conductor.components.beat as { bpm?: number; notes?: { beat?: number }[]; chart?: Record<string, string>; steps?: number };
  const music = typeof scene.music === "object" && scene.music ? scene.music : undefined;
  const musicTempo = music && music.src === undefined ? (music.tempo ?? 110) : undefined;
  if (beat.bpm && musicTempo !== undefined && beat.bpm !== musicTempo) {
    add("issue", "feel", "R_CHART_OFF_BEAT", label, `The beat runs at ${beat.bpm} BPM but the music at ${musicTempo}: every note drifts off the music.`, `Leave the beat's "bpm" out (it then follows the music) or set it to ${musicTempo}.`);
  }
  const offGrid = (beat.notes ?? []).filter((n) => typeof n.beat === "number" && Math.abs(n.beat * 4 - Math.round(n.beat * 4)) > 1e-6);
  if (offGrid.length > 0) {
    add("issue", "feel", "R_CHART_OFF_BEAT", label, `${offGrid.length} note(s) fall between sixteenths (e.g. beat ${offGrid[0]!.beat}): players feel them as off the beat.`, "Put notes on whole beats, halves or quarters (beat 4, 4.5, 4.75), or on the steps of a chart string.");
  }
  if (hasTests && (beat.notes?.length || Object.keys(beat.chart ?? {}).length) && !results.some((r) => r.pass && r.results.some((a) => /^notes\./.test(a.source)))) {
    add("issue", "proof", "R_CHART_UNTESTED", label, "No passing test plays the chart.", 'Add a test that presses on the beat and asserts "notes.miss == 0" (and one that misses on purpose: "notes.miss >= 1"). `ludra play` prints each note\'s judgement.');
  }
}
