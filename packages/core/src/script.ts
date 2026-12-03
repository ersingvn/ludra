import type { PixelTextOptions } from "./pixelfont.ts";
import type { Action, Diagnostic } from "./types.ts";
import type { Ease } from "./tween.ts";
import { closestName } from "./validate.ts";

/**
 * A game object as scripts see it. Reading and writing `x`, `y`, `vx` and
 * `vy` changes the entity directly.
 */
export interface ScriptEntity {
  readonly id: string;
  x: number;
  y: number;
  /** Velocity in px/s (3D: m/s). Always 0 for entities without a body. */
  vx: number;
  vy: number;
  /** 3D only: position and velocity along z (0 in 2D). */
  z: number;
  vz: number;
  readonly grounded: boolean;
  /** Degrees, clockwise. Only rapier physics turns bodies by itself; setting it turns one. */
  rotation: number;
  /** Spin in degrees per second, clockwise. Always 0 under arcade physics. 3D: around z. */
  angularVelocity: number;
  /** 3D only: turn (around y) and tilt (around x), in degrees. With rotation (z), applied y, x, z. */
  rotationX: number;
  rotationY: number;
  /** 3D: spin around each axis in degrees per second (read/write). In 2D only z, the same as angularVelocity. */
  spin: { x: number; y: number; z: number };
  /** Density × area. Heavier bodies move less when struck and push lighter ones. */
  readonly mass: number;
  /**
   * Strikes the body: its velocity changes by (x, y) / mass. Applied `at` a point in the
   * world (rapier) it also spins the body. For a jump pad, a kick, an explosion.
   */
  applyImpulse(x: number, y: number, at?: { x: number; y: number }): void;
  /** 3D: strikes the body with an { x, y, z } impulse, optionally at a point in the world (it then spins too). */
  applyImpulse(impulse: { x?: number; y?: number; z?: number }, at?: { x: number; y: number; z?: number }): void;
  /**
   * Eases a value over time: { property: "x" | "y" | "rotation" | "scale" | "opacity", to or by,
   * duration, ease?, delay?, repeat? }. Same fields as the tween component; starts now and
   * replaces a running tween of the same property. A door: self.tween({ property: "y", by: -120, duration: 0.6, ease: "quadOut" }).
   */
  tween(def: { property: "x" | "y" | "z" | "rotation" | "rotationX" | "rotationY" | "scale" | "opacity"; to?: number; by?: number; duration: number; delay?: number; ease?: Ease; repeat?: "once" | "loop" | "pingpong" }): void;
  /** Pushes the body steadily: call it every frame (thrusters, wind, magnets). */
  applyForce(x: number, y: number, at?: { x: number; y: number }): void;
  /** 3D: pushes with an { x, y, z } force every frame. */
  applyForce(force: { x?: number; y?: number; z?: number }, at?: { x: number; y: number; z?: number }): void;
  readonly width: number;
  readonly height: number;
  /** False once the entity has been destroyed or collected. */
  readonly exists: boolean;
  /** Health left and full health, with a "health" component; undefined without one. world.damage and world.heal change it. */
  readonly health: number | undefined;
  readonly maxHealth: number | undefined;
  /** Seconds left of a player's respawn grace (world.respawnGrace): enemies and hits leave it alone and the engine blinks its sprite. 0 otherwise. */
  readonly grace: number;
  /** Its health's team ("player", "enemy"...), or undefined without health: who is friend and who is foe. */
  readonly team: string | undefined;
  /**
   * Its `gridMove`, or undefined. Read: col, row (its cell), player. Writable: kind (turn a gem into a special
   * one), ai, attack, push, pushable, slide, solid, speed, every.
   */
  readonly gridMove:
    | { kind: string; ai: "none" | "chase" | "flee" | "wander"; attack: number; push: boolean; pushable: boolean; slide: boolean; solid: boolean; speed: number; every: number; readonly col: number; readonly row: number; readonly player: boolean; readonly repeat: number }
    | undefined;
  /**
   * Its `melee`, or undefined. Read: phase ("ready", "windup", "active", "recovery": telegraph a wind-up while
   * phase is "windup") and timer (frames left in it). Writable: damage, reach, width, height, windup, active,
   * recovery, knockback.
   */
  readonly melee:
    | { damage: number; reach: number; width: number; height: number; windup: number; active: number; recovery: number; knockback: number; readonly phase: "ready" | "windup" | "active" | "recovery"; readonly timer: number; readonly trigger: string; readonly to: string[] }
    | undefined;
  /**
   * Its `flight` (3D), or undefined. Read: now (forward speed this frame, m/s; a plane never goes below minSpeed:
   * warn of a stall as now nears it), mode. Writable tuning: speed (cruise), minSpeed, maxSpeed, accel,
   * pitchRate, rollRate, yawRate, invertY, crash.
   */
  readonly flight:
    | { speed: number; minSpeed: number; maxSpeed: number; accel: number; pitchRate: number; rollRate: number; yawRate: number; invertY: boolean; crash: boolean; readonly now: number; readonly mode: "plane" | "ship" }
    | undefined;
  /** Its `clickable`, or undefined. Writable: enabled (ignore the pointer for now), drag, return, snap, select. */
  readonly clickable: { drag: boolean; return: boolean; snap: number; select: boolean; enabled: boolean } | undefined;
  /**
   * Data kept between frames. Use JSON values only. Tests can read it as
   * `<id>.state.<key>`, for example `"door.state.open == true"`.
   */
  readonly state: Record<string, unknown>;
  /** Its `card` (face, back, up, suit, rank writable: turn it over with self.card.up = true), or undefined. */
  readonly card: { face: string; back: string; up: boolean; suit: string; rank: number; readonly pile: string; readonly order: number } | undefined;
  /** Its `ui` element (text, value, enabled, visible, color, background, image, max writable), or undefined. */
  readonly ui: { text: string; value: string; enabled: boolean; visible: boolean; color: string; background: string; image: string; max: number; readonly type: string } | undefined;
  /**
   * Its `shooter`, or undefined. Writable, for boss phases and power-ups: projectile (a prefab), rate, aim,
   * trigger, target, range, offset, delay, damage, distance, hitscan, lead and pattern.count / spread / spin.
   * Read-only: shots (fired so far) and cooldown (frames until the next).
   */
  readonly shooter:
    | { projectile: string; rate: number; aim: string | number; trigger: "" | "action" | "jump" | "always"; target: string; range: number; offset: number; delay: number; damage: number; distance: number; hitscan: boolean; lead: "auto" | "always" | "never"; readonly pattern: { count: number; spread: number; spin: number }; readonly shots: number; readonly cooldown: number }
    | undefined;
  /**
   * Its `vehicle`, or undefined. Read: speed (forward, px/s or m/s), steer, drifting, driftTime, boostLeft, offTrack.
   * Writable tuning: maxSpeed, accel, brake, reverse, drag, turn, grip, drift, boostSpeed, boostTime, boostsLeft, offroad, autoGas.
   */
  readonly vehicle:
    | { maxSpeed: number; accel: number; brake: number; reverse: number; drag: number; turn: number; grip: number; drift: number; boostSpeed: number; boostTime: number; boostsLeft: number; offroad: number; autoGas: boolean; readonly speed: number; readonly steer: number; readonly drifting: boolean; readonly driftTime: number; readonly boostLeft: number; readonly offTrack: boolean }
    | undefined;
  /**
   * 3D: where a looking character (character.look not "none") or a plane looks, read-only: yaw (its
   * rotation y), pitch (degrees, up positive), eye (the first-person camera's spot, where its shots
   * start) and dir (a unit vector along the view). Cast an aimed ray with
   * world.raycast(look.eye, { x: look.eye.x + look.dir.x * 50, ... }, { ignore: [self] }). undefined for anything else.
   */
  readonly look: { readonly yaw: number; readonly pitch: number; readonly eye: { readonly x: number; readonly y: number; readonly z: number }; readonly dir: { readonly x: number; readonly y: number; readonly z: number } } | undefined;
  /** Its `track` (read-only copy): points in driving order, loop, laps, width, every, winPlace, countdown. world.race has the racers. */
  readonly track: { readonly points: readonly (readonly number[])[]; readonly loop: boolean; readonly laps: number; readonly width: number; readonly every: number; readonly winPlace: number; readonly countdown: number } | undefined;
  has(component: string): boolean;
  /** True when this entity overlaps or touches the other one. */
  touches(other: ScriptEntity | string): boolean;
}

/** Where a ray first hits a body. */
export interface ScriptRayHit {
  entity: ScriptEntity;
  x: number;
  y: number;
  /** 3D only. */
  z?: number;
  distance: number;
  /** The surface's outward normal (unit length; +y down in 2D, up in 3D, with z in 3D). */
  normal: { x: number; y: number; z?: number };
}

export interface SpawnDef {
  /** Generated when left out. */
  id?: string;
  /** Start from a prefab; `components` then only needs what differs (usually the transform). */
  prefab?: string;
  components?: Record<string, Record<string, unknown>>;
}

export interface ScriptWorld {
  readonly time: number;
  readonly frame: number;
  readonly width: number;
  readonly height: number;
  score: number;
  /** Times a player has died so far. */
  readonly deaths: number;
  /** True once the level is complete. */
  readonly won: boolean;
  /** Lives left, or undefined when the scene has unlimited retries. Writable: an extra life is `world.lives += 1`. */
  lives: number | undefined;
  /** True once the game is over (out of lives, or world.lose()). */
  readonly lost: boolean;
  /** The scene this one hands over to (a won goal's next, or world.goto), once it does. */
  readonly exit: string | undefined;
  /** What the player carries (the `item` component picks things up). Carried to the next scene. */
  readonly items: {
    /** How many of `name` the player has (0 when none). */
    get(name: string): number;
    add(name: string, n?: number): void;
    /** Removes `n` (default 1) when the player has that many; false and no change otherwise. */
    take(name: string, n?: number): boolean;
    /** A copy: item name → count. */
    all(): Record<string, number>;
  };
  /** Story state: flag name → number, string or boolean ("metSmith", "quest"). Read and write like an object. Carried to the next scene. */
  flags: Record<string, number | string | boolean>;
  /** The open conversation (`dialogue` component), or undefined: who, which line, its text, speaker and choices, the highlighted choice. */
  /** The race on the scene's track (v1.0): laps, countdown and each racer's lap, place and best lap, best place first. undefined without a track. */
  readonly race: import("./track.ts").RaceView | undefined;
  /** The scene's beat clock (v1.0): bpm, beat (with its fraction), index, phase 0..1, onBeat, the chart's tally and upcoming notes. undefined without a "beat". */
  readonly beat: import("./beat.ts").BeatView | undefined;
  readonly talking: { entity: string; line: number; choice: number; text: string; speaker: string; choices: string[] } | undefined;
  /**
   * The pointer (mouse, touch or pen): where it is in the world (`x`, `y`) and on the screen
   * (`screenX`, `screenY`, canvas px), whether it's `down`, went down (`pressed`) or up (`released`)
   * this frame, and the entity it's `over`. `present` is false until there has been a pointer.
   * Input scripts move it: "click:200,120", "drag:100,100>300,100:0.5s".
   */
  readonly pointer: ScriptPointer;
  /** What the player has selected (`clickable` with select: a click, or a box drawn round them), in order. */
  readonly selected: ScriptEntity[];
  /** Selects these (fires "select" when it changes); world.select([]) clears it. */
  select(targets: ScriptEntity | string | (ScriptEntity | string)[]): void;
  /**
   * A pile of cards by name (`pile` entities lay them out; `card.pile` starts a card in one). A name
   * nothing uses yet is an empty pile. Shuffles use the world's seed, so a game deals the same way
   * every run: world.deck("draw").shuffle(); world.deck("draw").draw("hand", 5).
   */
  deck(name: string): ScriptPile;
  /** The scene's grid (scene "grid", or gridMove things): cells, moves, match and fall helpers. Undefined without one. */
  readonly grid: ScriptGrid | undefined;
  /** Turns played so far (scene "turns"). */
  readonly turn: number;
  /** Takes back the last grid move (puzzles): every gridMove jumps back. Fires "undo". False when there's nothing to undo. */
  undo(): boolean;
  /** Ends the player's turn: every gridMove with ai takes its steps. Fires "turn". */
  endTurn(): void;
  get(id: string): ScriptEntity | undefined;
  /** Every entity, or only those with the given component. */
  all(component?: string): ScriptEntity[];
  /** The first entity with a `platformer` component. */
  player(): ScriptEntity | undefined;
  spawn(def: SpawnDef): ScriptEntity;
  destroy(entity: ScriptEntity | string): void;
  /** Players die and respawn; anything else is destroyed. */
  kill(entity: ScriptEntity | string): void;
  /** Completes the level, like reaching a goal. */
  win(): void;
  /** Ends the game as lost (a time limit ran out, the base was destroyed...). Fires "gameover". */
  lose(): void;
  /**
   * Moves on to another scene, e.g. world.goto("scenes/level-1.scene.json") from a title
   * screen. The current scene stops; the browser loads the next one, keeping score,
   * deaths and lives. Fires "goto" (tests can assert events.goto).
   */
  goto(scene: string): void;
  /** Fires a custom event that tests can count (`events.<name>`) and `effects` can react to. */
  emit(name: string, data?: unknown): void;
  /**
   * The player's saved game. The browser saves on its own when a scene starts and at each
   * checkpoint; scripts can save at other moments too. Tests keep it in memory.
   */
  readonly progress: {
    /** True when there is a saved game (never in a scene with "world": { "save": false }). */
    readonly exists: boolean;
    /** The scene the saved game continues in, when the host knows it. */
    readonly scene: string | undefined;
    /** Saves what the run has now (score, deaths, lives, items, flags, last checkpoint). Fires "saved". False when the scene doesn't save. */
    save(): boolean;
    /** Forgets the saved game ("New game"). Fires "cleared" when there was one. */
    clear(): void;
    /** Moves on to the saved game, like goto: a game's own title screen calls it for Continue. False when there's none. */
    continue(): boolean;
  };
  /**
   * Takes health from an entity with "health", as a hit would: a "hit" event (from this script's entity),
   * its invulnerable time, and "dead" at 0. False when nothing happened (no health, dead, or invulnerable).
   */
  damage(entity: ScriptEntity | string, amount: number, options?: { knockback?: number }): boolean;
  /** Gives back health, up to its max (a potion, a heart pickup). */
  heal(entity: ScriptEntity | string, amount: number): void;
  /** How many living things with health a team has, e.g. world.alive("enemy"). */
  alive(team: string): number;
  /** The wave under way, from 1 (0 before the first, or without "waves"). */
  readonly wave: number;
  /** A number in [0, 1). Seeded by `world.seed`, so runs stay deterministic. Never use Math.random. */
  random(): number;
  /**
   * Trigonometry (radians) that gives the same bits on every machine. Math.sin, Math.cos, Math.atan2
   * and friends may round differently per platform, which breaks replays: game logic uses these.
   */
  readonly math: {
    sin(x: number): number;
    cos(x: number): number;
    atan2(y: number, x: number): number;
    atan(x: number): number;
    asin(x: number): number;
  };
  /**
   * The first body on the line from `from` to `to`: line of sight, lasers, "is there
   * ground ahead?". Sensors are skipped unless `sensors` is true.
   */
  raycast(
    from: { x: number; y: number; z?: number },
    to: { x: number; y: number; z?: number },
    options?: { ignore?: ScriptEntity | string | (ScriptEntity | string)[]; sensors?: boolean },
  ): ScriptRayHit | undefined;
  /**
   * A way around walls from `from` to `to` (2D), as waypoints to walk in order: the start is left out
   * and the last one is `to`, or the nearest place a walker can stand when `to` is inside a wall.
   * Undefined when there's no way. Walls are static bodies that aren't sensors. `size` is the walker's
   * width in px (default 24): the path keeps its whole body clear. `cell` is the grid's cell in px
   * (default half the size, 8 to 32): smaller finds narrower gaps and costs more. Deterministic.
   * 3D: a way on the ground (x/z) around whatever stands in the way of a walker `size` m wide (default 0.8)
   * and `height` m tall (default 1.8) whose center is `from`; the ground, steps up to 0.3 m and terrain
   * meshes are walked on. Waypoints are { x, y, z }.
   */
  findPath(
    from: { x: number; y: number; z?: number },
    to: { x: number; y: number; z?: number },
    options?: { size?: number; cell?: number; height?: number },
  ): { x: number; y: number; z?: number }[] | undefined;
  /**
   * The physics engine. Under rapier, `raw` is { RAPIER, world, body(entity), collider(entity),
   * joint(entity, index?), toRapier(point), fromRapier(point) }: the whole Rapier API, for anything Ludra's components
   * don't cover. Rapier runs y-up, so convert points with toRapier/fromRapier.
   */
  readonly physics: { readonly name: string; readonly raw: unknown };
}

/** A pile of cards, bottom first. Every change lays the cards out again and fires "deal" for each card moved. */
export interface ScriptPile {
  readonly name: string;
  readonly size: number;
  /** Bottom first. */
  cards(): ScriptEntity[];
  /** The top card, or undefined when empty. */
  top(): ScriptEntity | undefined;
  has(card: ScriptEntity | string): boolean;
  shuffle(): void;
  /** Moves the top `n` (default 1) cards onto pile `to`, one at a time; returns them, top first. */
  draw(to: string, n?: number): ScriptEntity[];
  /** Puts a card on this pile: on top, or at index `at` (0 = bottom). */
  put(card: ScriptEntity | string, at?: number): void;
  /** The pile any card is in. */
  pileOf(card: ScriptEntity | string): string | undefined;
}

/** The scene grid as scripts see it. Cells are { col, row } from the top-left; a step is one cell. */
export interface ScriptGrid {
  readonly cell: number;
  /** The top-left corner of cell (0, 0), in px (the scene grid's x and y). */
  readonly x: number;
  readonly y: number;
  readonly columns: number;
  readonly rows: number;
  /** Moves the player has made (undone ones taken off). */
  readonly moves: number;
  /** The cell an entity is in (a gridMove's own cell, else the one its centre is over). */
  cellOf(entity: ScriptEntity | string): { col: number; row: number } | undefined;
  /** The cell a point is in, e.g. world.grid.toCell(world.pointer.x, world.pointer.y). */
  toCell(x: number, y: number): { col: number; row: number };
  /** The px centre of a cell. */
  center(col: number, row: number): { x: number; y: number };
  /** The gridMove things in a cell. */
  at(col: number, row: number): ScriptEntity[];
  /** No wall and no solid gridMove there, and inside the grid. */
  free(col: number, row: number): boolean;
  /** A wall (a static solid body, tilemap tiles included) or outside the grid. */
  wall(col: number, row: number): boolean;
  /** One step, with the same rules as a key (push, slide, walls) and undoable. False when blocked. */
  move(entity: ScriptEntity | string, dx: number, dy: number): boolean;
  /** Puts a gridMove in a cell at once. */
  place(entity: ScriptEntity | string, col: number, row: number): void;
  /** Swaps two gridMove things' cells (match-3), gliding. */
  swap(a: ScriptEntity | string, b: ScriptEntity | string): boolean;
  /** Runs of `min` (default 3) or more of the same gridMove kind in a row or column; touching runs are one group. */
  matches(min?: number): ScriptEntity[][];
  /** Gravity per column: every non-player gridMove with a kind falls to the lowest free cell. Returns how many moved. */
  fall(): number;
  /** Rows whose every open cell holds a gridMove (falling blocks clear them), top to bottom. */
  fullRows(): number[];
}

export interface ScriptPointer {
  readonly x: number;
  readonly y: number;
  readonly screenX: number;
  readonly screenY: number;
  readonly down: boolean;
  readonly pressed: boolean;
  readonly released: boolean;
  readonly over: ScriptEntity | undefined;
  readonly present: boolean;
}

export interface ScriptInput {
  /** True while the action is held. */
  held(action: Action): boolean;
  /** True only on the frame the action is pressed. */
  pressed(action: Action): boolean;
}

export interface ScriptContext {
  self: ScriptEntity;
  world: ScriptWorld;
  input: ScriptInput;
  /** The `params` object from the entity's `script` component. */
  params: Record<string, unknown>;
  /** Seconds per frame (1/60). */
  dt: number;
  /**
   * What happened since this entity's last update, oldest first: every game event (bump, hit, dead,
   * command, select, click, custom ones...) with its details in `data`. Filter it yourself:
   * `for (const e of ctx.events) if (e.name === "bump" && e.entity === self.id) ...`.
   * Each event reaches each update once. Other hooks see the same list without using it up.
   */
  readonly events: readonly ScriptEvent[];
}

/** A game event as hooks see it. Custom events carry the name passed to world.emit. */
export type ScriptEvent = DrawEvent;

/** A game event as draw hooks see it. Custom events carry the name passed to world.emit. */
export interface DrawEvent {
  /** Built-in type ("collect", "die", "bounce"...) or the custom event's name. */
  name: string;
  time: number;
  x: number;
  y: number;
  /** The entity that caused it. */
  entity: string;
  /** Custom events: what the script passed to world.emit. Built-in ones: their details, e.g. { checkpoint: "lantern" } or { item: "coin-1", score: 1 }. */
  data?: unknown;
}

/**
 * What `draw` and `drawUI` receive. `g` is the real Canvas 2D context, so
 * anything the canvas can do is allowed: gradients, glow (shadowBlur), blend
 * modes (globalCompositeOperation), paths, text, filters, images.
 *
 * Draw hooks only paint. `self` and `world` are read-only here (changing the
 * game must happen in `update` so tests see it); keep animation memory in `local`.
 */
export interface DrawContext {
  g: CanvasRenderingContext2D;
  self: ScriptEntity;
  world: ScriptWorld;
  params: Record<string, unknown>;
  /** Simulation time in seconds. Animate with it so screenshots stay reproducible. */
  time: number;
  /** Per-entity memory for presentation (trails, tweens). Not part of the game state and not testable. */
  local: Record<string, unknown>;
  /** Visible area: canvas size, camera position (world px at the top-left) and zoom. */
  /** `touch`: on-screen buttons are showing, so the player has no keyboard: say "tap", not "press R". */
  view: { width: number; height: number; cameraX: number; cameraY: number; zoom: number; touch: boolean };
  /** Events that happened in the last `seconds` (default 0.5), optionally only those named `name`. Newest last. */
  recent(name?: string, seconds?: number): DrawEvent[];
  /** An image from the project, e.g. "assets/glow.png". Images in sprites or in string script params are preloaded. */
  image(path: string): HTMLImageElement | undefined;
  /** A particle burst through the engine's particle system (same fields as effects particles). */
  burst(x: number, y: number, particles?: Record<string, unknown>): void;
  /** Shakes the screen by `amount` px (decays on its own). */
  shake(amount: number): void;
  /** A number in [0, 1) for visual variety. Seeded, independent of world.random, so it never affects the game. */
  random(): number;
  /** Sharp bitmap text with Turkish and Latin marks, for a low-resolution look. (x, y) is its top. */
  pixelText(text: string, x: number, y: number, options?: PixelTextOptions): void;
  /** drawMenu only: the menu that is open. `selected` is the index in `items` the player is on. */
  menu?: { title: string; items: string[]; selected: number };
}

/**
 * What the `sound` hook receives: the real Web Audio API, so there are no limits on
 * sound. Like draw hooks, it only presents: `self` and `world` are read-only.
 */
export interface SoundContext {
  /** The real AudioContext: oscillators, filters, convolvers, buffers, `audio.currentTime`. */
  audio: AudioContext;
  /** Connect nodes here: the scene's bus. Muting and scene changes are handled for you. */
  out: AudioNode;
  self: ScriptEntity;
  world: ScriptWorld;
  params: Record<string, unknown>;
  /** Simulation time in seconds. */
  time: number;
  /** Game events since this hook last ran, oldest first. */
  events: DrawEvent[];
  /** Plays a preset, one of the scene's own "sounds" or an audio file. `pitch` 2 is an octave up. */
  play(name: string, options?: { volume?: number; pitch?: number }): void;
  /** Per-entity memory for nodes and timers. Not game state. */
  local: Record<string, unknown>;
  /** A number in [0, 1) for variety. Never affects the game. */
  random(): number;
}

/**
 * What the `render` hook receives in a 3D scene: the real three.js, so there are no limits on
 * 3D looks: custom geometry and shaders, particles, instancing, post-processing. The three.js
 * objects are typed loosely (core doesn't depend on three.js); see https://threejs.org/docs.
 * Like draw hooks, it only presents: `self` and `world` are read-only.
 */
export interface RenderContext {
  /** The three.js module: THREE.Mesh, THREE.ShaderMaterial, THREE.Points, THREE.InstancedMesh... */
  THREE: any;
  /** The THREE.Scene everything is drawn in. */
  scene: any;
  /** The THREE.PerspectiveCamera, already placed by the camera3d for this frame. */
  camera: any;
  /** The THREE.WebGLRenderer. */
  renderer: any;
  /** This entity's own THREE.Group, placed and turned with it every frame: add children in its local space. */
  object: any;
  /**
   * This entity's glTF model (`mesh.model`) once loaded: `root` is its THREE.Object3D (find bones and
   * materials in it), `clips` its THREE.AnimationClips and `mixer` the THREE.AnimationMixer the engine
   * poses it with each frame, before this hook runs. Undefined without a model.
   */
  model?: { root: any; clips: any[]; mixer: any };
  self: ScriptEntity;
  world: ScriptWorld;
  params: Record<string, unknown>;
  /** Simulation time in seconds. */
  time: number;
  /** Per-entity memory for meshes, materials and anything else you build. Not game state. */
  local: Record<string, unknown>;
  /** The canvas size in pixels. */
  view: { width: number; height: number };
  /** Events in the last `seconds` (default 0.5), optionally only those named `name`. */
  recent(name?: string, seconds?: number): DrawEvent[];
  /** Loads a three.js addon, e.g. ctx.addon("postprocessing/EffectComposer.js"). Await it once and keep it in local. */
  addon(path: string): Promise<any>;
  /** Draws each frame yourself (an EffectComposer chain): fn replaces renderer.render(scene, camera). undefined goes back. */
  setRender(fn: (() => void) | undefined): void;
  /** A number in [0, 1) for variety. Never affects the game. */
  random(): number;
}

/**
 * The default export of a script file. All hooks are optional.
 *
 * ```ts
 * import type { Script } from "@ludra/core";
 * export default {
 *   update({ self, world, params }) { ... },
 * } satisfies Script;
 * ```
 */
export interface Script {
  /** Runs once, on the entity's first frame. The scene's entities start before anything else on frame 1 (input, pointer, physics). */
  start?(ctx: ScriptContext): void;
  /** Runs every frame, after player input and before physics. */
  update?(ctx: ScriptContext): void;
  /** Runs when this entity starts touching another one (after physics). */
  touch?(ctx: ScriptContext, other: ScriptEntity): void;
  /** Runs when the pointer clicks this entity (a `clickable` or a `ui` button), before `update`. */
  click?(ctx: ScriptContext): void;
  /**
   * Runs when this entity, dragged by the pointer, is let go: `on` is what it landed on, `pile` the pile
   * it was dropped on and `from` the pile it came from (cards). The engine has already moved it, so a rule
   * that refuses the move puts it back: `if (!legal) world.deck(where.from!).put(self)`.
   */
  drop?(ctx: ScriptContext, where: { on: ScriptEntity | undefined; pile: string | undefined; from: string | undefined }): void;
  /**
   * Paints this entity in world space, every rendered frame, right after its sprite
   * (or instead of one: an entity without a sprite is drawn only by this hook).
   * Order follows `sprite.layer` (0 without a sprite). Browser only; tests never call it.
   */
  draw?(ctx: DrawContext): void;
  /**
   * Paints in screen space, above the world. If any script has `drawUI`, the engine's
   * default HUD and "Level complete" screen are turned off: the game draws its own.
   */
  drawUI?(ctx: DrawContext): void;
  /**
   * Paints the pause and title menus instead of the engine's (browser only). `ctx.menu` says
   * what is open: its title, items and the selected one. The engine still handles the keys.
   */
  drawMenu?(ctx: DrawContext): void;
  /**
   * Makes sound with the real Web Audio API, every rendered frame in the browser once the
   * player has pressed a key (browsers block audio before that). Tests never call it.
   */
  sound?(ctx: SoundContext): void;
  /**
   * 3D scenes: builds and animates anything with the real three.js, every rendered frame,
   * right before the frame is drawn. Browser only; tests never call it.
   */
  render?(ctx: RenderContext): void;
}

export const SCRIPT_HOOKS = ["start", "update", "touch", "click", "drop", "draw", "drawUI", "drawMenu", "sound", "render"] as const;

/** Printed by `ludra components script`. Keep in sync with the interfaces above. */
export const SCRIPT_API_REFERENCE = `A script file default-exports hooks. Only "import type" is allowed: scripts run without a bundler.

  import type { Script } from "@ludra/core";
  export default {
    start(ctx) {},           // once, on the entity's first frame (scene entities: before input on frame 1)
    update(ctx) {},          // every frame, after player input, before physics
    touch(ctx, other) {},    // when this entity starts touching another body (after physics)
    click(ctx) {},           // when the pointer clicks this entity (clickable, or a ui button)
    drop(ctx, { on, pile, from }) {}, // when this dragged entity is let go (already moved: put it back to refuse)
    draw(ctx) {},            // paint this entity in world space (browser only, every rendered frame)
    drawUI(ctx) {},          // paint screen-space UI; replaces the default HUD and win screen
    drawMenu(ctx) {},        // paint the pause / title menu yourself (ctx.menu: title, items, selected)
    sound(ctx) {},           // make sound with the real Web Audio API (browser only, every rendered frame)
    render(ctx) {},          // 3D: build and animate anything with the real three.js (browser only, every frame)
  } satisfies Script;

ctx.self      the entity: id, x, y, vx, vy, rotation, angularVelocity, 3D: z, vz (read/write); grounded, mass, width, height, exists (read);
              applyImpulse(x, y, at?)  strike it (velocity += impulse / mass)    applyForce(x, y, at?)  push every frame;
              tween({ property, to | by, duration, ease?, delay?, repeat? })  ease x, y, rotation, scale or opacity;
              state (object kept between frames, testable as "<id>.state.<key>");
              has("component"), touches(otherOrId); health, maxHealth (read; with a "health" component)
              grace (read): seconds left of a respawned player's grace (enemies and hits spare it; its sprite blinks)
              card { face, back, up, suit, rank, pile } and ui { text, value, enabled, visible, ... }: writable fields
              shooter { projectile, rate, aim, trigger, range, pattern.count/spread/spin, ... }: writable (boss phases, power-ups)
              vehicle { speed, drifting, offTrack (read); maxSpeed, accel, turn, grip, boostsLeft, ... (write) }
              team (read): its health's team, for friend or foe (world.all("health").filter(e => e.team !== self.team))
              gridMove { col, row, player (read); kind, ai, attack, push, pushable, slide, solid, speed, every (write) }
              melee { phase "ready" | "windup" | "active" | "recovery", timer (read): telegraph the wind-up;
                      damage, reach, width, height, windup, active, recovery, knockback (write) }
              flight { now (forward speed, read; a plane never drops below minSpeed); speed, minSpeed, maxSpeed, accel, ... (write) }
              clickable { enabled, drag, return, snap, select }: writable (enabled = false ignores the pointer)
              track { points, loop, laps, width, ... } (read-only copy)
              look { yaw, pitch, eye { x, y, z }, dir { x, y, z } } (3D, read): where a looking character aims
ctx.world     pointer          { x, y (world px), screenX, screenY, down, pressed, released, over (entity), present }
              selected, select(entities)   what clickable { select: true } things are selected (click or box)
              deck(name)        a pile of cards: size, cards(), top(), has(c), shuffle(), draw(to, n?), put(c, at?), pileOf(c)
              grid              cell, x, y (cell 0,0's corner), columns, rows, moves, cellOf(e), toCell(x, y), center(col, row), at(col, row),
                                free(col, row), wall(col, row), move(e, dx, dy), place(e, col, row), swap(a, b),
                                matches(min = 3) -> groups, fall() -> moved, fullRows() -> rows   (see ludra components grid)
              undo()            takes back the last grid move     turn, endTurn()   turns (scene "turns")
ctx.world     time, frame, width, height, deaths, won, lost, exit (read); score, lives (read/write)
              items.get(name), items.add(name, n?), items.take(name, n?) -> bool, items.all()   the inventory
              flags             story state: world.flags.metSmith = true; if (world.flags.quest === "done") ...
              talking           the open conversation { entity, line, choice, text, speaker, choices } | undefined
              get(id), all(component?), player()
              spawn({ id?, prefab?, components? }) -> entity    destroy(entityOrId)
              kill(entityOrId)  players respawn, others are destroyed
              win()             completes the level        lose()   game over
              goto(scenePath)   moves on to another scene (title -> level 1, a door to the next room)
              emit(name, data?) custom event: counted by "events.<name>" in tests, usable as an effects key
              damage(entityOrId, amount, { knockback? }) -> bool   hurt it like a hit (events, invulnerability, dead at 0)
              heal(entityOrId, amount)   alive(team) -> count of living things with health   wave (the wave under way)
              race              the race on the scene's track: laps, countdown, racers [{ id, lap, place, best, finished }] | undefined
              beat              the beat clock: bpm, beat, index, phase 0..1, onBeat, notes (tally), upcoming | undefined
              random()          deterministic, seeded by world.seed. Never use Math.random or Date
              math.sin/cos/atan2/atan/asin   deterministic trigonometry (radians). Game logic never uses
                                Math.sin, Math.cos, Math.atan2...: they round differently per machine
              raycast(from, to, { ignore?, sensors? }) -> { entity, x, y, distance, normal } | undefined
              findPath(from, to, { size?, cell? }) -> [{ x, y }, ...] | undefined   2D: a way around walls
                                (static bodies) for a walker size px wide, as waypoints to walk in order; ends
                                at to. Enemies, companions, units: steer toward path[0] each frame.
                                3D: { x, y, z } points, around what blocks a walker (size 0.8 m, height 1.8 m)
              progress.exists  a saved game exists; progress.save() fires "saved", progress.clear() fires "cleared";
                                progress.continue() goes to the saved game (for a title screen with its own drawUI).
                                The browser saves by itself when a scene starts and at checkpoints
              physics.name     "arcade" or "rapier"
              physics.raw       rapier only: { RAPIER, world, body(e), collider(e), toRapier(p), fromRapier(p) }:
                                the whole Rapier API (Rapier is y-up: convert points). Not in draw hooks.
ctx.events    what happened since this entity's last update, oldest first: [{ name, time, x, y, entity, data }]
              data holds the details: bump { other }, hit { from, by, amount, health }, dead { from, team },
              command { ids } (x, y: where), select { ids }, click {}, custom events: what emit was given.
              React in update:  for (const e of ctx.events) if (e.name === "bump" && e.entity === self.id) ...
              Each event reaches each update once; deterministic, and saved with the world.
ctx.input     held(action), pressed(action)   actions: left right up down jump action
ctx.params    the "params" object from the script component
ctx.dt        seconds per frame (1/60)

Drawing: draw and drawUI get the real Canvas 2D context, so there are no limits on looks.
ctx.g         CanvasRenderingContext2D: gradients, shadowBlur glow, globalCompositeOperation ("lighter" for
              additive light), paths, text with any loaded font, ctx.g.filter, drawImage...
              draw: origin is the world (use self.x/self.y); drawUI: origin is the screen top-left
ctx.time      simulation seconds; animate with it so screenshots are reproducible
ctx.local     per-entity presentation memory (trails, tweens); not game state
ctx.view      width, height, cameraX, cameraY, zoom
ctx.recent(name?, seconds = 0.5)   recent events [{ name, time, x, y, entity, data }]: flash on hit, pop scores
ctx.image(path)   a loaded image (sprite images and string params ending in .svg/.png/... are preloaded)
ctx.burst(x, y, particles?)  ctx.shake(px)  ctx.random()   presentation-only helpers
ctx.pixelText(text, x, y, { scale, color, align, shadow, locale })   sharp 5×7 capitals with Turkish and Latin marks; "tr" gives İ and I their place
self/world/params as in update, but read-only: changing the game in a draw hook is an error.

Sound: the sound hook gets the real Web Audio API, so there are no limits on sound either.
ctx.audio     the AudioContext (createOscillator, createBiquadFilter, createConvolver, currentTime...)
ctx.out       connect your nodes here (the scene's bus; mute and scene changes are handled)
ctx.events    game events since the last call: answer them with sound
ctx.play(name, { volume?, pitch? })   a preset, one of the scene's "sounds", or an audio file
ctx.local, ctx.time, ctx.random(), self/world/params read-only, as in draw hooks
Run "ludra components sounds" for scene "sounds" (your own synthesized sounds) and "music" (tracks of notes).

3D: the render hook gets the real three.js, so 3D looks have no limits either.
ctx.THREE     the three.js module (Mesh, ShaderMaterial, Points, InstancedMesh, Line, CanvasTexture...)
ctx.object    this entity's THREE.Group, moved and turned with it: add children in its local space
ctx.scene, ctx.camera, ctx.renderer   the THREE.Scene, the camera placed by camera3d, the WebGLRenderer
ctx.addon(path)      await a three.js addon once, e.g. "postprocessing/EffectComposer.js", keep it in ctx.local
ctx.setRender(fn)    draw each frame yourself (an EffectComposer chain); undefined goes back to the default
ctx.local, ctx.time, ctx.recent(), ctx.view, ctx.random(), self/world/params read-only, as in draw hooks
3D game logic: self.z, self.vz, self.rotationX, self.rotationY, self.spin { x, y, z } (deg/s),
self.applyImpulse({ x, y, z }, at?), self.applyForce({ x, y, z }, at?), world.raycast({ x, y, z }, { x, y, z }),
world.physics.raw: { RAPIER, world, body(e), collider(e), joint(e, i?) }, the whole Rapier 3D API.

Scene-level presentation (all optional):
  "fonts": { "Orbitron": "google", "Pixel": "assets/pixel.woff2" }   load fonts for ctx.g.font
  "postfx": { "shader": "shaders/crt.frag", "uniforms": { "strength": 0.6 } }
     a GLSL ES 1.0 fragment shader over the whole frame. It gets: uniform sampler2D u_image;
     uniform vec2 u_resolution; uniform float u_time; varying vec2 v_uv; plus each uniform as a float.

Scripts in scripts/ are loaded even if no entity uses them, so world.spawn can attach them.
Errors name the file, entity, hook and frame.`;

export type ScriptModules = ReadonlyMap<string, Script> | Readonly<Record<string, Script>>;

export function getScript(modules: ScriptModules | undefined, src: string): Script | undefined {
  if (!modules) return undefined;
  return modules instanceof Map ? modules.get(src) : (modules as Record<string, Script>)[src];
}

/** A script threw, or was used wrongly. Names the file, entity, hook and frame. */
export class ScriptError extends Error {
  readonly src: string;
  readonly entity: string;
  readonly hook: string;
  readonly frame: number;

  constructor(details: { src: string; entity: string; hook: string; frame: number }, message: string, options?: ErrorOptions) {
    super(`${details.src} (${details.hook} on entity "${details.entity}", frame ${details.frame}): ${message}`, options);
    this.src = details.src;
    this.entity = details.entity;
    this.hook = details.hook;
    this.frame = details.frame;
  }
}

/** Checks that a loaded module looks like a script. */
export function validateScriptModule(module: unknown, src: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const script = (module as { default?: unknown } | null)?.default;
  if (typeof script !== "object" || script === null) {
    diagnostics.push({
      severity: "error",
      code: "E_SCRIPT_NO_DEFAULT_EXPORT",
      path: src,
      message: `${src} must default-export an object with script hooks.`,
      fix: "Use: export default { update({ self, world }) { ... } } satisfies Script;",
    });
    return diagnostics;
  }
  for (const [key, value] of Object.entries(script)) {
    if (!(SCRIPT_HOOKS as readonly string[]).includes(key)) {
      const suggestion = closestName(key, SCRIPT_HOOKS);
      diagnostics.push({
        severity: "warning",
        code: "W_SCRIPT_UNKNOWN_HOOK",
        path: `${src} → ${key}`,
        message: `"${key}" is not a script hook, so it is never called.`,
        fix: `${suggestion ? `Did you mean "${suggestion}"? ` : ""}Hooks are ${SCRIPT_HOOKS.join(", ")}. Put helpers outside the exported object.`,
      });
    } else if (typeof value !== "function") {
      diagnostics.push({ severity: "error", code: "E_SCRIPT_HOOK_NOT_FUNCTION", path: `${src} → ${key}`, message: `"${key}" must be a function.` });
    }
  }
  return diagnostics;
}

/** Scripts run in the engine without a bundler, so they cannot import runtime code. */
export function findRuntimeImports(source: string): string[] {
  const imports: string[] = [];
  for (const match of source.matchAll(/^\s*import\s+(?!type\b)([^;\n]*?)\s+from\s+["']([^"']+)["']/gm)) imports.push(match[2]!);
  for (const match of source.matchAll(/^\s*import\s+["']([^"']+)["']/gm)) imports.push(match[1]!);
  return imports;
}
