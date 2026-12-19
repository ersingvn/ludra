import type { ComponentSpec } from "./components.ts";

/**
 * v1.0 motion components: vehicles, tracks and paths, the beat, flight. Kept apart from
 * components.ts so the parts of v1.0 don't edit the same lines; COMPONENTS includes them.
 * Defaults are 2D (px); 3D worlds use metres (see each description).
 */
export const MOTION_COMPONENTS = {
  vehicle: {
    description:
      'A car the player drives (or a driver does): up = gas, down = brake then reverse, left/right = steer, action = drift (hold it through a corner; a long drift gives a short boost when it ends), jump = boost. 2D: a top-down car with grip and drift on its body; transform.rotation is its heading (0 = facing right, clockwise), so draw its sprite facing right. Needs a dynamic body in a world with gravity 0. 3D: Rapier\'s raycast vehicle, four wheels with suspension under a dynamic box body, its weight kept low so gas and corners do not tip it (a crash can; it then rights itself, see selfRight); rotation y is its heading (0 = facing -z); speeds in m/s (defaults maxSpeed 28, accel 12, brake 30, reverse 8, drag 3, turn 90). With a track in the scene it races on it; off the track\'s road its top speed drops to offroad × maxSpeed.',
    requires: ["transform", "body"],
    fields: {
      maxSpeed: { type: "number", min: 0, default: 420, description: "Top speed in px/s (3D: m/s)." },
      accel: { type: "number", min: 0, default: 520, description: "Speed gained per second with full gas, px/s²." },
      brake: { type: "number", min: 0, default: 1000, description: "Speed lost per second braking, px/s²." },
      reverse: { type: "number", min: 0, default: 160, description: "Top speed backing up, px/s." },
      drag: { type: "number", min: 0, default: 180, description: "Speed lost per second rolling with no gas, px/s²." },
      turn: { type: "number", min: 0, default: 170, description: "Degrees per second it turns at full lock (from a quarter of top speed up; less below, none standing still)." },
      grip: { type: "number", min: 0, default: 0.25, description: "Share of its sideways slide the tyres take away each frame (0..1). 1 = on rails, 0.1 = a loose rally car." },
      drift: { type: "number", min: 0, default: 0.04, description: "Grip while drifting (action held while steering, above 30% of top speed): low = a long slide." },
      boostSpeed: { type: "number", min: 1, default: 1.5, description: "Top speed multiplier while boosting." },
      boostTime: { type: "number", min: 0, default: 1.2, description: "Seconds a boost (jump) lasts. 0 = no boosts." },
      boosts: { type: "number", default: 3, description: "Boosts it has for the scene. -1 = unlimited." },
      offroad: { type: "number", min: 0, default: 0.5, description: "Top speed off the track's road, as a share of maxSpeed." },
      autoGas: { type: "boolean", default: false, description: "Always on the gas unless braking (one-button and touch racers)." },
      wheelRadius: { type: "number", min: 0, default: 0.35, description: "3D only: wheel radius in m." },
      suspension: { type: "number", min: 0, default: 0.3, description: "3D only: suspension rest length in m." },
      stiffness: { type: "number", min: 0, default: 30, description: "3D only: suspension stiffness: 20 soft, 50 sporty." },
      selfRight: { type: "number", min: 0, default: 1, description: "3D only: a car that lies on its roof or side, nearly still, for this many seconds is put back on its wheels where it lay, facing the same way. 0 = never." },
    },
  },
  driver: {
    description:
      "Drives its vehicle around a track as an opponent: it aims at the road ahead, slows for corners and, with rubberBand, speeds up when behind the player and eases off ahead (so races stay close). Needs a vehicle and a track in the scene.",
    requires: ["transform", "body", "vehicle"],
    fields: {
      track: { type: "string", default: "", description: "Id of the track to drive. Empty = the first track." },
      skill: { type: "number", min: 0, default: 0.8, description: "0..1: 1 drives the line at full speed; lower drives slower, brakes earlier and wanders." },
      rubberBand: { type: "number", min: 0, default: 0.15, description: "Up to this share faster when far behind the player (slower when far ahead). 0 = none." },
    },
  },
  track: {
    description:
      'A line of points: a race track or a path. As a track (laps > 0) racers (vehicles) pass its gates in order: point 0 is the start and finish line, then every "every"-th point; crossing a gate\'s line within width / 2 of its point counts (any part of the racer on the road; a driver that misses a gate goes back through it). Fires "gate", "lap" (with its time) and "finish" (with the place); world.race has each racer\'s lap, place, best lap and next (the index of the point whose gate it must pass next). When the player finishes in winPlace or better the scene is won, worse is game over. As a path (laps 0) it is what "follow" walks along (tower-defense enemies, rails). In 3D points are [x, y, z] in metres on the ground (x/z).',
    requires: ["transform"],
    fields: {
      points: { type: "points", description: "[[x, y], ...] in px (3D: [[x, y, z], ...] in m), in driving order. Absolute positions in the world." },
      loop: { type: "boolean", default: true, description: "The last point joins the first (a circuit). false = from the first point to the last (a sprint, or a path)." },
      laps: { type: "number", min: 0, default: 3, description: "Laps to race (a sprint is 1). 0 = a path, not a race." },
      width: { type: "number", min: 0, default: 0, description: "Width of the road. 0 = 160 px (3D: 12 m). Gates are this wide (plus the racer's length); beyond half of it from the line a vehicle is off the road." },
      every: { type: "number", min: 1, default: 1, description: "A gate every this many points (for long, finely drawn tracks)." },
      winPlace: { type: "number", min: 0, default: 0, description: "The player must finish in this place or better to win; worse is game over. 0 = finishing at all wins." },
      countdown: { type: "number", min: 0, default: 0, description: "Seconds before the start: no vehicle moves until then (world.race.countdown counts down)." },
    },
  },
  follow: {
    description:
      'Walks a path at a steady speed: a track\'s points (by its id), points of its own, or around walls to an entity ("to", by world.findPath from where it starts). Tower-defense creeps, guards on a route, trains, rails. It moves by velocity, so a kinematic body carries what stands on it; a dynamic one bumps into things (and in a side view with gravity walks along x and falls on its own). At the end it fires "arrive" and stops, goes round again (end "loop"), or is removed (end "remove": it got through). In 3D it faces where it walks. Spawners and waves give their spawns a follow with their "path".',
    requires: ["transform"],
    fields: {
      path: { type: "path", default: "", description: 'A track\'s id ("lane"), or world points [[x, y], ...] (3D: [x, y, z]) to walk through in order. "" with no "to" = the first track.' },
      to: { type: "string", default: "", description: 'Instead of a path: walk around walls to this entity (where it stands at the start), e.g. "base".' },
      speed: { type: "number", min: 0, default: 80, description: "px/s along the path (3D: m/s; default there 3)." },
      start: { type: "number", min: 0, default: 0, description: "How far along the path it starts, px (m)." },
      end: { type: "enum", values: ["stop", "loop", "remove"], default: "stop", description: 'At the end: stop there, go round again (an open path closes back to its first point), or be removed (an enemy that got through). Each end but "loop" fires "arrive".' },
    },
  },
  beat: {
    description:
      'The beat: a clock in beats from the music\'s tempo (world.beat: beat, phase, onBeat; a "beat" event each beat, for effects that pulse), and a chart of notes for rhythm games. A press of a note\'s lane (an action) within "good" seconds of its time judges it perfect (within "perfect") or good; a note nobody plays in time is a miss. Each judgement fires "note" ({ lane, judge, offset }); world.beat.notes and the assertions "notes.perfect", "notes.miss", "notes.combo" count them. The simulation\'s clock is the music\'s clock, so tests judge exactly what players hear. One per scene, on any entity (an empty one is fine).',
    requires: ["transform"],
    fields: {
      bpm: { type: "number", min: 0, default: 0, description: "Beats per minute. 0 = the scene music's tempo (120 when the music is a file or there is none)." },
      offset: { type: "number", default: 0, description: "Seconds from the scene's start to beat 0 (a count-in, or the music file's first beat)." },
      notes: { type: "list", default: [], description: '[{ "beat": 4, "lane": "left" }, ...]: notes by beat (4.5 = halfway from beat 4 to 5). lane is the action that plays it (default "action").' },
      chart: { type: "object", default: {}, description: 'Notes as steps per lane: { "left": "x-x- x---", "right": "--x- --x-" }. x = a note, - or . = a rest, spaces and | are ignored. Each step is 1/steps of a beat, from beat "start".' },
      steps: { type: "number", min: 1, default: 2, description: "Steps per beat in chart strings: 1 = quarter notes, 2 = eighths, 4 = sixteenths." },
      start: { type: "number", min: 0, default: 0, description: "The beat chart strings start on (give the player a bar or two to find the beat: 4 or 8)." },
      perfect: { type: "number", min: 0, default: 0.05, description: "Seconds early or late a press can be and still be perfect." },
      good: { type: "number", min: 0, default: 0.1, description: "Seconds early or late a press can be and still count (good). Beyond it, a miss." },
      clear: { type: "number", min: 0, default: 0, description: "When every note is judged: hit this share (0..1) to win, less is game over. 0 = the chart's end decides nothing (scripts do)." },
    },
  },
  flight: {
    description:
      'Flies in 3D: a plane or a ship. Plane: up/down pitch the nose (up = nose up; invertY: true for a stick pulled back), left/right roll and the bank turns it, jump speeds up and action slows down; climbing costs speed and diving gains it, never below minSpeed; let go and it levels its wings. Ship: left/right turn it flat, no stall, no gravity on its speed. The mouse (pointer lock) and right stick steer too, and "look:dx,dy" in input scripts. Needs a dynamic body (gravity is the flight\'s business); hitting something solid kills it when crash is true. Pair with camera3d "thirdPerson".',
    requires: ["transform", "body"],
    fields: {
      mode: { type: "enum", values: ["plane", "ship"], default: "plane", description: "plane banks to turn and stalls without speed; ship turns flat (space, hovercraft)." },
      speed: { type: "number", min: 0, default: 20, description: "Cruising speed in m/s: where it settles with neither jump nor action." },
      minSpeed: { type: "number", min: 0, default: 8, description: "plane: slowest it flies." },
      maxSpeed: { type: "number", min: 0, default: 45, description: "Fastest it flies, m/s." },
      accel: { type: "number", min: 0, default: 12, description: "m/s² jump (throttle) and action (brake) change its speed by." },
      pitchRate: { type: "number", min: 0, default: 60, description: "Degrees per second up/down pitch it." },
      rollRate: { type: "number", min: 0, default: 100, description: "plane: degrees per second left/right roll it." },
      yawRate: { type: "number", min: 0, default: 60, description: "Degrees per second it turns: ship, from left/right; plane, at a 90° bank." },
      invertY: { type: "boolean", default: false, description: "Up pitches the nose down (a flight stick)." },
      crash: { type: "boolean", default: true, description: "Flying into something solid kills it (respawn, or a life lost)." },
    },
  },
} satisfies Record<string, ComponentSpec>;
