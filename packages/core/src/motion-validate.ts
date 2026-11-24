/**
 * `ludra check` for v1.0 motion: vehicles, drivers, tracks, paths, the beat and flight. Field types
 * and defaults are checked from the component table like everything else; this is what the table
 * can't say (what needs what, ids that must exist, numbers that only make sense in a range).
 */
type Report = (code: string, path: string, message: string, fix?: string) => void;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const CONTROLLERS = ["platformer", "topdown", "character", "vehicle", "flight"] as const;
const LANES = ["left", "right", "up", "down", "jump", "action"];

export function validateMotion(entities: readonly unknown[], is3D: boolean, error: Report, warn: Report): void {
  const tracks = new Map<string, { laps: number }>();
  entities.forEach((entity) => {
    if (!isObject(entity) || typeof entity.id !== "string" || !isObject(entity.components)) return;
    const t = entity.components.track;
    if (isObject(t)) tracks.set(entity.id, { laps: typeof t.laps === "number" ? t.laps : 3 });
  });
  const firstRace = [...tracks.values()].some((t) => t.laps > 0);

  entities.forEach((entity, i) => {
    if (!isObject(entity) || !isObject(entity.components)) return;
    const c = entity.components;
    const path = `entities[${i}]`;
    const label = typeof entity.id === "string" && entity.id !== "" ? `"${entity.id}"` : path;
    const body = isObject(c.body) ? c.body : undefined;
    const bodyType = body?.type ?? "static";

    const controllers = CONTROLLERS.filter((name) => name in c);
    if (controllers.length > 1 && controllers.some((name) => name === "vehicle" || name === "flight")) {
      error("E_TWO_CONTROLLERS", `${path}.components`, `Entity ${label} has ${controllers.map((n) => `"${n}"`).join(" and ")}, which would fight over its movement.`, "Keep one controller per entity.");
    }

    const vehicle = isObject(c.vehicle) ? c.vehicle : undefined;
    if (vehicle) {
      if (body && bodyType !== "dynamic") {
        error("E_VEHICLE_NEEDS_DYNAMIC_BODY", `${path}.components.body.type`, `Entity ${label} has "vehicle" but its body is "${String(bodyType)}", so it can never drive.`, 'Set "type": "dynamic" on its body.');
      }
      for (const field of ["grip", "drift"] as const) {
        const value = vehicle[field];
        if (typeof value === "number" && value > 1) {
          error("E_VEHICLE_RANGE", `${path}.components.vehicle.${field}`, `vehicle.${field} on entity ${label} is a share from 0 to 1, got ${value}.`, field === "grip" ? "0.25 is a road car, 0.1 a loose rally car, 1 on rails." : "0.04 slides far, 0.15 barely.");
        }
      }
      if (is3D && body && body.shape !== undefined && body.shape !== "box") {
        warn("W_VEHICLE_SHAPE", `${path}.components.body.shape`, `A 3D vehicle's body is its chassis, a box; "${String(body.shape)}" on entity ${label} rolls oddly on its wheels.`, 'Use "shape": "box" (the default) and draw the car with its mesh.');
      }
    }

    if (isObject(c.flight)) {
      if (!is3D) error("E_FLIGHT_2D", `${path}.components.flight`, `"flight" on entity ${label} flies in 3D only.`, 'Add "dimensions": 3 to "world", or move a 2D ship with "topdown" or a script.');
      if (body && bodyType !== "dynamic") error("E_FLIGHT_NEEDS_DYNAMIC_BODY", `${path}.components.body.type`, `Entity ${label} has "flight" but its body is "${String(bodyType)}", so it can't fly into anything.`, 'Set "type": "dynamic" on its body (flight turns its gravity off).');
      const f = c.flight;
      if (typeof f.minSpeed === "number" && typeof f.maxSpeed === "number" && f.minSpeed > f.maxSpeed) {
        error("E_FLIGHT_SPEEDS", `${path}.components.flight.minSpeed`, `flight.minSpeed (${f.minSpeed}) on entity ${label} is above maxSpeed (${f.maxSpeed}).`, "minSpeed 8, speed 20, maxSpeed 45 fly well.");
      }
    }
    const character = isObject(c.character) ? c.character : undefined;
    if (character && character.look !== undefined && character.look !== "none" && is3D) {
      const looks = entities.some((other) => isObject(other) && isObject(other.components) && isObject(other.components.camera3d) && ["firstPerson", "thirdPerson"].includes(String(other.components.camera3d.mode)));
      if (!looks) warn("W_LOOK_CAMERA", `${path}.components.character.look`, `Entity ${label} looks around, but no camera3d looks with it: the follow camera never turns.`, 'Add an entity with "camera3d": { "mode": "thirdPerson" } (or "firstPerson").');
    }

    const driver = isObject(c.driver) ? c.driver : undefined;
    if (driver) {
      const wanted = typeof driver.track === "string" ? driver.track : "";
      if (wanted && !tracks.has(wanted)) {
        error("E_DRIVER_TRACK", `${path}.components.driver.track`, `The driver on entity ${label} drives track "${wanted}", which isn't an entity with a "track".`, tracks.size > 0 ? `Tracks: ${[...tracks.keys()].join(", ")}.` : 'Add an entity with "track": { "points": [[x, y], ...] }.');
      } else if (!wanted && tracks.size === 0) {
        error("E_DRIVER_NO_TRACK", `${path}.components.driver`, `The driver on entity ${label} has no track to follow.`, 'Add an entity with "track": { "points": [[x, y], ...], "laps": 3 }.');
      }
      if (typeof driver.skill === "number" && driver.skill > 1) {
        error("E_DRIVER_SKILL", `${path}.components.driver.skill`, `driver.skill on entity ${label} runs from 0 to 1, got ${driver.skill}.`, "1 is a perfect driver; 0.6 a beginner.");
      }
    }

    const track = isObject(c.track) ? c.track : undefined;
    if (track && Array.isArray(track.points)) {
      const points = track.points as unknown[];
      const size = is3D ? 3 : 2;
      const bad = points.findIndex((p) => !Array.isArray(p) || p.length !== size);
      if (bad >= 0) {
        error("E_TRACK_POINTS", `${path}.components.track.points[${bad}]`, `Track point ${bad} on entity ${label} must be ${is3D ? "[x, y, z] in metres" : "[x, y] in px"}.`, is3D ? "3D tracks lie on the ground: [x, 0, z]." : "e.g. [400, 160].");
      } else if (points.length < 2) {
        error("E_TRACK_POINTS", `${path}.components.track.points`, `A track on entity ${label} needs at least 2 points, got ${points.length}.`, "Lay the track out point by point in driving order: a circuit needs 4 or more.");
      } else {
        const loop = track.loop !== false;
        const laps = typeof track.laps === "number" ? track.laps : 3;
        if (loop && laps > 0 && points.length < 3) {
          error("E_TRACK_POINTS", `${path}.components.track.points`, `A circuit on entity ${label} needs at least 3 points to go around, got ${points.length}.`, 'Add points, or set "loop": false for a sprint from the first point to the last.');
        }
        if (!loop && laps > 1) {
          warn("W_SPRINT_LAPS", `${path}.components.track.laps`, `The track on entity ${label} doesn't loop, so it is raced once: laps ${laps} means 1.`, 'Set "laps": 1, or "loop": true for a circuit.');
        }
        const pts = points as number[][];
        for (let k = 1; k < pts.length; k++) {
          const a = pts[k - 1]!;
          const b = pts[k]!;
          if (a.every((v, j) => v === b[j])) {
            error("E_TRACK_POINTS", `${path}.components.track.points[${k}]`, `Track point ${k} on entity ${label} is the same as the one before it, so the gate between them has no direction.`, "Remove the duplicate.");
            break;
          }
        }
      }
    }

    const follow = isObject(c.follow) ? c.follow : undefined;
    if (follow) {
      const wanted = typeof follow.path === "string" ? follow.path : "";
      const points = Array.isArray(follow.path) ? follow.path : undefined;
      const to = typeof follow.to === "string" ? follow.to : "";
      if (body && bodyType === "static") {
        error("E_FOLLOW_NEEDS_MOVING_BODY", `${path}.components.body.type`, `Entity ${label} has "follow" but a static body, so it can't walk.`, 'Use "type": "kinematic" (it glides along the path) or "dynamic" (it bumps into things).');
      }
      if (points && points.some((p) => !Array.isArray(p) || p.length !== (is3D ? 3 : 2))) {
        error("E_FOLLOW_PATH", `${path}.components.follow.path`, `The path of entity ${label} must be ${is3D ? "[x, y, z] points in metres" : "[x, y] points in px"}.`, is3D ? "[[0, 0, 0], [0, 0, -20]]" : "[[100, 200], [400, 200]]");
      }
      if (wanted && !tracks.has(wanted)) {
        error("E_FOLLOW_PATH", `${path}.components.follow.path`, `Entity ${label} follows "${wanted}", which isn't an entity with a "track".`, tracks.size > 0 ? `Paths: ${[...tracks.keys()].join(", ")}.` : 'Give it points ("path": [[x, y], ...]) or add an entity with "track": { "points": [[x, y], ...], "laps": 0, "loop": false }.');
      } else if (!wanted && !(points && points.length > 0) && !to && tracks.size === 0) {
        warn("W_FOLLOW_NOWHERE", `${path}.components.follow`, `Entity ${label} has "follow" with no "path" and no "to", so it stands still.`, 'Give it "path": [[x, y], ...], a track\'s id, or "to": "<entity id>". (A spawner\'s or a wave\'s "path" gives one to what it spawns.)');
      }
      if (to && !entities.some((other) => isObject(other) && other.id === to)) {
        error("E_FOLLOW_TO", `${path}.components.follow.to`, `Entity ${label} walks to "${to}", which doesn't exist.`, "Use another entity's id, e.g. the base it attacks.");
      }
    }
  });

  const beats = entities.flatMap((entity, i) => (isObject(entity) && isObject(entity.components) && isObject(entity.components.beat) ? [{ i, beat: entity.components.beat, id: entity.id }] : []));
  if (beats.length > 1) {
    warn("W_TWO_BEATS", `entities[${beats[1]!.i}].components.beat`, `The scene has ${beats.length} beats; world.beat and the notes use the first (${String(beats[0]!.id)}).`, "Keep one beat per scene, and put every lane's notes in it.");
  }
  for (const { i, beat } of beats) {
    const path = `entities[${i}].components.beat`;
    if (Array.isArray(beat.notes)) {
      beat.notes.forEach((note: unknown, k: number) => {
        if (!isObject(note)) return;
        if (typeof note.beat !== "number" || !Number.isFinite(note.beat) || note.beat < 0) {
          error("E_NOTE_BEAT", `${path}.notes[${k}].beat`, `Note ${k} needs "beat": the beat it falls on, a number of at least 0.`, '{ "beat": 4, "lane": "left" } (4.5 is halfway to beat 5).');
        }
        if (note.lane !== undefined && !LANES.includes(String(note.lane))) {
          error("E_NOTE_LANE", `${path}.notes[${k}].lane`, `Note ${k}'s lane "${String(note.lane)}" isn't an action.`, `Lanes are the actions that play them: ${LANES.join(", ")}.`);
        }
      });
    }
    if (isObject(beat.chart)) {
      for (const [lane, steps] of Object.entries(beat.chart)) {
        if (!LANES.includes(lane)) error("E_NOTE_LANE", `${path}.chart.${lane}`, `Chart lane "${lane}" isn't an action.`, `Lanes: ${LANES.join(", ")}.`);
        if (typeof steps !== "string" || !/^[xX.\- |]*$/.test(steps)) {
          error("E_CHART_STEPS", `${path}.chart.${lane}`, `Chart lane "${lane}" must be a string of steps: x for a note, - or . for a rest.`, '"x-x- x---" (spaces and | are ignored).');
        }
      }
    }
    if (typeof beat.perfect === "number" && typeof beat.good === "number" && beat.perfect > beat.good) {
      error("E_BEAT_WINDOWS", `${path}.perfect`, `The perfect window (${beat.perfect}s) is wider than the good one (${beat.good}s), so nothing can be good.`, "perfect 0.05 and good 0.1 are fair; a hard mode halves both.");
    }
    if (typeof beat.clear === "number" && beat.clear > 1) {
      error("E_BEAT_CLEAR", `${path}.clear`, `beat.clear is a share of the notes, 0 to 1; got ${beat.clear}.`, "0.7 is a fair pass; 0 leaves the end to scripts.");
    }
  }

  if (!firstRace) {
    entities.forEach((entity, i) => {
      if (!isObject(entity) || !isObject(entity.components) || !isObject(entity.components.vehicle) || isObject(entity.components.driver)) return;
      if (tracks.size > 0) {
        warn("W_TRACK_NOT_RACED", `entities[${i}].components.vehicle`, "There is a track but its laps are 0 (a path), so nothing is raced: no laps, places or finish.", 'Set "laps": 3 on the track to race it.');
      }
    });
  }
}
