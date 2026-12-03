import {
  resolveComponent,
  type Body,
  type Camera,
  type Camera3D,
  type Character,
  type Chase,
  type Light,
  type Mesh,
  type Collectible,
  type Emitter,
  type Goal,
  type Hazard,
  type Item,
  type Lock,
  type Joint,
  type Patrol,
  type Platformer,
  type ScriptComponent,
  type Sprite,
  type Topdown,
  type Transform,
} from "./components.ts";
import {
  getScript,
  ScriptError,
  type DrawContext,
  type SoundContext,
  type RenderContext,
  type Script,
  type ScriptContext,
  type ScriptEntity,
  type ScriptEvent,
  type ScriptInput,
  type ScriptModules,
  type ScriptWorld,
  type SpawnDef,
} from "./script.ts";
import { asin, atan, atan2, cos, sin } from "./dmath.ts";
import {
  addItem,
  applyEffects,
  DEFAULT_RANGE_2D,
  DEFAULT_RANGE_3D,
  pickDialogue,
  resolveDialogues,
  resolveNext,
  shownChoices,
  takeItem,
  talkingView,
  type Conversation,
  type Dialogue,
  type Flag,
  type Talking,
} from "./story.ts";
import { buildGrid, findPath, type NavGrid } from "./nav.ts";
import {
  aliveByTeam,
  applyDamage,
  combatAfterPhysics,
  combatBeforePhysics,
  createCombat,
  heal,
  knocked,
  restoreHealth,
  teamOf,
  type CombatEvent,
  type CombatHost,
  type DamageState,
  type Facing,
  type HealthState,
  type MeleeState,
  type ProjectileState,
  type ShooterState,
} from "./combat.ts";
import { copyWaves, createSpawn, createWaves, currentWave, spawnBeforePhysics, updateWaves, type SpawnerState, type WaveDef, type WavesState } from "./spawn.ts";
import { crashed, fly, lookAndWalk, newFlightState, thirdPersonPose, viewOf, type Flight, type FlightState } from "./motion3d.ts";
import { beatView, newBeatState, updateBeat, type Beat, type BeatState, type BeatEvent } from "./beat.ts";
import { raceView, updateFollowers, updateTracks, type FollowState, type TrackState } from "./track.ts";
import { driveVehicle2D, driverControl, keyControl, newVehicleState, NO_CONTROL, steerVehicle3D, VEHICLE_3D, type Driver, type Vehicle, type VehicleEvent, type VehicleState } from "./vehicle.ts";
import { createPhysics, physicsEngineName } from "./engines.ts";
import { cameraGoal, type CameraZone } from "./camera.ts";
import { pointerOf, type PointerInput } from "./input.ts";
import {
  cloneInteraction,
  fillText,
  layoutPiles,
  moveCard,
  newInteraction,
  pileOf,
  pointerTarget,
  select,
  setUpPiles,
  shuffle,
  updateInteraction,
  type Card,
  type Clickable,
  type InteractionHost,
  type InteractionState,
  type Pile,
  type UIElement,
} from "./ui.ts";
import {
  cellAt,
  cellCenter,
  endTurn,
  fall,
  findMatches,
  freeCell,
  fullRows,
  isWall,
  moversAt,
  newGridState,
  placeMover,
  resolveGrid,
  resolveTurns,
  scriptedStep,
  swap,
  undo,
  updateGrid,
  type GridDef,
  type GridHost,
  type GridMove,
  type GridMoveState,
  type GridState,
  type TurnsDef,
} from "./grid.ts";
import { advanceTween, createTween, startTween, type Tween, type TweenState } from "./tween.ts";
import { at, feet, type PhysicsEngine, type PhysicsHost } from "./physics.ts";
import { FIXED_DT } from "./time.ts";
import { EVENT_TYPES, type Action, type Diagnostic, type EntityDef, type SceneDef } from "./types.ts";
import { mergeComponents, validateScene } from "./validate.ts";

export interface BodyState extends Body {
  grounded: boolean;
  /** The solid this body is standing on, so moving platforms can carry it. */
  standingOn?: Entity;
}

export interface PlatformerState extends Platformer {
  coyoteTimer: number;
  /** True from a player-initiated jump until the apex, so only those jumps are cut short on release. */
  jumping: boolean;
  bufferTimer: number;
}

export interface PatrolState extends Patrol {
  originX: number;
  originY: number;
  originZ: number;
}

/** What a hunter is doing: waiting (or patrolling), hunting, searching where the target was, or going home. */
export interface ChaseState extends Chase {
  mode: "idle" | "hunt" | "search" | "home";
  homeX: number;
  homeY: number;
  homeZ: number;
  /** Where it last saw the target. */
  lastX: number;
  lastY: number;
  lastZ: number;
  /** Frames of searching left. */
  searchLeft: number;
  /** The way it's walking, next waypoint first, and frames until it looks for a new one. */
  path: { x: number; y: number; z?: number }[];
  repathIn: number;
}

export interface CharacterState extends Character {
  /** Degrees it looks up (+) or down (-), with `look`. Its turn is rotation y. */
  pitch: number;
  coyoteTimer: number;
  jumping: boolean;
  bufferTimer: number;
}

export interface ScriptState extends ScriptComponent {
  module: Script;
  started: boolean;
  /** How many of world.events its update hooks have been shown (ctx.events). */
  seen: number;
  /** Ids of entities touched last frame, so `touch` fires only when touching starts. */
  touching: Set<string>;
}

export interface Entity {
  id: string;
  /** Script-owned data, kept between frames and included in snapshots. */
  state: Record<string, unknown>;
  /** Set once destroyed or collected, so stale script handles report `exists: false`. */
  removed?: boolean;
  script?: ScriptState;
  transform: Transform;
  body?: BodyState;
  sprite?: Sprite;
  platformer?: PlatformerState;
  /** The 3D player. */
  character?: CharacterState;
  topdown?: Topdown;
  /** Where a player respawns after dying. */
  spawn?: { x: number; y: number; z: number };
  /** Frames left of a player's respawn grace: hazards, hunters and hits leave it alone, and it blinks. */
  grace?: number;
  collectible?: Collectible;
  patrol?: PatrolState;
  chase?: ChaseState;
  hazard?: Hazard;
  goal?: Goal;
  /** Picked up into world.items. */
  item?: Item;
  /** A door that opens with an item. */
  lock?: Lock;
  /** What it says when the player talks to it: the first whose when/has holds. */
  dialogue?: Dialogue[];
  checkpoint?: Record<string, never>;
  /** Every joint this entity's `joint` component declares (one object or a list). */
  joints?: Joint[];
  emitter?: Emitter;
  camera?: Camera;
  cameraZone?: CameraZone;
  /** 3D presentation, read by the renderer (@ludra/three). */
  mesh?: Mesh;
  light?: Light;
  camera3d?: Camera3D;
  /** Tweens declared on the entity or started by its scripts. */
  tweens?: TweenState[];
  /** Combat (combat.ts): what it can take, deal, fire and swing, and which way it faces. */
  health?: HealthState;
  damage?: DamageState;
  projectile?: ProjectileState;
  shooter?: ShooterState;
  melee?: MeleeState;
  facing?: Facing;
  /** Spawning (spawn.ts). */
  spawner?: SpawnerState;
  /** A car: the player's, or a driver's (v1.0 motion). */
  vehicle?: VehicleState;
  driver?: Driver;
  /** A race track or a path, with its racers' progress. */
  track?: TrackState;
  /** Walking along a track's points. */
  follow?: FollowState;
  /** The scene's beat clock and rhythm chart. */
  beat?: BeatState;
  /** A plane or a ship the player flies. */
  flight?: FlightState;
  /** The pointer can click, drag or select it. */
  clickable?: Clickable;
  /** A screen-space element: button, panel, text, bar or slot. */
  ui?: UIElement;
  card?: Card;
  /** Where a pile of cards lies. */
  pile?: Pile;
  /** Moves a cell at a time on the scene's grid. */
  gridMove?: GridMoveState;
  /** A cell that wants a pushable mover on it (sokoban). */
  gridTarget?: Record<string, never>;
}

/** `x`/`y` is where it happened, e.g. the coin's position for "collect" or the feet for "land". */
/** `z` is there in 3D worlds only. */
export type GameEvent = { frame: number; time: number; x: number; y: number; z?: number } & (
  | { type: "jump"; entity: string }
  | { type: "land"; entity: string }
  | { type: "collect"; entity: string; item: string; score: number }
  | { type: "die"; entity: string; cause: string }
  | { type: "stomp"; entity: string; enemy: string; score: number }
  | { type: "win"; entity: string; goal: string }
  | { type: "bounce"; entity: string; other: string }
  | { type: "checkpoint"; entity: string; checkpoint: string }
  | { type: "gameover"; entity: string; cause: string }
  | { type: "goto"; entity: string; scene: string }
  /** A hunter (`chase`) saw its target and goes after it. */
  | { type: "spot"; entity: string }
  /** A hunter lost its target and stopped searching. */
  | { type: "giveup"; entity: string }
  /** A script saved the player's progress (world.progress.save()). */
  | { type: "saved"; entity: string }
  /** A script cleared the saved progress (world.progress.clear()). */
  | { type: "cleared"; entity: string }
  /** A player picked up an `item` entity (`item`), adding `count` of `name` to world.items. */
  | { type: "pickup"; entity: string; item: string; name: string; count: number }
  /** A player carrying the item opened a `lock` (`lock` is its id). */
  | { type: "unlock"; entity: string; lock: string; needs: string }
  /** A player without the item touched a `lock`. */
  | { type: "locked"; entity: string; lock: string; needs: string }
  /** A conversation opened: `entity` is who the player talks to. */
  | { type: "talk"; entity: string; player: string }
  /** A line was shown. */
  | { type: "say"; entity: string; line: number; text: string; speaker: string }
  /** The player picked a choice (`choice` is its index in the line's choices). */
  | { type: "choose"; entity: string; line: number; choice: number; text: string }
  /** A conversation ended. */
  | { type: "endtalk"; entity: string }
  /** A racer passed a track's gate (`gate` is its point index). */
  | { type: "gate"; entity: string; track: string; gate: number }
  /** A racer finished a lap: `lap` laps done, `lapTime` in seconds, `best` when it is its fastest. */
  | { type: "lap"; entity: string; track: string; lap: number; lapTime: number; best: boolean }
  /** A racer finished the race in `place`, `raceTime` seconds in all. */
  | { type: "finish"; entity: string; track: string; place: number; raceTime: number }
  /** A vehicle boosted: "boost" (jump) or "drift" (a long drift's mini-turbo). */
  | { type: "boost"; entity: string; kind: "boost" | "drift" }
  /** A follower reached the end of its path. */
  | { type: "arrive"; entity: string; path: string }
  /** A new whole beat of the scene's beat clock (`beat` is its number from 0). */
  | { type: "beat"; entity: string; beat: number }
  /** A chart note was judged: `judge` perfect, good or miss; `offset` seconds late (negative: early); `note` its index. */
  | { type: "note"; entity: string; lane: string; judge: "perfect" | "good" | "miss"; offset: number; note: number }
  /** The pointer clicked a clickable or a ui button (pressed and let go on it). */
  | { type: "click"; entity: string }
  /** The pointer came over a clickable or a ui element. */
  | { type: "hover"; entity: string }
  /** A drag began / ended. `on` is what it was let go over (null for nothing), `pile` the pile that took it. */
  | { type: "drag"; entity: string }
  | { type: "drop"; entity: string; on: string | null; pile?: string }
  /** The selection changed (`ids`, in order); `entity` is the first, or "" for none. */
  | { type: "select"; entity: string; ids: string[] }
  /** A click on the ground with something selected: "go there". */
  | { type: "command"; entity: string; ids: string[] }
  /** A card went from one pile to another (`from` null when it was in none). */
  | { type: "deal"; entity: string; from: string | null; to: string }
  /** A gridMove went to a cell; something was pushed (`by` pushed it); a mover was stopped by a solid one (`other`). */
  | { type: "move"; entity: string; col: number; row: number }
  | { type: "push"; entity: string; by: string; col: number; row: number }
  | { type: "bump"; entity: string; other: string }
  /** world.undo() or the undo key took a move back (`moves`: the count now). */
  | { type: "undo"; entity: string; moves: number }
  /** A new turn began (scene `turns`). */
  | { type: "turn"; entity: string; turn: number }
  /** Fired by a script with world.emit(name, data). */
  | { type: "custom"; name: string; entity: string; data?: unknown }
  /** hit, dead, shoot, swing, spawn, wave, waveclear: see combat.ts. */
  | CombatEvent
);

type EventPayload = GameEvent extends infer E ? (E extends GameEvent ? Omit<E, "frame" | "time"> : never) : never;

export interface EntitySnapshot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  grounded: boolean;
  /** Degrees, clockwise. Present only when the entity is rotated (rapier physics). 3D: around z. */
  rotation?: number;
  /** 3D only: depth position and velocity, always present in a 3D world. */
  z?: number;
  vz?: number;
  /** 3D only: degrees around x and y, present when not 0. */
  rotationX?: number;
  rotationY?: number;
  /** Present when a script stored data on the entity. */
  state?: Record<string, unknown>;
  /** Health left, when it has a "health" component. */
  health?: number;
}

export interface WorldOptions {
  /** Loaded script modules, keyed by the `src` path used in the scene. */
  scripts?: ScriptModules;
  /** The physics engine that moves bodies. Defaults to the one the scene names (`world.physics`), arcade if none. */
  physics?: PhysicsEngine;
  /** Values carried over from the previous scene, so a run keeps its score and lives. */
  carry?: { score?: number; deaths?: number; lives?: number; items?: Record<string, number>; flags?: Record<string, Flag> };
  /** Saved progress the host holds (localStorage in a browser): whether there is some, and its scene. Read by world.progress. */
  progress?: { exists: boolean; scene?: string };
  /** Start every player at this checkpoint (an entity id), as if it had just been reached: Continue does this. */
  checkpoint?: string;
  /** The canvas size in px, to turn screen points into world points (the pointer, `ui`). Defaults to 960 x 540. */
  view?: { width: number; height: number };
}

/** The pointer (mouse, touch or pen) as the simulation sees it this frame. See `World.pointer`. */
export interface PointerState {
  /** Where it is in the world (px). */
  x: number;
  y: number;
  /** Where it is on the screen (canvas px, as `ui` is laid out). */
  sx: number;
  sy: number;
  down: boolean;
  /** Went down / up this frame. */
  pressed: boolean;
  released: boolean;
  /** The id of the entity under it: a `ui` element first, then a `clickable`, then the smallest thing there. */
  over: string | undefined;
  /** False until a host or input script has said where the pointer is. */
  present: boolean;
}

export interface WorldSnapshot {
  frame: number;
  time: number;
  score: number;
  deaths: number;
  won: boolean;
  lost: boolean;
  /** Lives left; undefined when the scene has unlimited retries. */
  lives?: number;
  /** What the player carries, by item name. Left out while the player carries nothing (as flags while none is set). */
  items?: Record<string, number>;
  flags?: Record<string, Flag>;
  /** Who the player is talking to, when a conversation is open. */
  talking?: string;
  /** Living things with health, by team. Present while anything has health. */
  alive?: Record<string, number>;
  /** The wave under way (from 1; 0 before the first), when the scene has waves. */
  wave?: number;
  /** The race on the scene's track, when there is one: each racer's lap, place and best lap. */
  race?: Record<string, { lap: number; place: number; best: number; finished: boolean }>;
  /** The rhythm chart's tally, when the scene has a beat with notes. */
  notes?: { perfect: number; good: number; miss: number; combo: number; maxCombo: number; hit: number; total: number };
  /** Where the pointer is, once there is one. */
  pointer?: { x: number; y: number; down: boolean; over?: string };
  /** Card piles (card ids, bottom first) in a scene with cards, and the selection while something is selected. */
  piles?: Record<string, string[]>;
  selected?: string[];
  /** Grid games: moves made, and turns played when the scene has turns. */
  moves?: number;
  turn?: number;
  entities: Record<string, EntitySnapshot>;
}

export class SceneValidationError extends Error {
  readonly diagnostics: Diagnostic[];

  constructor(diagnostics: Diagnostic[]) {
    const errors = diagnostics.filter((d) => d.severity === "error");
    super(`Scene has ${errors.length} error(s): ${errors.map((d) => `${d.path}: ${d.message}`).join("; ")}`);
    this.diagnostics = diagnostics;
  }
}

const DEFAULT_GRAVITY = 1800;
/** 3D worlds are in metres: Earth's gravity, in m/s². */
const DEFAULT_GRAVITY_3D = 9.81;
/** When jump is released early, upward speed is capped to this fraction of jumpSpeed. */
const JUMP_CUT = 0.45;
/** Upward speed after stomping an enemy, as a fraction of jumpSpeed. */
const STOMP_BOUNCE = 0.6;
/** How far a player's feet may sink into an enemy and still count as a stomp. */
const STOMP_TOLERANCE = 8;
const STOMP_TOLERANCE_3D = 0.15;
const PATROL_EPSILON = 1e-9;
/** 3D: players falling below this height die, unless the scene sets world.fallLimit. */
const DEFAULT_FALL_LIMIT = -50;
/** A platformer this far below the bottom of the world has fallen out of it. */
const FALL_MARGIN = 100;
/** Bodies this close count as touching for `touch` hooks, so solids (doors, walls) can be touched too. */
const TOUCH_MARGIN = 1;
const EPSILON = 1e-4;

const SAVED = Symbol("saved");
/** Built-in since v1.0 (combat), so scripts written before may still emit them as their own events. */
const COMBAT_EVENT_NAMES: ReadonlySet<string> = new Set(["hit", "dead", "shoot", "swing", "spawn", "wave", "waveclear"]);
/** What the player's controls get while a conversation has the keys. */
const NO_INPUT: ReadonlySet<Action> = new Set();

/** A moment of a world, from `World.save`. Its contents are the engine's own business. */
export interface WorldSave {
  readonly frame: number;
  readonly time: number;
  readonly [SAVED]: {
    entities: Entity[];
    events: GameEvent[];
    score: number;
    deaths: number;
    won: boolean;
    lost: boolean;
    lives: number | undefined;
    exit: string | undefined;
    reached: string[];
    previousInput: Action[];
    tweenEvents: number;
    seed: number;
    spawnCount: number;
    physics: unknown;
    progress: { exists: boolean; scene: string | undefined; resume: boolean };
    checkpointReached: string | undefined;
    items: Record<string, number>;
    flags: Record<string, Flag>;
    conversation: Conversation | undefined;
    lockTouching: string[];
    waves: WavesState | undefined;
    pointer: PointerState;
    pointerInput: PointerInput | undefined;
    interaction: InteractionState;
    gridState: GridState;
  };
}

/**
 * Deep copies of the entities. References between them (what a body stands on) point at the
 * copies; script modules (code, not state) are shared.
 */
function cloneEntities(entities: readonly Entity[]): Entity[] {
  const memo = new Map<object, unknown>();
  const copy = (value: unknown, key?: string): unknown => {
    if (value === null || typeof value !== "object" || key === "module") return value;
    const known = memo.get(value);
    if (known !== undefined) return known;
    if (Array.isArray(value)) {
      const out: unknown[] = [];
      memo.set(value, out);
      for (const item of value) out.push(copy(item));
      return out;
    }
    if (value instanceof Set) {
      const out = new Set<unknown>();
      memo.set(value, out);
      for (const item of value) out.add(copy(item));
      return out;
    }
    if (value instanceof Map) {
      const out = new Map<unknown, unknown>();
      memo.set(value, out);
      for (const [k, v] of value) out.set(k, copy(v));
      return out;
    }
    if (ArrayBuffer.isView(value)) return (value as unknown as { slice(): unknown }).slice();
    const out: Record<string, unknown> = {};
    memo.set(value, out);
    for (const [k, v] of Object.entries(value)) out[k] = copy(v, k);
    return out;
  };
  return entities.map((e) => copy(e) as Entity);
}

/**
 * The simulation. It advances only through `step`, one fixed frame at a time,
 * and contains no randomness or wall-clock time, so the same scene and inputs
 * always produce the same result.
 */
/** world.math: trigonometry with the same bits on every machine, for game logic in scripts. */
const SCRIPT_MATH = Object.freeze({ sin, cos, atan2, atan, asin });

export class World {
  /** 2, or 3 for a 3D world (metres, +y up, Rapier 3D). */
  readonly dimensions: 2 | 3;
  /** 3D: players falling below this height die. */
  readonly fallLimit: number;
  readonly width: number;
  readonly height: number;
  readonly gravity: number;
  readonly background: string;
  readonly entities: Entity[];
  readonly events: GameEvent[] = [];
  frame = 0;
  score = 0;
  deaths = 0;
  /** Set when a player reaches a goal. The simulation stops changing after that. */
  won = false;
  /** Set when the game is over: out of lives, or a script called world.lose(). */
  lost = false;
  /** Lives left, or undefined for unlimited retries. */
  lives: number | undefined;
  /** The scene to play next (a won goal's `next`, or world.goto). Hosts that can load scenes move on to it. */
  exit: string | undefined;
  /** The checkpoint players last reached (or started at), for a host saving progress. */
  checkpointReached: string | undefined;
  /** Saved progress as scripts see it (world.progress). `resume`: the exit is world.progress.continue(), so the host starts it from the save. */
  progress: { exists: boolean; scene: string | undefined; resume: boolean };
  /** False when the scene opts out of saving (`"world": { "save": false }`). */
  readonly saves: boolean;
  /** Frames a respawned player can't be hurt for (world.respawnGrace). */
  readonly respawnGrace: number;
  /** What the player carries: item name → count. Carried to the next scene. Scripts use world.items. */
  readonly items: Record<string, number> = {};
  /** Story state: flag name → value. Carried to the next scene. */
  readonly flags: Record<string, Flag> = {};
  /** The open conversation, if any. */
  private conversation: Conversation | undefined;
  /** player>lock pairs touching last frame, so "locked" fires once per touch. */
  private lockTouching = new Set<string>();
  /** The canvas size, for screen points. */
  readonly view: { width: number; height: number };
  /** The pointer this frame. Read-only outside the world: hosts move it through the input they step on. */
  readonly pointer: PointerState = { x: 0, y: 0, sx: 0, sy: 0, down: false, pressed: false, released: false, over: undefined, present: false };
  /** The pointer as the input last gave it, so a point given on the screen stays there as the camera moves. */
  private pointerInput: PointerInput | undefined;
  /** Clicks, drags, the selection and card piles (see ui.ts). Read it; change it through the script API. */
  interaction: InteractionState = newInteraction();
  /** The scene's grid, when it has one (or has gridMove things), its turns, and moves, turn and undo history. */
  gridDef: GridDef | undefined;
  readonly turns: TurnsDef | undefined;
  gridState: GridState = newGridState();
  private readonly prefabs: Record<string, { components: Record<string, Record<string, unknown>> }>;
  private readonly reached = new Set<string>();
  /** Moves bodies; gameplay below only talks to it through velocities, grounded and overlaps. */
  readonly physics: PhysicsEngine;
  private readonly physicsHost: PhysicsHost;
  private previousInput: ReadonlySet<Action> = new Set();
  /** World events the tweens have already looked at, to start those waiting for one. */
  private tweenEvents = 0;
  private readonly scripts: ScriptModules | undefined;
  private seed: number;
  private spawnCount = 0;
  private readonly handles = new WeakMap<Entity, ScriptEntity>();
  private scriptApi: ScriptWorld | undefined;
  /** Navigation grids by cell and walker size, kept while the walls stay the same. */
  private navGrids = new Map<string, NavGrid>();
  private navWalls = "";
  private navGrids3D = new Map<string, { grid: NavGrid; x0: number; z0: number }>();
  private scriptInput: ScriptInput = { held: () => false, pressed: () => false };
  /** The script hook currently running, for error messages and event attribution. */
  private current: { entity: Entity; hook: string } | undefined;
  /** True while a draw hook runs: the game can't be changed then. */
  private drawing = false;
  /** The scene's waves (spawn.ts). */
  readonly waveDefs: readonly WaveDef[];
  private waves: WavesState | undefined;
  private combat: CombatHost | undefined;
  /** Prefabs combat has spawned, already checked: a bullet hell spawns hundreds a second. Not game state. */
  private readonly checkedPrefabs = new Map<string, Record<string, Record<string, unknown>>>();
  /** The tempo of the scene's generated music, for a beat that follows it. */
  private musicTempo: number | undefined;

  constructor(scene: SceneDef, options: WorldOptions = {}) {
    this.dimensions = scene.world?.dimensions ?? 2;
    this.fallLimit = scene.world?.fallLimit ?? DEFAULT_FALL_LIMIT;
    this.width = scene.world?.width ?? 960;
    this.height = scene.world?.height ?? 540;
    this.gravity = scene.world?.gravity ?? (this.dimensions === 3 ? DEFAULT_GRAVITY_3D : DEFAULT_GRAVITY);
    this.background = scene.world?.background ?? "#1d2333";
    this.seed = scene.world?.seed ?? 1;
    this.view = options.view ?? { width: 960, height: 540 };
    this.turns = resolveTurns(scene.turns);
    if (scene.grid || scene.turns || scene.entities.some((e) => e.components.gridMove)) this.gridDef = resolveGrid(scene.grid, this);
    this.scripts = options.scripts;
    this.prefabs = scene.prefabs ?? {};
    this.score = options.carry?.score ?? 0;
    this.deaths = options.carry?.deaths ?? 0;
    this.lives = options.carry?.lives ?? scene.world?.lives;
    this.saves = scene.world?.save !== false;
    this.respawnGrace = Math.round((scene.world?.respawnGrace ?? 1) / FIXED_DT);
    this.progress = { exists: this.saves && (options.progress?.exists ?? false), scene: options.progress?.scene, resume: false };
    Object.assign(this.items, options.carry?.items);
    Object.assign(this.flags, options.carry?.flags);
    this.physics = options.physics ?? createPhysics(physicsEngineName(scene), { width: this.width, height: this.height, gravity: this.gravity });
    const world = this;
    this.physicsHost = {
      get entities() {
        return world.entities;
      },
      width: this.width,
      height: this.height,
      gravity: this.gravity,
      emit: (event) => this.emit(event),
    };
    this.waveDefs = scene.waves ?? [];
    this.waves = createWaves(scene.waves);
    this.musicTempo = typeof scene.music === "object" && scene.music !== null && scene.music.src === undefined ? (scene.music.tempo ?? 110) : undefined;
    this.entities = [];
    for (const def of scene.entities) this.entities.push(this.createEntity(def));
    if (this.entities.some((e) => e.card || e.pile)) setUpPiles(this.entities, this.interaction, () => this.random());
    if (options.checkpoint !== undefined) this.startAtCheckpoint(options.checkpoint);
  }

  /** Every player starts at a checkpoint, which counts as reached (no event: nothing was touched). */
  private startAtCheckpoint(id: string): void {
    const checkpoint = this.get(id);
    // A save from an older version of the scene: start where the scene starts.
    if (!checkpoint?.checkpoint || !checkpoint.body) return;
    for (const player of this.players()) {
      this.reached.add(`${player.id}>${checkpoint.id}`);
      this.respawnAt(player, checkpoint);
      player.transform.x = player.spawn!.x;
      player.transform.y = player.spawn!.y;
      player.transform.z = player.spawn!.z;
    }
    this.checkpointReached = checkpoint.id;
  }

  /** Validates raw scene JSON and builds a world, throwing on errors. */
  static fromJSON(raw: unknown, options: WorldOptions = {}): World {
    const { scene, diagnostics } = validateScene(raw);
    if (!scene) throw new SceneValidationError(diagnostics);
    return new World(scene, options);
  }

  get time(): number {
    return this.frame * FIXED_DT;
  }

  /** True once nothing more happens in this scene: won, lost, or moving on to another scene. */
  get over(): boolean {
    return this.won || this.lost || this.exit !== undefined;
  }

  get(id: string): Entity | undefined {
    return this.entities.find((e) => e.id === id);
  }

  /** The open conversation as the player sees it (the line, its speaker and choices), or undefined. A fresh copy each time. */
  get talking(): Talking | undefined {
    const c = this.conversation;
    const dialogue = c && this.get(c.entity)?.dialogue?.[c.dialogue];
    return c && dialogue && dialogue.lines[c.line] ? talkingView(c, dialogue, this) : undefined;
  }

  /** Advances one frame with the given actions held down. */
  step(input: ReadonlySet<Action>): void {
    let pressed: ReadonlySet<Action> = new Set([...input].filter((action) => !this.previousInput.has(action)));
    this.previousInput = new Set(input);
    this.frame++;
    for (const e of this.entities) if (e.grace) e.grace--;
    // The scene's own start hooks run before anything else on the first frame: a click on frame 0 lands on
    // the cards they deal and the buttons they place.
    if (this.frame === 1) this.startScripts(input, pressed);
    this.updatePointer(input);
    if (this.over) {
      // Won or lost, buttons still answer: "Play again", "Next level", "Menu".
      if (this.exit === undefined) updateInteraction(this.interactionHost(), true);
      return;
    }
    updateInteraction(this.interactionHost());
    if (this.over) return;

    // While talking the player stands still: the keys are the conversation's.
    if (this.updateDialogue(pressed)) input = pressed = NO_INPUT;
    this.updatePlatformers(input, pressed);
    this.updateCharacters(input, pressed);
    this.updateFlight(input);
    this.updateTopdown(input);
    this.updateVehicles(input, pressed);
    this.updateBeats(pressed);
    if (this.gridDef) updateGrid(this.gridHost(), input, pressed);
    if (this.over) return;
    this.updateScripts(input, pressed);
    if (this.over) return;
    this.updateCombat();
    if (this.over) return;
    this.updatePatrols();
    this.updateChases();
    updateFollowers({
      entities: this.entities,
      dimensions: this.dimensions,
      gravity: this.gravity,
      emit: (event) => this.emit(event),
      remove: (e) => this.remove(e),
      findPath: (from, to) => this.walkerPath(from, to),
    });
    this.updateTweens();
    this.physics.step(this.physicsHost);
    this.updateCameras();
    this.updateTouches();
    if (this.over) return;
    combatAfterPhysics(this.combatHost());
    this.updateRace();
    if (this.over) return;
    this.updateCollectibles();
    this.updateItems();
    this.updateLocks();
    this.updateCheckpoints();
    this.updateHazards();
    if (this.over) return;
    this.updateGoals();
  }

  snapshot(): WorldSnapshot {
    const entities: Record<string, EntitySnapshot> = {};
    for (const e of this.entities) {
      entities[e.id] = {
        x: e.transform.x,
        y: e.transform.y,
        vx: e.body?.vx ?? 0,
        vy: e.body?.vy ?? 0,
        grounded: e.body?.grounded ?? false,
      };
      if (e.transform.rotation !== 0) entities[e.id]!.rotation = e.transform.rotation;
      if (this.dimensions === 3) {
        entities[e.id]!.z = e.transform.z;
        entities[e.id]!.vz = e.body?.vz ?? 0;
        if (e.transform.rotationX !== 0) entities[e.id]!.rotationX = e.transform.rotationX;
        if (e.transform.rotationY !== 0) entities[e.id]!.rotationY = e.transform.rotationY;
      }
      // A JSON copy, so later frames can't change an earlier snapshot.
      if (Object.keys(e.state).length > 0) entities[e.id]!.state = JSON.parse(JSON.stringify(e.state));
      if (e.health) entities[e.id]!.health = e.health.current;
    }
    const alive = aliveByTeam(this.entities);
    return {
      frame: this.frame,
      time: this.time,
      score: this.score,
      deaths: this.deaths,
      won: this.won,
      lost: this.lost,
      lives: this.lives,
      ...(Object.keys(this.items).length > 0 ? { items: { ...this.items } } : {}),
      ...(Object.keys(this.flags).length > 0 ? { flags: { ...this.flags } } : {}),
      ...(this.conversation ? { talking: this.conversation.entity } : {}),
      ...(alive ? { alive } : {}),
      ...(this.waves ? { wave: currentWave(this.waves) } : {}),
      ...raceSnapshot(this.entities, this.frame),
      ...notesSnapshot(this.entities),
      ...(this.gridDef ? { moves: this.gridState.moves, ...(this.turns ? { turn: this.gridState.turn } : {}) } : {}),
      ...(Object.keys(this.interaction.piles).length > 0 ? { piles: JSON.parse(JSON.stringify(this.interaction.piles)) as Record<string, string[]> } : {}),
      ...(this.interaction.selected.length > 0 ? { selected: [...this.interaction.selected] } : {}),
      ...(this.pointer.present ? { pointer: { x: this.pointer.x, y: this.pointer.y, down: this.pointer.down, ...(this.pointer.over ? { over: this.pointer.over } : {}) } } : {}),
      entities,
    };
  }

  /** True when this world's physics engine can save its state, so `save` works. */
  get canSave(): boolean {
    return typeof this.physics.save === "function" && typeof this.physics.restore === "function";
  }

  /**
   * Everything that decides what happens next: the entities, counters, events and the physics
   * engine's own state. `restore` brings it back any number of times, and the world then goes on
   * exactly, bit for bit, as it did from here: a search can try many futures from one moment
   * instead of replaying the past each time. Script modules' own variables aren't saved, which is
   * why scripts keep their data in `state`.
   */
  save(): WorldSave {
    if (!this.canSave) throw new Error(`The "${this.physics.name}" physics engine can't save its state, so this world can't be saved.`);
    if (this.current || this.drawing) throw new Error("A world can't be saved while one of its hooks runs.");
    return {
      frame: this.frame,
      time: this.time,
      [SAVED]: {
        entities: cloneEntities(this.entities),
        events: this.events.slice(),
        score: this.score,
        deaths: this.deaths,
        won: this.won,
        lost: this.lost,
        lives: this.lives,
        exit: this.exit,
        reached: [...this.reached],
        previousInput: [...this.previousInput],
        tweenEvents: this.tweenEvents,
        seed: this.seed,
        spawnCount: this.spawnCount,
        physics: this.physics.save!(),
        progress: { ...this.progress },
        checkpointReached: this.checkpointReached,
        items: { ...this.items },
        flags: { ...this.flags },
        conversation: this.conversation ? { ...this.conversation } : undefined,
        lockTouching: [...this.lockTouching],
        waves: copyWaves(this.waves),
        pointer: { ...this.pointer },
        pointerInput: this.pointerInput ? { ...this.pointerInput } : undefined,
        interaction: cloneInteraction(this.interaction),
        gridState: JSON.parse(JSON.stringify(this.gridState)) as GridState,
      },
    };
  }

  /** Goes back to a moment `save` returned. The entities become new objects with the same ids. */
  restore(save: WorldSave): void {
    if (this.current || this.drawing) throw new Error("A world can't be restored while one of its hooks runs.");
    const s = save[SAVED];
    this.entities.length = 0;
    for (const e of cloneEntities(s.entities)) this.entities.push(e);
    this.events.length = 0;
    for (const event of s.events) this.events.push(event);
    this.frame = save.frame;
    this.score = s.score;
    this.deaths = s.deaths;
    this.won = s.won;
    this.lost = s.lost;
    this.lives = s.lives;
    this.exit = s.exit;
    this.reached.clear();
    for (const id of s.reached) this.reached.add(id);
    this.previousInput = new Set(s.previousInput);
    this.tweenEvents = s.tweenEvents;
    this.seed = s.seed;
    this.spawnCount = s.spawnCount;
    this.progress = { ...s.progress };
    this.checkpointReached = s.checkpointReached;
    this.physics.restore!(s.physics, this.physicsHost);
    // The same objects, emptied and refilled: hosts may hold on to world.items and world.flags.
    for (const key of Object.keys(this.items)) delete this.items[key];
    Object.assign(this.items, s.items);
    for (const key of Object.keys(this.flags)) delete this.flags[key];
    Object.assign(this.flags, s.flags);
    this.conversation = s.conversation ? { ...s.conversation } : undefined;
    this.lockTouching = new Set(s.lockTouching);
    this.waves = copyWaves(s.waves);
    Object.assign(this.pointer, s.pointer);
    this.pointerInput = s.pointerInput ? { ...s.pointerInput } : undefined;
    this.interaction = cloneInteraction(s.interaction);
    this.gridState = JSON.parse(JSON.stringify(s.gridState)) as GridState;
  }

  private gridView: GridHost | undefined;

  /** What grid.ts needs of the world. */
  private gridHost(): GridHost {
    if (this.gridView) return this.gridView;
    const world = this;
    this.gridView = {
      get entities() {
        return world.entities;
      },
      get grid() {
        return (world.gridDef ??= resolveGrid(undefined, world));
      },
      turns: this.turns,
      get state() {
        return world.gridState;
      },
      get: (id) => world.get(id),
      event: (type, entity, extra = {}) => world.emit({ type, entity: entity?.id ?? "", ...(entity ? world.at(entity) : { x: 0, y: 0 }), ...extra } as EventPayload),
      attack: (by, target, amount) => {
        const h = target.health;
        if (!h || h.current <= 0 || target.removed) return false;
        const host = world.combatHost();
        if (teamOf(host, by) === h.team) return false;
        applyDamage(host, target, amount, by, { by: by.id });
        return true;
      },
      win: (by, next) => {
        if (world.won) return;
        world.won = true;
        if (next) world.exit = next;
        world.emit({ type: "win", entity: by?.id ?? "grid", goal: "grid", ...(by ? world.at(by) : { x: 0, y: 0 }) });
      },
      random: () => world.random(),
    };
    return this.gridView;
  }

  /** world.grid for scripts. */
  private gridApi(): ScriptWorld["grid"] {
    const world = this;
    const host = () => world.gridHost();
    const mover = (target: ScriptEntity | string, what: string) => {
      const e = world.resolve(target);
      if (!e?.gridMove) throw world.misuse(`world.grid.${what}: ${typeof target === "string" ? `"${target}"` : "that entity"} has no gridMove component.`);
      return e;
    };
    const handles = (list: readonly Entity[]) => list.map((e) => world.handle(e));
    return {
      get cell() {
        return host().grid.cell;
      },
      get x() {
        return host().grid.x;
      },
      get y() {
        return host().grid.y;
      },
      get columns() {
        return host().grid.columns;
      },
      get rows() {
        return host().grid.rows;
      },
      get moves() {
        return world.gridState.moves;
      },
      cellOf: (target) => {
        const e = world.resolve(target);
        if (!e) return undefined;
        return e.gridMove ? { col: e.gridMove.col, row: e.gridMove.row } : cellAt(host().grid, e.transform.x, e.transform.y);
      },
      toCell: (x, y) => cellAt(host().grid, x, y),
      center: (col, row) => cellCenter(host().grid, col, row),
      at: (col, row) => handles(moversAt(world.entities, col, row)),
      free: (col, row) => freeCell(host(), col, row),
      wall: (col, row) => isWall(host(), col, row),
      move: (target, dx, dy) => {
        world.guard("world.grid.move");
        if (![dx, dy].every((v) => Number.isInteger(v)) || Math.abs(dx) + Math.abs(dy) !== 1) throw world.misuse("world.grid.move moves one cell: dx, dy is one of 1,0 / -1,0 / 0,1 / 0,-1.");
        return scriptedStep(host(), mover(target, "move"), dx, dy);
      },
      place: (target, col, row) => {
        world.guard("world.grid.place");
        const e = mover(target, "place");
        const c = cellCenter(host().grid, col, row);
        Object.assign(e.gridMove!, { col, row, glide: 0, glideFrames: 0, fromX: c.x, fromY: c.y });
        e.transform.x = c.x;
        e.transform.y = c.y;
      },
      swap: (a, b) => {
        world.guard("world.grid.swap");
        return swap(host(), mover(a, "swap"), mover(b, "swap"));
      },
      matches: (min = 3) => findMatches(world.entities, min).map(handles),
      fall: () => {
        world.guard("world.grid.fall");
        return fall(host());
      },
      fullRows: () => fullRows(host()),
    };
  }

  private interactionView: InteractionHost | undefined;

  /** What ui.ts needs of the world to run clicks, drags, selection and piles. */
  private interactionHost(): InteractionHost {
    if (this.interactionView) return this.interactionView;
    const world = this;
    this.interactionView = {
      get entities() {
        return world.entities;
      },
      get pointer() {
        return world.pointer;
      },
      get view() {
        return world.view;
      },
      get state() {
        return world.interaction;
      },
      get: (id) => world.get(id),
      event: (type, entity, extra = {}) => world.emit({ type, entity: entity?.id ?? "", ...(entity ? world.at(entity) : { x: world.pointer.x, y: world.pointer.y }), ...extra } as EventPayload),
      clicked: (entity) => {
        if (entity.script?.module.click) world.callHook(entity, "click");
      },
      dropped: (entity, on, pile, from) => {
        if (entity.script?.module.drop && !entity.removed) world.callHook(entity, "drop", { on: on ? world.handle(on) : undefined, pile, from });
      },
      custom: (name, entity) => world.emit({ type: "custom", name, entity: entity.id, x: world.pointer.x, y: world.pointer.y }),
      goto: (scene, entity) => {
        if (world.exit !== undefined) return;
        world.exit = scene;
        world.emit({ type: "goto", entity: entity.id, scene, x: world.pointer.x, y: world.pointer.y });
      },
      random: () => world.random(),
    };
    return this.interactionView;
  }

  /** A ui element's text with its {placeholders} filled from the game: {score}, {items.coin}, {state.hp}... */
  uiText(e: Entity): string {
    return e.ui ? fillText(e.ui.text, (key) => this.lookUp(key, e)) : "";
  }

  /** A bar's value: what its `value` names ("score", "flags.hp", "state.charge"...), as a number. */
  uiValue(e: Entity): number | undefined {
    if (!e.ui?.value) return undefined;
    const v = Number(this.lookUp(e.ui.value, e));
    return Number.isFinite(v) ? v : undefined;
  }

  /** A value of the game by name, for ui text and bars. */
  private lookUp(key: string, self: Entity): unknown {
    const [head = "", ...rest] = key.split(".");
    const name = rest.join(".");
    switch (head) {
      case "score":
        return this.score;
      case "lives":
        return this.lives;
      case "deaths":
        return this.deaths;
      case "time":
        return this.time;
      case "selected":
        return this.interaction.selected.length;
      case "items":
        return this.items[name] ?? 0;
      case "flags":
        return this.flags[name];
      case "state":
        return self.state[name];
      case "pile":
        return this.interaction.piles[name]?.length ?? 0;
      default:
        return undefined;
    }
  }

  /** The camera's view as the simulation knows it: where the screen's top-left is in the world, and the zoom. */
  screenView(): { x: number; y: number; zoom: number } {
    if (this.dimensions === 3) return { x: 0, y: 0, zoom: 1 };
    return cameraGoal(this.entities, this, this.view).view;
  }

  /** Moves the pointer to what this frame's input says (or keeps it where it was), and finds what's under it. */
  private updatePointer(input: ReadonlySet<Action>): void {
    const given = pointerOf(input);
    const p = this.pointer;
    const wasDown = p.down;
    if (given) this.pointerInput = { ...given };
    const g = this.pointerInput;
    if (!g) return;
    p.present = true;
    const view = this.screenView();
    p.x = g.x ?? view.x + (g.sx ?? 0) / view.zoom;
    p.y = g.y ?? view.y + (g.sy ?? 0) / view.zoom;
    p.sx = g.sx ?? (p.x - view.x) * view.zoom;
    p.sy = g.sy ?? (p.y - view.y) * view.zoom;
    p.down = g.down;
    p.pressed = p.down && !wasDown;
    p.released = !p.down && wasDown;
    p.over = this.dimensions === 3 ? undefined : pointerTarget(this.entities, p, this.view)?.id;
  }

  private emit(event: EventPayload): void {
    this.events.push({ ...event, frame: this.frame, time: this.time } as GameEvent);
  }

  private remove(entity: Entity): void {
    const index = this.entities.indexOf(entity);
    if (index >= 0) this.entities.splice(index, 1);
    entity.removed = true;
    // A destroyed unit leaves the selection (world.selected, snapshots), without a "select" event.
    if (this.interaction.selected.includes(entity.id)) this.interaction.selected = this.interaction.selected.filter((id) => id !== entity.id);
    this.physics.remove(entity, this.physicsHost);
  }

  // ---------------------------------------------------------------- scripts

  private createEntity(def: EntityDef): Entity {
    const entity = createEntity(def);
    createCombat(entity, def.components, this.dimensions);
    createSpawn(entity, def.components, this.dimensions);
    if (def.components.gridMove) {
      this.gridDef ??= resolveGrid(undefined, this);
      entity.gridMove = placeMover(entity, resolveComponent<GridMove>("gridMove", def.components.gridMove), this.gridDef);
    }
    if (entity.chase && this.dimensions === 3) {
      // The defaults are pixels; a 3D world is in metres. A hunter left at 120 m/s would teleport.
      const given = (def.components.chase ?? {}) as Record<string, unknown>;
      if (given.speed === undefined) entity.chase.speed = CHASE_3D.speed;
      if (given.sight === undefined) entity.chase.sight = CHASE_3D.sight;
      // A walker stays upright: a capsule that tips over has its feet in the floor and can't find a way.
      // It still turns to face where it goes: the chase sets rotationY, and physics keeps it.
      if (entity.body?.type === "dynamic") entity.body.fixedRotation = true;
    }
    if (entity.follow && this.dimensions === 3 && (def.components.follow as Record<string, unknown>).speed === undefined) entity.follow.speed = 3;
    if (entity.flight && entity.body) {
      // Its speed and turns are the flight's own; physics only stops it on what it hits.
      entity.body.gravityScale = 0;
      entity.body.fixedRotation = true;
    }
    if (def.components.beat) entity.beat = newBeatState(resolveComponent<Beat>("beat", def.components.beat), this.musicTempo);
    if (entity.vehicle) {
      const given = (def.components.vehicle ?? {}) as Record<string, unknown>;
      if (this.dimensions === 3) for (const [key, value] of Object.entries(VEHICLE_3D)) if (given[key] === undefined) (entity.vehicle as unknown as Record<string, unknown>)[key] = value;
      // Seen from above there is no gravity, and a car turns by its steering, not by bumps.
      if (entity.body && this.dimensions === 2) {
        entity.body.gravityScale = 0;
        entity.body.fixedRotation = true;
      }
    }
    const component = def.components.script;
    if (component) {
      const resolved = resolveComponent<ScriptComponent>("script", component);
      const module = getScript(this.scripts, resolved.src);
      if (!module) {
        throw new ScriptError(
          { src: resolved.src, entity: def.id, hook: "load", frame: this.frame },
          "this script is not loaded. Hosts pass loaded modules as new World(scene, { scripts }); the CLI and browser runtime do this for you.",
        );
      }
      entity.script = { ...resolved, params: { ...resolved.params }, module, started: false, touching: new Set(), seen: this.events.length };
    }
    this.physics.add(entity, this.physicsHost);
    return entity;
  }

  private startScripts(held: ReadonlySet<Action>, pressed: ReadonlySet<Action>): void {
    this.scriptInput = { held: (action) => held.has(action), pressed: (action) => pressed.has(action) };
    for (const e of [...this.entities]) {
      if (!e.script || e.removed || e.script.started || this.over) continue;
      e.script.started = true;
      this.callHook(e, "start");
    }
  }

  private updateScripts(held: ReadonlySet<Action>, pressed: ReadonlySet<Action>): void {
    this.scriptInput = { held: (action) => held.has(action), pressed: (action) => pressed.has(action) };
    // Iterate over a copy: scripts may spawn or destroy entities.
    for (const e of [...this.entities]) {
      if (!e.script || e.removed) continue;
      if (!e.script.started) {
        e.script.started = true;
        this.callHook(e, "start");
      }
      if (!e.removed && !this.over) this.callHook(e, "update");
      if (this.over) return;
    }
  }

  /** Calls `touch` on scripted entities that started overlapping or touching another body this frame. */
  private updateTouches(): void {
    for (const e of [...this.entities]) {
      if (!e.script?.module.touch || !e.body || e.removed) continue;
      const now = new Set<string>();
      for (const other of this.entities) {
        if (other !== e && other.body && this.physics.overlaps(e, other, TOUCH_MARGIN)) now.add(other.id);
      }
      for (const id of now) {
        const other = this.get(id);
        if (other && !e.script.touching.has(id) && !e.removed && !this.won) this.callHook(e, "touch", this.handle(other));
      }
      e.script.touching = now;
    }
  }

  private callHook(entity: Entity, hook: "start" | "update" | "touch" | "click" | "drop", other?: ScriptEntity | { on: ScriptEntity | undefined; pile: string | undefined; from: string | undefined }): void {
    const script = entity.script!;
    const fn = script.module[hook];
    if (!fn) return;
    // What happened since this entity's last update (update moves the mark on; other hooks only look).
    const from = script.seen;
    const to = this.events.length;
    if (hook === "update") script.seen = to;
    const events = this.events;
    let seen: ScriptEvent[] | undefined;
    const ctx: ScriptContext = {
      self: this.handle(entity),
      world: this.api(),
      input: this.scriptInput,
      params: script.params,
      dt: FIXED_DT,
      get events() {
        return (seen ??= events.slice(from, to).map((e) => scriptEvent(e, true)));
      },
    };
    this.run(entity, hook, () => (fn as (ctx: ScriptContext, other?: unknown) => void).call(script.module, ctx, other));
  }

  /**
   * Runs an entity's `draw` or `drawUI` hook. Called by the renderer, never by the
   * simulation. `self` and `world` are read-only for the duration.
   */
  callDrawHook(entity: Entity, hook: "draw" | "drawUI" | "drawMenu", extras: Omit<DrawContext, "self" | "world" | "params">): void {
    const script = entity.script;
    const fn = script?.module[hook];
    if (!script || !fn || entity.removed) return;
    const ctx: DrawContext = { ...extras, self: this.handle(entity), world: this.api(), params: script.params };
    this.drawing = true;
    try {
      this.run(entity, hook, () => fn.call(script.module, ctx));
    } finally {
      this.drawing = false;
    }
  }

  /**
   * Runs an entity's `sound` hook. Called by the browser, never by the simulation.
   * Like draw hooks, `self` and `world` are read-only for the duration.
   */
  callSoundHook(entity: Entity, extras: Omit<SoundContext, "self" | "world" | "params">): void {
    const script = entity.script;
    const fn = script?.module.sound;
    if (!script || !fn || entity.removed) return;
    const ctx: SoundContext = { ...extras, self: this.handle(entity), world: this.api(), params: script.params };
    this.drawing = true;
    try {
      this.run(entity, "sound", () => fn.call(script.module, ctx));
    } finally {
      this.drawing = false;
    }
  }

  /**
   * Runs an entity's `render` hook (3D). Called by the 3D renderer, never by the simulation.
   * Like draw hooks, `self` and `world` are read-only for the duration.
   */
  callRenderHook(entity: Entity, extras: Omit<RenderContext, "self" | "world" | "params">): void {
    const script = entity.script;
    const fn = script?.module.render;
    if (!script || !fn || entity.removed) return;
    const ctx: RenderContext = { ...extras, self: this.handle(entity), world: this.api(), params: script.params };
    this.drawing = true;
    try {
      this.run(entity, "render", () => fn.call(script.module, ctx));
    } finally {
      this.drawing = false;
    }
  }

  /** True when any live entity's script has the given hook. */
  hasHook(hook: "draw" | "drawUI" | "drawMenu" | "sound" | "render"): boolean {
    return this.entities.some((e) => !e.removed && typeof e.script?.module[hook] === "function");
  }

  private run(entity: Entity, hook: string, call: () => void): void {
    const script = entity.script!;
    this.current = { entity, hook };
    try {
      call();
    } catch (err) {
      if (err instanceof ScriptError) throw err;
      const message = err instanceof Error ? err.message : String(err);
      throw new ScriptError({ src: script.src, entity: entity.id, hook, frame: this.frame }, message, { cause: err });
    } finally {
      this.current = undefined;
    }
  }

  /** Draw hooks only paint, so the browser can't drift from what tests verified. */
  private guard(what: string): void {
    if (this.drawing) {
      throw this.misuse(`${what} changes the game, which a ${this.current?.hook === "sound" || this.current?.hook === "render" ? this.current.hook : "draw"} hook can't do. Change the game in update or touch, and keep presentation memory in ctx.local.`);
    }
  }

  /** An error caused by how a script used the API, reported against the running script (or the scene, when no script runs). */
  private misuse(message: string): ScriptError {
    const running = this.current;
    return new ScriptError(
      { src: running?.entity.script?.src ?? "scene", entity: running?.entity.id ?? "?", hook: running?.hook ?? "step", frame: this.frame },
      message,
    );
  }

  /** A stable script-facing view of an entity. */
  private handle(e: Entity): ScriptEntity {
    let handle = this.handles.get(e);
    if (handle) return handle;
    const world = this;
    handle = {
      get id() {
        return e.id;
      },
      get x() {
        return e.transform.x;
      },
      set x(value: number) {
        world.guard("Setting x");
        e.transform.x = value;
      },
      get y() {
        return e.transform.y;
      },
      set y(value: number) {
        world.guard("Setting y");
        e.transform.y = value;
      },
      get vx() {
        return e.body?.vx ?? 0;
      },
      set vx(value: number) {
        world.guard("Setting vx");
        if (e.body) e.body.vx = value;
      },
      get vy() {
        return e.body?.vy ?? 0;
      },
      set vy(value: number) {
        world.guard("Setting vy");
        if (e.body) e.body.vy = value;
      },
      get z() {
        return e.transform.z;
      },
      set z(value: number) {
        world.guard("Setting z");
        e.transform.z = value;
      },
      get vz() {
        return e.body?.vz ?? 0;
      },
      set vz(value: number) {
        world.guard("Setting vz");
        if (e.body) e.body.vz = value;
      },
      get grounded() {
        return e.body?.grounded ?? false;
      },
      get rotation() {
        return e.transform.rotation;
      },
      set rotation(value: number) {
        world.guard("Setting rotation");
        e.transform.rotation = value;
      },
      get rotationX() {
        return e.transform.rotationX;
      },
      set rotationX(value: number) {
        world.guard("Setting rotationX");
        e.transform.rotationX = value;
      },
      get rotationY() {
        return e.transform.rotationY;
      },
      set rotationY(value: number) {
        world.guard("Setting rotationY");
        e.transform.rotationY = value;
      },
      get spin() {
        return e.body && world.physics.spin ? world.physics.spin(e) : { x: 0, y: 0, z: e.body ? world.physics.angularVelocity(e) : 0 };
      },
      set spin(value: { x: number; y: number; z: number }) {
        world.guard("Setting spin");
        if (!e.body) return;
        if (world.physics.setSpin) world.physics.setSpin(e, { x: value.x ?? 0, y: value.y ?? 0, z: value.z ?? 0 });
        else world.physics.setAngularVelocity(e, value.z ?? 0);
      },
      get angularVelocity() {
        return e.body ? world.physics.angularVelocity(e) : 0;
      },
      set angularVelocity(value: number) {
        world.guard("Setting angularVelocity");
        if (e.body) world.physics.setAngularVelocity(e, value);
      },
      get mass() {
        return e.body ? world.physics.mass(e) : 0;
      },
      applyImpulse(x: number | { x?: number; y?: number; z?: number }, y?: number | { x: number; y: number; z?: number }, at?: { x: number; y: number; z?: number }) {
        world.guard("applyImpulse");
        // 3D style: a vector, then optionally where it strikes.
        const v = typeof x === "object" ? { x: x.x ?? 0, y: x.y ?? 0, z: x.z ?? 0 } : { x, y: y as number, z: 0 };
        const point = typeof x === "object" ? (y as { x: number; y: number; z?: number } | undefined) : at;
        if (e.body) world.physics.applyImpulse(e, v.x, v.y, point, v.z);
      },
      tween(def: Parameters<ScriptEntity["tween"]>[0]) {
        world.guard("tween");
        const { diagnostics } = validateScene({ entities: [{ id: e.id, components: { transform: { x: 0, y: 0 }, ...(e.sprite ? { sprite: {} } : {}), tween: def as Record<string, unknown> } }] });
        const problem = diagnostics.find((d) => d.severity === "error");
        if (problem) throw world.misuse(`self.tween: ${problem.message}${problem.fix ? ` ${problem.fix}` : ""}`);
        const spec = resolveComponent<Tween>("tween", { ...def, on: "" });
        // A new tween of the same property replaces the old one.
        e.tweens = [...(e.tweens ?? []).filter((t) => t.property !== spec.property), createTween(spec, readTweened(e, spec.property))];
      },
      applyForce(x: number | { x?: number; y?: number; z?: number }, y?: number | { x: number; y: number; z?: number }, at?: { x: number; y: number; z?: number }) {
        world.guard("applyForce");
        const v = typeof x === "object" ? { x: x.x ?? 0, y: x.y ?? 0, z: x.z ?? 0 } : { x, y: y as number, z: 0 };
        const point = typeof x === "object" ? (y as { x: number; y: number; z?: number } | undefined) : at;
        // A force acts over the frame: the impulse it delivers in one step.
        if (e.body) world.physics.applyImpulse(e, v.x * FIXED_DT, v.y * FIXED_DT, point, v.z * FIXED_DT);
      },
      get width() {
        return e.body?.width ?? e.sprite?.width ?? 0;
      },
      get height() {
        return e.body?.height ?? e.sprite?.height ?? 0;
      },
      get exists() {
        return !e.removed;
      },
      get health() {
        return e.health?.current;
      },
      get grace() {
        return (e.grace ?? 0) * FIXED_DT;
      },
      get team() {
        return e.health?.team;
      },
      get gridMove() {
        if (!e.gridMove) return undefined;
        return world.componentView(
          e.gridMove,
          { kind: "string", ai: "string", attack: "number", push: "boolean", pushable: "boolean", slide: "boolean", solid: "boolean", speed: "number", every: "number" },
          "gridMove",
          {
            hidden: ["fromX", "fromY", "glide", "glideFrames", "buffered", "held", "aiLeft"],
            check: (key, value) => {
              if (key === "ai" && !["none", "chase", "flee", "wander"].includes(value as string)) return 'gridMove.ai must be "none", "chase", "flee" or "wander".';
              if ((key === "attack" || key === "speed") && (value as number) < 0) return `gridMove.${key} can't be below 0.`;
              if (key === "every" && (value as number) < 0.02) return "gridMove.every must be at least 0.02 seconds.";
              return undefined;
            },
          },
        );
      },
      get melee() {
        if (!e.melee) return undefined;
        return world.componentView(
          e.melee,
          { damage: "number", reach: "number", width: "number", height: "number", windup: "number", active: "number", recovery: "number", knockback: "number" },
          "melee",
          { hidden: ["hit", "queued"], check: (key, value) => ((value as number) < 0 ? `melee.${key} can't be below 0.` : undefined) },
        );
      },
      get flight() {
        if (!e.flight) return undefined;
        return world.componentView(
          e.flight,
          { speed: "number", minSpeed: "number", maxSpeed: "number", accel: "number", pitchRate: "number", rollRate: "number", yawRate: "number", invertY: "boolean", crash: "boolean" },
          "flight",
          { hidden: ["wanted"], check: (key, value) => (typeof value === "number" && value < 0 ? `flight.${key} can't be below 0.` : undefined) },
        );
      },
      get clickable() {
        if (!e.clickable) return undefined;
        return world.componentView(e.clickable, { drag: "boolean", return: "boolean", snap: "number", select: "boolean", enabled: "boolean" }, "clickable");
      },
      get maxHealth() {
        return e.health?.max;
      },
      get state() {
        // A frozen copy while drawing, so a draw hook can't write game state by accident.
        return world.drawing ? Object.freeze({ ...e.state }) : e.state;
      },
      get card() {
        return e.card ? world.componentView(e.card, { face: "string", back: "string", up: "boolean", suit: "string", rank: "number" }, "card") : undefined;
      },
      get ui() {
        return e.ui ? world.componentView(e.ui, { text: "string", value: "string", enabled: "boolean", visible: "boolean", color: "string", background: "string", image: "string", max: "number" }, "ui") : undefined;
      },
      get shooter() {
        if (!e.shooter) return undefined;
        return world.componentView(
          e.shooter,
          { projectile: "string", rate: "number", aim: "string|number", trigger: "string", target: "string", range: "number", offset: "number", delay: "number", damage: "number", distance: "number", hitscan: "boolean", lead: "string" },
          "shooter",
          {
            nested: { pattern: { count: "number", spread: "number", spin: "number" } },
            check: (key, value) => {
              if (key === "projectile" && !world.prefabs[value as string]) {
                const names = Object.keys(world.prefabs);
                return `shooter.projectile: prefab "${String(value)}" does not exist.${names.length > 0 ? ` Prefabs: ${names.join(", ")}.` : ""}`;
              }
              if (key === "trigger" && !["", "action", "jump", "always"].includes(value as string)) return 'shooter.trigger must be "", "action", "jump" or "always".';
              if (key === "aim" && typeof value === "string" && !["facing", "pointer", "stick", "target"].includes(value)) return 'shooter.aim must be "facing", "pointer", "stick", "target" or degrees.';
              if (key === "rate" && (value as number) <= 0) return "shooter.rate must be above 0.";
              if (key === "lead" && !["auto", "always", "never"].includes(value as string)) return 'shooter.lead must be "auto", "always" or "never".';
              return undefined;
            },
          },
        );
      },
      get vehicle() {
        if (!e.vehicle) return undefined;
        return world.componentView(
          e.vehicle,
          { maxSpeed: "number", accel: "number", brake: "number", reverse: "number", drag: "number", turn: "number", grip: "number", drift: "number", boostSpeed: "number", boostTime: "number", boostsLeft: "number", offroad: "number", autoGas: "boolean" },
          "vehicle",
          { hidden: ["control"] },
        );
      },
      get look() {
        const view = world.dimensions === 3 ? viewOf(e) : undefined;
        return view ? Object.freeze({ yaw: view.yaw, pitch: view.pitch, eye: Object.freeze(view.eye), dir: Object.freeze(view.dir) }) : undefined;
      },
      get track() {
        if (!e.track) return undefined;
        const t = e.track;
        return Object.freeze({ points: t.points.map((p) => Object.freeze([...p])), loop: t.loop, laps: t.laps, width: t.width, every: t.every, winPlace: t.winPlace, countdown: t.countdown });
      },
      has(component: string) {
        return component === "transform" || (component in e && (e as unknown as Record<string, unknown>)[component] !== undefined);
      },
      touches(other: ScriptEntity | string) {
        const target = world.get(typeof other === "string" ? other : other.id);
        return !!target && target !== e && !e.removed && world.physics.overlaps(e, target, TOUCH_MARGIN);
      },
    };
    this.handles.set(e, handle);
    return handle;
  }

  /** A component as scripts see it: every field readable, the listed ones writable (with their type checked), none while drawing. */
  private componentView<T extends object>(
    component: T,
    writable: Record<string, string>,
    name: string,
    options: { nested?: Record<string, Record<string, string>>; check?: (key: string, value: unknown) => string | undefined; hidden?: string[] } = {},
  ): T {
    const world = this;
    return new Proxy(component, {
      get(target, key) {
        const value = (target as Record<string | symbol, unknown>)[key];
        if (typeof key !== "string") return value;
        if (options.hidden?.includes(key)) return undefined;
        const nested = options.nested?.[key];
        if (nested && typeof value === "object" && value !== null) return world.componentView(value, nested, `${name}.${key}`);
        // Arrays and objects come out as copies, so they can't be changed behind the checks.
        if (typeof value === "object" && value !== null) return structuredClone(value);
        return value;
      },
      set(target, key, value) {
        world.guard(`Setting ${name}.${String(key)}`);
        const type = typeof key === "string" ? writable[key] : undefined;
        if (!type) throw world.misuse(`${name}.${String(key)} can't be changed by scripts. These can: ${Object.keys(writable).join(", ")}.`);
        const types = type.split("|");
        if (!types.includes(typeof value) || (typeof value === "number" && !Number.isFinite(value))) throw world.misuse(`${name}.${String(key)} must be a ${types.join(" or ")}, got ${JSON.stringify(value)}.`);
        const problem = options.check?.(key as string, value);
        if (problem) throw world.misuse(problem);
        (target as Record<string, unknown>)[key as string] = value;
        return true;
      },
      deleteProperty() {
        throw world.misuse(`${name} fields can't be deleted.`);
      },
    });
  }

  private resolve(target: ScriptEntity | string): Entity | undefined {
    return this.get(typeof target === "string" ? target : target.id);
  }

  /** The `world` object scripts receive. */
  private api(): ScriptWorld {
    if (this.scriptApi) return this.scriptApi;
    const world = this;
    this.scriptApi = {
      get time() {
        return world.time;
      },
      get frame() {
        return world.frame;
      },
      get width() {
        return world.width;
      },
      get height() {
        return world.height;
      },
      get score() {
        return world.score;
      },
      get deaths() {
        return world.deaths;
      },
      get won() {
        return world.won;
      },
      get lost() {
        return world.lost;
      },
      get exit() {
        return world.exit;
      },
      get lives() {
        return world.lives;
      },
      set lives(value: number | undefined) {
        world.guard("Setting lives");
        if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value))) throw world.misuse("world.lives must be a number.");
        world.lives = value;
        if (value !== undefined && value <= 0) world.gameOver(world.current?.entity.id ?? "script", "script");
      },
      set score(value: number) {
        world.guard("Setting score");
        world.score = value;
      },
      get items() {
        return world.itemsApi();
      },
      get flags() {
        return world.flagsApi();
      },
      get talking() {
        return world.talking;
      },
      get race() {
        return raceView(world.entities, world.frame);
      },
      get beat() {
        return beatView(world.entities, world.frame);
      },
      get selected() {
        return world.interaction.selected.flatMap((id) => {
          const e = world.get(id);
          return e ? [world.handle(e)] : [];
        });
      },
      select: (targets) => {
        world.guard("world.select");
        const ids = [targets ?? []].flat().map((t) => world.resolve(t)?.id).filter((id): id is string => id !== undefined);
        select(world.interactionHost(), ids);
      },
      deck: (name) => {
        if (typeof name !== "string" || name === "") throw world.misuse('world.deck needs a pile name, e.g. world.deck("draw").');
        return world.pileApi(name);
      },
      get grid() {
        return world.gridDef ? world.gridApi() : undefined;
      },
      get turn() {
        return world.gridState.turn;
      },
      undo: () => {
        world.guard("world.undo");
        return world.gridDef ? undo(world.gridHost()) : false;
      },
      endTurn: () => {
        world.guard("world.endTurn");
        endTurn(world.gridHost());
      },
      get pointer() {
        const p = world.pointer;
        const over = p.over === undefined ? undefined : world.get(p.over);
        return { x: p.x, y: p.y, screenX: p.sx, screenY: p.sy, down: p.down, pressed: p.pressed, released: p.released, over: over ? world.handle(over) : undefined, present: p.present };
      },
      get: (id) => {
        const e = world.get(id);
        return e ? world.handle(e) : undefined;
      },
      all: (component) =>
        world.entities.filter((e) => !component || world.handle(e).has(component)).map((e) => world.handle(e)),
      player: () => {
        const e = world.entities.find(isPlayer);
        return e ? world.handle(e) : undefined;
      },
      spawn: (def) => {
        world.guard("world.spawn");
        return world.spawn(def);
      },
      destroy: (target) => {
        world.guard("world.destroy");
        const e = world.resolve(target);
        if (e) world.remove(e);
      },
      kill: (target) => {
        world.guard("world.kill");
        const e = world.resolve(target);
        if (!e) return;
        if (isPlayer(e)) world.kill(e, world.current?.entity.id ?? "script");
        else world.remove(e);
      },
      win: () => {
        world.guard("world.win");
        if (world.won) return;
        const by = world.current?.entity;
        world.won = true;
        world.emit({ type: "win", entity: by?.id ?? "script", goal: by?.id ?? "script", x: by?.transform.x ?? 0, y: by?.transform.y ?? 0 });
      },
      lose: () => {
        world.guard("world.lose");
        world.gameOver(world.current?.entity.id ?? "script", "script");
      },
      goto: (scene) => {
        world.guard("world.goto");
        if (typeof scene !== "string" || scene === "") throw world.misuse('world.goto needs a scene path, e.g. "scenes/level-1.scene.json".');
        if (world.exit !== undefined) return;
        world.exit = scene;
        const by = world.current?.entity;
        world.emit({ type: "goto", entity: by?.id ?? "script", scene, x: by?.transform.x ?? 0, y: by?.transform.y ?? 0 });
      },
      emit: (name, data) => {
        world.guard("world.emit");
        if (typeof name !== "string" || name === "") throw world.misuse("world.emit needs a non-empty event name.");
        // The combat events (v1.0) were free names before: games that emit "hit" or "shoot" themselves keep working.
        if ((EVENT_TYPES as readonly string[]).includes(name) && !COMBAT_EVENT_NAMES.has(name)) {
          throw world.misuse(`"${name}" is a built-in event and can't be emitted by scripts. Pick another name, e.g. "${name}-custom".`);
        }
        const by = world.current?.entity;
        world.emit({ type: "custom", name, entity: by?.id ?? "script", data, x: by?.transform.x ?? 0, y: by?.transform.y ?? 0, ...(world.dimensions === 3 ? { z: by?.transform.z ?? 0 } : {}) });
      },
      progress: {
        get exists() {
          return world.progress.exists;
        },
        get scene() {
          return world.progress.scene;
        },
        save: () => {
          world.guard("world.progress.save");
          if (!world.saves) return false;
          const by = world.current?.entity;
          world.progress.exists = true;
          world.emit({ type: "saved", entity: by?.id ?? "script", x: by?.transform.x ?? 0, y: by?.transform.y ?? 0 });
          return true;
        },
        clear: () => {
          world.guard("world.progress.clear");
          const by = world.current?.entity;
          const had = world.progress.exists;
          world.progress.exists = false;
          world.progress.scene = undefined;
          if (had) world.emit({ type: "cleared", entity: by?.id ?? "script", x: by?.transform.x ?? 0, y: by?.transform.y ?? 0 });
        },
        continue: () => {
          world.guard("world.progress.continue");
          const scene = world.progress.scene;
          if (!world.progress.exists || scene === undefined || world.exit !== undefined) return false;
          world.exit = scene;
          world.progress.resume = true;
          const by = world.current?.entity;
          world.emit({ type: "goto", entity: by?.id ?? "script", scene, x: by?.transform.x ?? 0, y: by?.transform.y ?? 0 });
          return true;
        },
      },
      findPath: (from, to, options = {}) => {
        const is3D = world.dimensions === 3;
        const point = (p: unknown, name: string): { x: number; y: number; z: number } => {
          const q = p as { x?: unknown; y?: unknown; z?: unknown } | null;
          const ok = (v: unknown) => typeof v === "number" && Number.isFinite(v);
          if (typeof q !== "object" || q === null || !ok(q.x) || !ok(q.y) || (is3D && !ok(q.z))) {
            throw world.misuse(`world.findPath: ${name} must be a point like ${is3D ? "{ x: 1, y: 0, z: -4 }" : "{ x: 100, y: 200 }"}, or an entity's transform.`);
          }
          return { x: q.x as number, y: q.y as number, z: is3D ? (q.z as number) : 0 };
        };
        const unit = is3D ? "m" : "px";
        const size = options.size ?? (is3D ? 0.8 : 24);
        if (typeof size !== "number" || !(size > 0)) throw world.misuse(`world.findPath: size is the walker's width in ${unit}, a positive number.`);
        const cell = options.cell ?? defaultCell(size, is3D);
        if (typeof cell !== "number" || !(cell > 0)) throw world.misuse(`world.findPath: cell is the grid's cell in ${unit}, a positive number.`);
        const a = point(from, "from");
        const b = point(to, "to");
        if (!is3D) return findPath(world.navGrid(cell, size / 2), a, b);
        const height = options.height ?? 1.8;
        if (typeof height !== "number" || !(height > 0)) throw world.misuse("world.findPath: height is the walker's height in m, a positive number.");
        return world.findPath3D(a, b, size, height, cell);
      },
      raycast: (from, to, options = {}) => {
        const ignore = [options.ignore ?? []].flat().map((target) => world.resolve(target)).filter((e): e is Entity => !!e);
        const hit = world.physics.raycast(world.physicsHost, from, to, { ignore, sensors: options.sensors });
        return hit ? { ...hit, entity: world.handle(hit.entity) } : undefined;
      },
      physics: {
        get name() {
          return world.physics.name;
        },
        get raw() {
          world.guard("world.physics.raw");
          return world.physics.raw?.((target) => (target && (typeof target === "string" || typeof target === "object") ? world.resolve(target as ScriptEntity | string) : undefined));
        },
      },
      damage: (target, amount, options = {}) => {
        world.guard("world.damage");
        if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) throw world.misuse(`world.damage: the amount must be a number ≥ 0, got ${JSON.stringify(amount)}.`);
        const e = world.resolve(target);
        if (!e) return false;
        return applyDamage(world.combatHost(), e, amount, world.current?.entity, { knockback: options.knockback });
      },
      heal: (target, amount) => {
        world.guard("world.heal");
        if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) throw world.misuse(`world.heal: the amount must be a number ≥ 0, got ${JSON.stringify(amount)}.`);
        const e = world.resolve(target);
        if (e) heal(e, amount);
      },
      alive: (team) => aliveByTeam(world.entities)?.[team] ?? 0,
      get wave() {
        return currentWave(world.waves);
      },
      random: () => {
        world.guard("world.random (it advances the game's seed; use ctx.random in draw hooks)");
        return world.random();
      },
      math: SCRIPT_MATH,
    };
    return this.scriptApi;
  }

  /**
   * A way on the ground in a 3D world, around whatever is in a walker's way: static bodies that reach
   * above a step (`STEP_3D`) over its feet and below its head. The ground, low curbs and terrain meshes
   * (shape "mesh") are walked on, not around. Waypoints keep the walker's own height (y).
   */
  private findPath3D(from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }, size: number, height: number, cell: number): { x: number; y: number; z: number }[] | undefined {
    // Its feet: `from` is the walker's center, so half its height below.
    const feet = from.y - height / 2;
    const { grid, x0, z0 } = this.navGrid3D(cell, size / 2, feet, feet + height);
    const path = findPath(grid, { x: from.x - x0, y: from.z - z0 }, { x: to.x - x0, y: to.z - z0 });
    return path?.map((p, i) => ({ x: p.x + x0, y: i === path.length - 1 ? to.y : from.y, z: p.y + z0 }));
  }

  /** The x/z grid for walkers between `feet` and `top` (y, metres), with its origin. */
  private navGrid3D(cell: number, inflate: number, feet: number, top: number): { grid: NavGrid; x0: number; z0: number } {
    const solids = this.entities.filter((e) => e.body && e.body.type === "static" && !e.body.sensor);
    const footprints: { x: number; z: number; hw: number; hd: number; bottom: number; top: number; mesh: boolean }[] = solids.map((e) => {
      const b = e.body!;
      const depth = b.depth > 0 ? b.depth : b.width;
      // Turned around y: the box's x/z footprint grows to hold the turned box.
      const turn = (e.transform.rotationY * Math.PI) / 180;
      const c = Math.abs(cos(turn));
      const s = Math.abs(sin(turn));
      return { x: e.transform.x, z: e.transform.z, hw: (b.width * c + depth * s) / 2, hd: (b.width * s + depth * c) / 2, bottom: e.transform.y - b.height / 2, top: e.transform.y + b.height / 2, mesh: b.shape === "mesh" };
    });
    const key = `3d|${cell}|${inflate}|${Math.round(feet * 20)}|${Math.round(top * 20)}|${solids.map((e) => `${e.id}:${e.transform.x}:${e.transform.y}:${e.transform.z}:${e.transform.rotationY}`).join("|")}`;
    const cached = this.navGrids3D.get(key);
    if (cached) return cached;
    // The grid covers every solid, ground included, with room around.
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const f of footprints) {
      minX = Math.min(minX, f.x - f.hw);
      maxX = Math.max(maxX, f.x + f.hw);
      minZ = Math.min(minZ, f.z - f.hd);
      maxZ = Math.max(maxZ, f.z + f.hd);
    }
    if (footprints.length === 0) [minX, maxX, minZ, maxZ] = [-50, 50, -50, 50];
    const pad = 2 + inflate;
    const x0 = minX - pad;
    const z0 = minZ - pad;
    const obstacles = footprints
      .filter((f) => !f.mesh && f.top > feet + STEP_3D && f.bottom < top)
      .map((f) => ({ x: f.x - x0, y: f.z - z0, width: f.hw * 2, height: f.hd * 2 }));
    const grid = buildGrid(maxX - minX + 2 * pad, maxZ - minZ + 2 * pad, cell, inflate, obstacles);
    if (this.navGrids3D.size > 32) this.navGrids3D.clear();
    const entry = { grid, x0, z0 };
    this.navGrids3D.set(key, entry);
    return entry;
  }

  /** world.deck(name): a pile of cards for scripts. Every change lays the cards out again and fires "deal". */
  private pileApi(name: string): ReturnType<ScriptWorld["deck"]> {
    const world = this;
    const cards = () => world.interaction.piles[name] ?? [];
    const card = (target: ScriptEntity | string, what: string) => {
      const e = world.resolve(target);
      if (!e?.card) throw world.misuse(`world.deck("${name}").${what}: ${typeof target === "string" ? `"${target}"` : "that entity"} is not a card (it needs a "card" component).`);
      return e;
    };
    const handles = (ids: readonly string[]) => ids.flatMap((id) => {
      const e = world.get(id);
      return e ? [world.handle(e)] : [];
    });
    return {
      name,
      get size() {
        return cards().length;
      },
      cards: () => handles(cards()),
      top: () => handles(cards().slice(-1))[0],
      has: (target) => {
        const e = world.resolve(target);
        return !!e && cards().includes(e.id);
      },
      shuffle: () => {
        world.guard("world.deck().shuffle");
        world.interaction.piles[name] ??= [];
        shuffle(world.interaction.piles[name]!, () => world.random());
        layoutPiles(world.entities, world.interaction);
      },
      draw: (to, n = 1) => {
        world.guard("world.deck().draw");
        if (typeof to !== "string" || to === "") throw world.misuse(`world.deck("${name}").draw needs the pile to draw into, e.g. .draw("hand", 5).`);
        if (typeof n !== "number" || !Number.isInteger(n) || n < 0) throw world.misuse(`world.deck("${name}").draw: n must be a whole number ≥ 0.`);
        const taken = n === 0 ? [] : cards().slice(-n).reverse();
        for (const id of taken) moveCard(world.interactionHost(), id, to);
        layoutPiles(world.entities, world.interaction);
        return handles(taken);
      },
      put: (target, at) => {
        world.guard("world.deck().put");
        const e = card(target, "put");
        moveCard(world.interactionHost(), e.id, name, at);
        layoutPiles(world.entities, world.interaction);
      },
      pileOf: (target) => {
        const e = world.resolve(target);
        return e ? pileOf(world.interaction, e.id) : undefined;
      },
    };
  }

  private itemsView: ScriptWorld["items"] | undefined;
  private flagsView: Record<string, Flag> | undefined;

  /** world.items for scripts: get, add, take, all. Read-only in draw hooks. */
  private itemsApi(): ScriptWorld["items"] {
    if (this.itemsView) return this.itemsView;
    const world = this;
    const check = (what: string, name: unknown, n: unknown) => {
      if (typeof name !== "string" || name === "") throw world.misuse(`world.items.${what} needs an item name, e.g. world.items.${what}("key").`);
      if (typeof n !== "number" || !Number.isInteger(n) || n < 0) throw world.misuse(`world.items.${what}: the count must be a whole number ≥ 0, got ${JSON.stringify(n)}.`);
    };
    this.itemsView = {
      get: (name) => world.items[name] ?? 0,
      add: (name, n = 1) => {
        world.guard("world.items.add");
        check("add", name, n);
        addItem(world.items, name, n);
      },
      take: (name, n = 1) => {
        world.guard("world.items.take");
        check("take", name, n);
        return takeItem(world.items, name, n);
      },
      all: () => ({ ...world.items }),
    };
    return this.itemsView;
  }

  /** world.flags for scripts: a plain-looking record that only takes numbers, strings and booleans, and can't change in draw hooks. */
  private flagsApi(): Record<string, Flag> {
    if (this.flagsView) return this.flagsView;
    const world = this;
    this.flagsView = new Proxy(this.flags, {
      set(target, key, value) {
        world.guard("Setting a flag");
        if (typeof key !== "string") return false;
        if (!(typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value)))) {
          throw world.misuse(`world.flags.${key} must be a number, a string or true/false, got ${JSON.stringify(value) ?? String(value)}. Use delete world.flags.${key} to clear it.`);
        }
        target[key] = value;
        return true;
      },
      deleteProperty(target, key) {
        world.guard("Clearing a flag");
        if (typeof key === "string") delete target[key];
        return true;
      },
    });
    return this.flagsView;
  }

  /** The world as cells a walker of half-size `inflate` can or can't stand in, rebuilt when a wall changes. */
  private navGrid(cell: number, inflate: number): NavGrid {
    const walls = this.entities.filter((e) => e.body && e.body.type === "static" && !e.body.sensor);
    const key = walls.map((e) => `${e.id}:${e.transform.x}:${e.transform.y}:${e.body!.width}:${e.body!.height}`).join("|");
    if (key !== this.navWalls) {
      this.navGrids.clear();
      this.navWalls = key;
    }
    const id = `${cell}:${inflate}`;
    let grid = this.navGrids.get(id);
    if (!grid) {
      const obstacles = walls.map((e) => ({ x: e.transform.x, y: e.transform.y, width: e.body!.width, height: e.body!.height }));
      grid = buildGrid(this.width, this.height, cell, inflate, obstacles);
      this.navGrids.set(id, grid);
    }
    return grid;
  }

  /** Combat and spawning before physics (combat.ts, spawn.ts): shooters, swings, projectiles, spawners, followers, waves. */
  private updateCombat(): void {
    const host = this.combatHost();
    combatBeforePhysics(host);
    spawnBeforePhysics(host);
    if (this.waves) updateWaves(host, this.waveDefs, this.waves);
  }

  /** What combat.ts and spawn.ts may do to the world. */
  private combatHost(): CombatHost {
    if (this.combat) return this.combat;
    const world = this;
    this.combat = {
      dimensions: this.dimensions,
      width: this.width,
      height: this.height,
      gravity: this.gravity,
      get frame() {
        return world.frame;
      },
      get entities() {
        return world.entities;
      },
      emit: (event) => world.emit(event),
      remove: (e) => world.remove(e),
      killPlayer: (e, cause) => world.kill(e, cause),
      gameOver: (id, cause) => world.gameOver(id, cause),
      win: (id) => {
        if (world.won) return;
        world.won = true;
        world.emit({ type: "win", entity: id, goal: id, x: 0, y: 0 });
      },
      isPlayer,
      overlaps: (a, b, margin) => world.physics.overlaps(a, b, margin),
      raycast: (from, to, ignore) => world.physics.raycast(world.physicsHost, from, to, { ignore, sensors: true }),
      spawn: (prefab, components, owner, id) => world.spawnPrefab(prefab, components, owner, id),
      projectileSpeed: (prefab) => {
        const p = world.prefabs[prefab]?.components.projectile as { speed?: number } | undefined;
        return p ? (p.speed ?? (world.dimensions === 3 ? 20 : 480)) : undefined;
      },
      random: () => world.random(),
      findPath: (from, to, size) =>
        world.dimensions === 3 ? world.findPath3D(from, to, size, 1.8, defaultCell(size, true)) : findPath(world.navGrid(defaultCell(size, false), size / 2), from, to),
      // Where the pointer is, once the input has given one (part B); until then aim "pointer" falls back to facing.
      pointer: () => (world.pointer.present && world.dimensions === 2 ? { x: world.pointer.x, y: world.pointer.y } : undefined),
      addScore: (points) => {
        world.score += points;
      },
      held: (action) => world.scriptInput.held(action),
      pressed: (action) => world.scriptInput.pressed(action),
    };
    return this.combat;
  }

  /** A prefab made into an entity by combat or a spawner, checked once per prefab, with components merged over it. */
  private spawnPrefab(prefab: string, overrides: Record<string, Record<string, unknown>>, owner: string, wanted?: string): Entity {
    let base = this.checkedPrefabs.get(prefab);
    if (!base) {
      const def = this.prefabs[prefab];
      if (!def) {
        const names = Object.keys(this.prefabs);
        throw this.misuse(`${owner} spawns prefab "${prefab}", which does not exist.${names.length > 0 ? ` Prefabs: ${names.join(", ")}.` : " Create prefabs/<name>.prefab.json."}`);
      }
      const { diagnostics } = validateScene(
        { ...(this.dimensions === 3 ? { world: { dimensions: 3 } } : {}), prefabs: this.prefabs, entities: [{ id: prefab, components: mergeComponents(def.components, { transform: { x: 0, y: 0 } }) }] },
        { spawnedPrefabs: false },
      );
      const errors = diagnostics.filter((d) => d.severity === "error" && d.code !== "E_GOAL_UNREACHABLE");
      if (errors.length > 0) throw this.misuse(`prefab "${prefab}" (spawned by ${owner}) is invalid. ${errors.map((d) => `${d.path.replace("entities[0]", prefab)}: ${d.message}${d.fix ? ` Fix: ${d.fix}` : ""}`).join(" ")}`);
      base = def.components;
      this.checkedPrefabs.set(prefab, base);
    }
    let id = wanted !== undefined && !this.get(wanted) ? wanted : `${owner}-${++this.spawnCount}`;
    while (this.get(id) && id !== wanted) id = `${owner}-${++this.spawnCount}`;
    const entity = this.createEntity({ id, components: mergeComponents(base, overrides) });
    this.entities.push(entity);
    return entity;
  }

  private spawn(def: SpawnDef): ScriptEntity {
    if (typeof def !== "object" || def === null || (def.prefab === undefined && typeof def.components !== "object")) {
      throw this.misuse('world.spawn needs { components: { ... } } or { prefab: "name" }, e.g. { prefab: "bullet", components: { transform: { x: 0, y: 0 } } }.');
    }
    let components = def.components ?? {};
    if (def.prefab !== undefined) {
      const prefab = this.prefabs[def.prefab];
      if (!prefab) {
        const names = Object.keys(this.prefabs);
        throw this.misuse(`world.spawn: prefab "${def.prefab}" does not exist.${names.length > 0 ? ` Prefabs: ${names.join(", ")}.` : " Create prefabs/<name>.prefab.json."}`);
      }
      components = mergeComponents(prefab.components, components);
    }
    const id = def.id ?? `${this.current?.entity.id ?? "spawned"}-${++this.spawnCount}`;
    if (this.get(id)) throw this.misuse(`world.spawn: an entity with id "${id}" already exists. Leave id out to get a unique one.`);
    const { diagnostics } = validateScene(
      { ...(this.dimensions === 3 ? { world: { dimensions: 3 } } : {}), prefabs: this.prefabs, entities: [{ id, components }] },
      { spawnedPrefabs: false },
    );
    const errors = diagnostics.filter((d) => d.severity === "error" && d.code !== "E_GOAL_UNREACHABLE");
    if (errors.length > 0) {
      const details = errors.map((d) => `${d.path.replace("entities[0]", id)}: ${d.message}${d.fix ? ` Fix: ${d.fix}` : ""}`);
      throw this.misuse(`world.spawn got an invalid entity. ${details.join(" ")}`);
    }
    const entity = this.createEntity({ id, components });
    this.entities.push(entity);
    return this.handle(entity);
  }

  /** mulberry32, seeded by world.seed. */
  private random(): number {
    this.seed = (this.seed + 0x6d2b79f5) | 0;
    let t = this.seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // ------------------------------------------------------------ built-ins

  /** Where an entity is, for events. 3D adds z. */
  private at(e: Entity): { x: number; y: number; z?: number } {
    return this.dimensions === 3 ? { x: e.transform.x, y: e.transform.y, z: e.transform.z } : at(e);
  }

  /** Where an entity stands: the bottom of its body (below its center in 3D, where +y is up). */
  private feet(e: Entity): { x: number; y: number; z?: number } {
    if (this.dimensions !== 3) return feet(e);
    return { x: e.transform.x, y: e.transform.y - (e.body?.height ?? 0) / 2, z: e.transform.z };
  }

  /**
   * 3D players walk on the ground plane: left/right along x, up/down along z (up is away
   * from the viewer, -z), and jump straight up (+y).
   */
  private updateCharacters(held: ReadonlySet<Action>, pressed: ReadonlySet<Action>): void {
    for (const e of this.entities) {
      const c = e.character;
      const b = e.body;
      if (!c || !b || knocked(e)) continue;
      const dx = (held.has("right") ? 1 : 0) - (held.has("left") ? 1 : 0);
      const dz = (held.has("down") ? 1 : 0) - (held.has("up") ? 1 : 0);
      // Diagonals walk at the same speed as straight lines.
      const length = Math.sqrt(dx * dx + dz * dz) || 1;
      b.vx = (dx / length) * c.speed;
      b.vz = (dz / length) * c.speed;
      // First and third person: walk where it faces, turned by the look input.
      const walk = lookAndWalk(e, c, held);
      if (walk) {
        b.vx = walk.x * c.speed;
        b.vz = walk.z * c.speed;
      }
      // Facing -z is a turn of 0; walking right (+x) is -90 (turning right is clockwise from above).
      // dmath: the same bits on every machine, so the facing angle is part of the golden hash safely.
      if (c.faceMovement && !walk && (dx !== 0 || dz !== 0)) e.transform.rotationY = (atan2(-dx, -dz) * 180) / Math.PI;

      if (b.grounded) c.coyoteTimer = c.coyoteTime + EPSILON;
      if (pressed.has("jump")) c.bufferTimer = c.jumpBuffer + EPSILON;
      if (c.bufferTimer > 0 && c.coyoteTimer > 0) {
        b.vy = c.jumpSpeed;
        b.grounded = false;
        b.standingOn = undefined;
        c.bufferTimer = 0;
        c.coyoteTimer = 0;
        c.jumping = true;
        this.emit({ type: "jump", entity: e.id, ...this.feet(e) });
      } else if (c.jumping && c.variableJump && !held.has("jump") && b.vy > c.jumpSpeed * JUMP_CUT) {
        b.vy = c.jumpSpeed * JUMP_CUT;
      }
      if (b.vy <= 0) c.jumping = false;
      c.coyoteTimer = Math.max(0, c.coyoteTimer - FIXED_DT);
      c.bufferTimer = Math.max(0, c.bufferTimer - FIXED_DT);
    }
  }

  /** Entities the player controls: platformers and topdown movers. */
  private players(): Entity[] {
    return this.entities.filter(isPlayer);
  }

  /** Cars: the player's from the keys, drivers' from the track. Nobody moves during a race's countdown. */
  private updateVehicles(held: ReadonlySet<Action>, pressed: ReadonlySet<Action>): void {
    const race = this.entities.find((e) => e.track && e.track.laps > 0);
    const waiting = !!race && this.frame <= Math.round(race.track!.countdown * 60);
    const player = this.entities.find(isPlayer);
    const emit = (event: VehicleEvent) => this.emit(event);
    for (const e of this.entities) {
      if (!e.vehicle || !e.body || e.removed) continue;
      const track = (e.driver?.track ? this.get(e.driver.track) : undefined) ?? race ?? this.entities.find((x) => x.track);
      let control = NO_CONTROL;
      if (!waiting) {
        if (e.driver) control = track?.track && track.track.points.length >= 2 ? driverControl(e, track, player, this.frame, this.dimensions === 3) : NO_CONTROL;
        else control = keyControl(e.vehicle, held, pressed);
      }
      if (this.dimensions === 3) steerVehicle3D(e, control, track, emit);
      else driveVehicle2D(e, control, track, emit);
    }
  }

  /** A way for an entity's body around the walls to another entity, as a hunter finds it. */
  private walkerPath(from: Entity, to: Entity): { x: number; y: number; z?: number }[] | undefined {
    const b = from.body;
    if (this.dimensions === 3) {
      const size = b ? Math.max(b.width, b.depth > 0 ? b.depth : b.width) : 0.8;
      return this.findPath3D(from.transform, to.transform, size, b?.height ?? 1.8, defaultCell(size, true));
    }
    const size = b ? Math.max(b.width, b.height) : 24;
    return findPath(this.navGrid(defaultCell(size, false), size / 2), from.transform, to.transform);
  }

  /** Planes and ships: the keys and the look input fly them. */
  private updateFlight(input: ReadonlySet<Action>): void {
    for (const e of this.entities) if (e.flight && e.body && !e.removed) fly(e, input, this.gravity);
  }

  /** After physics: third-person cameras find their place (walls pull them in); flyers that hit something crash. */
  private updateCameras(): void {
    for (const e of this.entities) {
      if (e.flight && e.body && !e.removed && isPlayer(e) && crashed(e)) this.kill(e, "crash");
    }
    for (const camera of this.entities) {
      const spec = camera.camera3d;
      if (!spec || spec.mode !== "thirdPerson" || this.dimensions !== 3) continue;
      const target = (spec.target ? this.get(spec.target) : undefined) ?? this.entities.find(isPlayer);
      spec.pose = target ? thirdPersonPose(camera, target, this.physics, this.physicsHost) : undefined;
    }
  }

  /** The beat clock and chart judging; a chart with "clear" wins or loses the scene at its end. */
  private updateBeats(pressed: ReadonlySet<Action>): void {
    for (const e of this.entities) {
      if (!e.beat || e.removed) continue;
      const end = updateBeat(e, this.frame, pressed, (event: BeatEvent) => this.emit(event));
      if (end === "clear" && !this.won) {
        this.won = true;
        this.emit({ type: "win", entity: e.id, goal: e.id, ...this.at(e) });
      } else if (end === "fail") this.gameOver(e.id, "chart");
    }
  }

  /** Gates, laps and places; the player's finish wins (or, too far back, loses) the scene. */
  private updateRace(): void {
    const before = this.events.length;
    updateTracks({ entities: this.entities, frame: this.frame, dimensions: this.dimensions, emit: (event) => this.emit(event) });
    for (const event of this.events.slice(before)) {
      if (event.type !== "finish") continue;
      const racer = this.get(event.entity);
      const track = this.get(event.track)?.track;
      if (!racer || !isPlayer(racer) || !track) continue;
      if (track.winPlace === 0 || event.place <= track.winPlace) {
        this.won = true;
        this.emit({ type: "win", entity: racer.id, goal: event.track, ...this.at(racer) });
      } else this.gameOver(racer.id, "place");
      return;
    }
  }

  private updateTopdown(held: ReadonlySet<Action>): void {
    for (const e of this.entities) {
      const t = e.topdown;
      const b = e.body;
      if (!t || !b || knocked(e)) continue;
      let dx = (held.has("right") ? 1 : 0) - (held.has("left") ? 1 : 0);
      let dy = (held.has("down") ? 1 : 0) - (held.has("up") ? 1 : 0);
      if (t.directions === "x") dy = 0;
      if (t.directions === "y") dx = 0;
      if (t.directions === "4" && dx !== 0) dy = 0;
      // Diagonals move at the same speed as straight lines.
      const length = Math.sqrt(dx * dx + dy * dy) || 1;
      b.vx = (dx / length) * t.speed;
      b.vy = (dy / length) * t.speed;
    }
  }

  private updatePlatformers(held: ReadonlySet<Action>, pressed: ReadonlySet<Action>): void {
    for (const e of this.entities) {
      const p = e.platformer;
      const b = e.body;
      if (!p || !b || knocked(e)) continue;

      const direction = (held.has("right") ? 1 : 0) - (held.has("left") ? 1 : 0);
      b.vx = direction * p.speed;

      // Timers get a tiny extra margin so a value of 0 still allows a jump on the exact frame.
      if (b.grounded) p.coyoteTimer = p.coyoteTime + EPSILON;
      if (pressed.has("jump")) p.bufferTimer = p.jumpBuffer + EPSILON;

      if (p.bufferTimer > 0 && p.coyoteTimer > 0) {
        b.vy = -p.jumpSpeed;
        b.grounded = false;
        b.standingOn = undefined;
        p.bufferTimer = 0;
        p.coyoteTimer = 0;
        p.jumping = true;
        this.emit({ type: "jump", entity: e.id, ...this.feet(e) });
      } else if (p.jumping && p.variableJump && !held.has("jump") && b.vy < -p.jumpSpeed * JUMP_CUT) {
        // Only the player's own jumps are cut short; launches from pads, stomps or scripts are not.
        b.vy = -p.jumpSpeed * JUMP_CUT;
      }
      if (b.vy >= 0) p.jumping = false;

      p.coyoteTimer = Math.max(0, p.coyoteTimer - FIXED_DT);
      p.bufferTimer = Math.max(0, p.bufferTimer - FIXED_DT);
    }
  }

  /**
   * Eases tweened values. Moving bodies get the velocity that lands them on this step's
   * value, so the physics engine moves them (and carries riders); everything else is set.
   */
  private updateTweens(): void {
    // Tweens waiting for an event start when it fires.
    const fresh = this.events.slice(this.tweenEvents);
    this.tweenEvents = this.events.length;
    const fired = new Set(fresh.map((e) => (e.type === "custom" ? e.name : e.type)));
    for (const e of this.entities) {
      if (!e.tweens) continue;
      for (const tween of e.tweens) {
        if (!tween.active && !tween.done && tween.on !== "" && fired.has(tween.on)) startTween(tween, readTweened(e, tween.property));
        const settling = tween.done && tween.settle;
        const value = advanceTween(tween, FIXED_DT);
        const b = e.body;
        const moved = (tween.property === "x" || tween.property === "y" || tween.property === "z") && b && b.type !== "static";
        if (value === undefined) {
          // A body that just arrived stops there.
          if (settling && moved) {
            if (tween.property === "x") b.vx = 0;
            else if (tween.property === "z") b.vz = 0;
            else b.vy = 0;
          }
          tween.settle = false;
          continue;
        }
        tween.settle = tween.done;
        if (moved) {
          if (tween.property === "x") b.vx = (value - e.transform.x) / FIXED_DT;
          else if (tween.property === "z") b.vz = (value - e.transform.z) / FIXED_DT;
          else b.vy = (value - e.transform.y) / FIXED_DT;
        } else writeTweened(e, tween.property, value);
      }
    }
  }

  /** Moves each hunter: spot, hunt, search, go home (see the `chase` component). */
  private updateChases(): void {
    for (const e of this.entities) {
      const c = e.chase;
      const b = e.body;
      if (!c || !b || b.type === "static" || knocked(e)) continue;
      const target = c.target === "player" ? this.entities.find(isPlayer) : this.get(c.target);
      const lose = c.lose > 0 ? c.lose : c.sight * 1.5;
      const range = c.mode === "hunt" ? lose : c.sight;
      const sees = !!target && target !== e && !target.grace && this.sees(e, target, range, c.seeThroughWalls);

      if (sees) {
        if (c.mode !== "hunt") {
          c.mode = "hunt";
          c.repathIn = 0;
          this.emit({ type: "spot", entity: e.id, x: e.transform.x, y: e.transform.y });
        }
        c.lastX = target!.transform.x;
        c.lastY = target!.transform.y;
        c.lastZ = target!.transform.z;
      } else if (c.mode === "hunt") {
        c.mode = "search";
        c.searchLeft = Math.round(c.memory / FIXED_DT);
        c.repathIn = 0;
      }
      if (c.mode === "search" && (c.searchLeft-- <= 0 || this.near(e, c.lastX, c.lastY, c.lastZ))) {
        c.mode = c.home ? "home" : "idle";
        c.repathIn = 0;
        this.emit({ type: "giveup", entity: e.id, x: e.transform.x, y: e.transform.y });
      }
      if (c.mode === "home" && this.near(e, c.homeX, c.homeY, c.homeZ)) c.mode = "idle";

      if (c.mode === "idle") {
        // A patrol takes over again; without one, it waits.
        if (!e.patrol) {
          b.vx = 0;
          b.vz = 0;
          if ((this.gravity === 0 && this.dimensions === 2) || b.type === "kinematic") b.vy = 0;
        }
        continue;
      }
      if (this.dimensions === 3) {
        this.walk3D(e, c, c.mode === "home" ? c.homeX : c.lastX, c.mode === "home" ? c.homeZ : c.lastZ);
        continue;
      }
      const toX = c.mode === "home" ? c.homeX : c.lastX;
      const toY = c.mode === "home" ? c.homeY : c.lastY;
      if (this.gravity === 0) this.walkTopDown(e, c, toX, toY);
      else this.walkSideView(e, c, toX);
    }
  }

  /** True when `target` is within `range` px of `e` and nothing solid stands between them (unless it sees through walls). */
  private sees(e: Entity, target: Entity, range: number, throughWalls: boolean): boolean {
    const dx = target.transform.x - e.transform.x;
    const dy = target.transform.y - e.transform.y;
    const dz = target.transform.z - e.transform.z;
    if (dx * dx + dy * dy + dz * dz > range * range) return false;
    if (throughWalls) return true;
    // Before the first physics step, Rapier's rays don't see anything yet: wait a frame on every engine.
    if (this.frame <= 1) return false;
    const hit = this.physics.raycast(this.physicsHost, e.transform, target.transform, { ignore: [e] });
    return !hit || hit.entity === target || !hit.entity.body || hit.entity.body.type !== "static";
  }

  private near(e: Entity, x: number, y: number, z: number): boolean {
    const dx = x - e.transform.x;
    // On the ground (side view, 3D) only the way along the ground counts.
    const dy = this.gravity === 0 && this.dimensions === 2 ? y - e.transform.y : 0;
    const dz = this.dimensions === 3 ? z - e.transform.z : 0;
    const reach = Math.max(this.dimensions === 3 ? 0.15 : 4, (e.chase?.speed ?? 0) * FIXED_DT);
    return dx * dx + dy * dy + dz * dz <= reach * reach;
  }

  /** 3D: along the ground on x/z, around what's in the way, looked for again 4 times a second. Gravity keeps y. */
  private walk3D(e: Entity, c: ChaseState, x: number, z: number): void {
    const b = e.body!;
    if (c.repathIn-- <= 0 || c.path.length === 0) {
      c.repathIn = 15;
      const size = Math.max(b.width, b.depth > 0 ? b.depth : b.width);
      c.path = this.findPath3D(e.transform, { x, y: e.transform.y, z }, size, b.height, defaultCell(size, true)) ?? [];
    }
    const reach = Math.max(0.05, c.speed * FIXED_DT);
    while (c.path.length > 1) {
      const p = c.path[0]!;
      const dx = p.x - e.transform.x;
      const dz = p.z! - e.transform.z;
      if (dx * dx + dz * dz > reach * reach) break;
      c.path.shift();
    }
    const next = c.path[0];
    if (!next) {
      b.vx = 0;
      b.vz = 0;
      return;
    }
    const dx = next.x - e.transform.x;
    const dz = next.z! - e.transform.z;
    const length = Math.sqrt(dx * dx + dz * dz);
    const speed = c.path.length === 1 ? Math.min(c.speed, length / FIXED_DT) : c.speed;
    b.vx = length > 0 ? (dx / length) * speed : 0;
    b.vz = length > 0 ? (dz / length) * speed : 0;
    if (b.type === "kinematic") b.vy = 0;
    // Face the way it goes, so a model looks where it walks.
    if (length > 0) e.transform.rotationY = (atan2(-dx, -dz) * 180) / Math.PI;
  }

  /** Top-down: along a path around walls, looked for again 4 times a second. */
  private walkTopDown(e: Entity, c: ChaseState, x: number, y: number): void {
    const b = e.body!;
    if (c.repathIn-- <= 0 || c.path.length === 0) {
      c.repathIn = 15;
      const size = Math.max(b.width, b.height);
      c.path = findPath(this.navGrid(Math.min(32, Math.max(8, Math.round(size / 2))), size / 2), e.transform, { x, y }) ?? [];
    }
    const reach = Math.max(2, c.speed * FIXED_DT);
    while (c.path.length > 1) {
      const p = c.path[0]!;
      const dx = p.x - e.transform.x;
      const dy = p.y - e.transform.y;
      if (dx * dx + dy * dy > reach * reach) break;
      c.path.shift();
    }
    const next = c.path[0];
    if (!next) {
      b.vx = 0;
      b.vy = 0;
      return;
    }
    const dx = next.x - e.transform.x;
    const dy = next.y - e.transform.y;
    const length = Math.sqrt(dx * dx + dy * dy);
    // Slow down onto the last waypoint instead of overshooting it.
    const speed = c.path.length === 1 ? Math.min(c.speed, length / FIXED_DT) : c.speed;
    b.vx = length > 0 ? (dx / length) * speed : 0;
    b.vy = length > 0 ? (dy / length) * speed : 0;
  }

  /** Side view: left or right along the ground, never off a ledge. Gravity does the rest. */
  private walkSideView(e: Entity, c: ChaseState, x: number): void {
    const b = e.body!;
    const dx = x - e.transform.x;
    let vx = Math.abs(dx) <= Math.max(2, c.speed * FIXED_DT) ? dx / FIXED_DT : Math.sign(dx) * c.speed;
    if (vx !== 0 && b.type === "dynamic") {
      // Is there ground a step ahead? A hunter that walks off a ledge is a lemming, not a threat.
      const aheadX = e.transform.x + Math.sign(vx) * (b.width / 2 + 4);
      const feet = e.transform.y + b.height / 2;
      const hit = this.physics.raycast(this.physicsHost, { x: aheadX, y: feet - 2 }, { x: aheadX, y: feet + 24 }, { ignore: [e] });
      if (!hit) vx = 0;
    }
    b.vx = vx;
    if (b.type === "kinematic") b.vy = 0;
  }

  /** Points each patrolling body toward the end of its path it is heading for. */
  private updatePatrols(): void {
    for (const e of this.entities) {
      const patrol = e.patrol;
      const b = e.body;
      if (!patrol || !b || knocked(e)) continue;
      const axis = patrol.axis;
      const offset = axis === "x" ? e.transform.x - patrol.originX : axis === "z" ? e.transform.z - patrol.originZ : e.transform.y - patrol.originY;
      const current = axis === "x" ? b.vx : axis === "z" ? b.vz : b.vy;
      let direction = current < 0 ? -1 : 1;
      // A hair of tolerance: positions like -28.9 + 6.3 land a rounding error short of the end.
      if (offset >= patrol.distance - PATROL_EPSILON) direction = -1;
      else if (offset <= PATROL_EPSILON) direction = 1;
      b.vx = axis === "x" ? direction * patrol.speed : 0;
      b.vy = axis === "y" ? direction * patrol.speed : 0;
      b.vz = axis === "z" ? direction * patrol.speed : 0;
    }
  }

  private updateCollectibles(): void {
    const players = this.players();
    for (const item of this.entities.filter((e) => e.collectible && e.body)) {
      const collector = players.find((p) => this.physics.overlaps(p, item));
      if (!collector) continue;
      this.remove(item);
      this.score += item.collectible!.score;
      this.emit({ type: "collect", entity: collector.id, item: item.id, score: item.collectible!.score, ...this.at(item) });
    }
  }

  /** Players pick up `item` entities into world.items. */
  private updateItems(): void {
    const players = this.players();
    for (const item of this.entities.filter((e) => e.item && e.body)) {
      const taker = players.find((p) => this.physics.overlaps(p, item));
      if (!taker) continue;
      this.remove(item);
      addItem(this.items, item.item!.name, item.item!.count);
      this.emit({ type: "pickup", entity: taker.id, item: item.id, name: item.item!.name, count: item.item!.count, ...this.at(item) });
    }
  }

  /** A player touching a `lock` opens it with the item, or hears it's locked (once per touch). */
  private updateLocks(): void {
    const touching = new Set<string>();
    for (const lock of this.entities.filter((e) => e.lock && e.body)) {
      const l = lock.lock!;
      for (const player of this.players()) {
        if (!this.physics.overlaps(player, lock, TOUCH_MARGIN)) continue;
        if ((this.items[l.needs] ?? 0) >= l.count) {
          if (l.take) takeItem(this.items, l.needs, l.count);
          this.remove(lock);
          this.emit({ type: "unlock", entity: player.id, lock: lock.id, needs: l.needs, ...this.at(lock) });
          break;
        }
        const key = `${player.id}>${lock.id}`;
        touching.add(key);
        if (!this.lockTouching.has(key)) this.emit({ type: "locked", entity: player.id, lock: lock.id, needs: l.needs, ...this.at(lock) });
      }
    }
    this.lockTouching = touching;
  }

  /**
   * Conversations (the `dialogue` component): pressing action near someone opens one; action or
   * jump goes on, up/down pick a choice. True when a conversation had the keys this frame, so the
   * player doesn't move (or jump on the press that ends it).
   */
  private updateDialogue(pressed: ReadonlySet<Action>): boolean {
    const c = this.conversation;
    if (!c) return this.openDialogue(pressed);
    const npc = this.get(c.entity);
    const dialogue = npc?.dialogue?.[c.dialogue];
    const line = dialogue?.lines[c.line];
    if (!npc || !dialogue || !line) {
      // Whoever was talking is gone (destroyed by a script): the conversation ends with it.
      this.endDialogue(c.entity, npc);
      return true;
    }
    const choices = shownChoices(line, this);
    if (choices.length > 0) {
      const move = (pressed.has("down") ? 1 : 0) - (pressed.has("up") ? 1 : 0);
      c.choice = Math.min(Math.max(0, c.choice), choices.length - 1);
      if (move !== 0) c.choice = (c.choice + move + choices.length) % choices.length;
    }
    if (!pressed.has("action") && !pressed.has("jump")) return true;
    let next: number;
    if (choices.length > 0) {
      const { choice, index } = choices[c.choice]!;
      this.emit({ type: "choose", entity: npc.id, line: c.line, choice: index, text: choice.text, ...this.at(npc) });
      applyEffects(choice, this);
      next = choice.end ? -1 : resolveNext(dialogue.lines, choice.next, c.line);
    } else {
      next = line.end ? -1 : resolveNext(dialogue.lines, line.next, c.line);
    }
    if (next < 0) this.endDialogue(npc.id, npc);
    else this.sayLine(npc, dialogue, next);
    return true;
  }

  /** Opens a conversation with the nearest entity in range that has something to say, when action is pressed. */
  private openDialogue(pressed: ReadonlySet<Action>): boolean {
    if (!pressed.has("action")) return false;
    const player = this.entities.find(isPlayer);
    if (!player) return false;
    let best: { npc: Entity; index: number; gap: number } | undefined;
    for (const npc of this.entities) {
      if (!npc.dialogue || npc === player) continue;
      const index = pickDialogue(npc.dialogue, this);
      if (index < 0) continue;
      const range = npc.dialogue[index]!.range || (this.dimensions === 3 ? DEFAULT_RANGE_3D : DEFAULT_RANGE_2D);
      const gap = this.gap(player, npc);
      if (gap <= range && (!best || gap < best.gap)) best = { npc, index, gap };
    }
    if (!best) return false;
    this.conversation = { entity: best.npc.id, dialogue: best.index, line: 0, choice: 0 };
    this.emit({ type: "talk", entity: best.npc.id, player: player.id, ...this.at(best.npc) });
    this.sayLine(best.npc, best.npc.dialogue![best.index]!, 0);
    return true;
  }

  private sayLine(npc: Entity, dialogue: Dialogue, index: number): void {
    const line = dialogue.lines[index]!;
    this.conversation = { ...this.conversation!, line: index, choice: 0 };
    applyEffects(line, this);
    this.emit({ type: "say", entity: npc.id, line: index, text: line.text, speaker: line.speaker ?? "", ...this.at(npc) });
  }

  private endDialogue(id: string, npc: Entity | undefined): void {
    this.conversation = undefined;
    this.emit({ type: "endtalk", entity: id, ...(npc ? this.at(npc) : { x: 0, y: 0 }) });
  }

  /** The distance between two entities' boxes (0 when they overlap), in px (metres in 3D). */
  private gap(a: Entity, b: Entity): number {
    const size = (e: Entity) => ({ w: e.body?.width ?? e.sprite?.width ?? 0, h: e.body?.height ?? e.sprite?.height ?? 0, d: e.body ? e.body.depth || e.body.width : 0 });
    const sa = size(a);
    const sb = size(b);
    const gx = Math.max(0, Math.abs(a.transform.x - b.transform.x) - (sa.w + sb.w) / 2);
    const gy = Math.max(0, Math.abs(a.transform.y - b.transform.y) - (sa.h + sb.h) / 2);
    const gz = this.dimensions === 3 ? Math.max(0, Math.abs(a.transform.z - b.transform.z) - (sa.d + sb.d) / 2) : 0;
    return Math.sqrt(gx * gx + gy * gy + gz * gz);
  }

  private updateHazards(): void {
    for (const player of this.players()) {
      const b = player.body!;
      const fell = this.dimensions === 3 ? player.transform.y + b.height / 2 < this.fallLimit : player.transform.y - b.height / 2 > this.height + FALL_MARGIN;
      if (fell) {
        this.kill(player, "fall");
        continue;
      }
      for (const hazard of this.entities.filter((e) => e.hazard && e.body)) {
        // Just respawned: moving hazards (enemies) leave it alone for a moment (it blinks), so one standing on the
        // spawn point can't kill it again every frame. Spikes and lava (static) still kill: grace isn't a free pass.
        if (player.grace && hazard.body!.type !== "static") continue;
        if (!this.physics.overlaps(player, hazard)) continue;
        const jumper = player.platformer ?? player.character;
        if (hazard.hazard!.stompable && jumper && isStomp(player, hazard, this.dimensions === 3)) {
          this.remove(hazard);
          // A bounce off the enemy: up is -y in 2D, +y in 3D.
          b.vy = (this.dimensions === 3 ? 1 : -1) * jumper.jumpSpeed * STOMP_BOUNCE;
          this.score += hazard.hazard!.score;
          this.emit({ type: "stomp", entity: player.id, enemy: hazard.id, score: hazard.hazard!.score, ...this.at(hazard) });
          continue;
        }
        // A hazard with "damage" hurts a player with health instead of killing it (combat.ts; its invulnerable time spaces the hits).
        if (hazard.hazard!.damage > 0 && player.health) {
          applyDamage(this.combatHost(), player, hazard.hazard!.damage, hazard);
          if (this.over || player.health.current <= 0) break;
          continue;
        }
        this.kill(player, hazard.id);
        break;
      }
    }
  }

  private updateGoals(): void {
    for (const goal of this.entities.filter((e) => e.goal && e.body)) {
      if (this.score < goal.goal!.requireScore) continue;
      if (Object.entries(goal.goal!.requires).some(([name, count]) => (this.items[name] ?? 0) < count)) continue;
      const player = this.players().find((p) => this.physics.overlaps(p, goal));
      if (!player) continue;
      this.won = true;
      if (goal.goal!.next) this.exit = goal.goal!.next;
      this.emit({ type: "win", entity: player.id, goal: goal.id, ...this.at(goal) });
      return;
    }
  }

  /** A touched checkpoint becomes the player's respawn point, standing on the checkpoint's bottom edge. */
  private updateCheckpoints(): void {
    for (const checkpoint of this.entities.filter((e) => e.checkpoint && e.body)) {
      for (const player of this.players()) {
        const key = `${player.id}>${checkpoint.id}`;
        if (this.reached.has(key) || !this.physics.overlaps(player, checkpoint)) continue;
        this.reached.add(key);
        this.respawnAt(player, checkpoint);
        this.checkpointReached = checkpoint.id;
        this.emit({ type: "checkpoint", entity: player.id, checkpoint: checkpoint.id, ...this.at(checkpoint) });
      }
    }
  }

  /** Makes a checkpoint the player's respawn point, standing on the checkpoint's bottom edge. */
  private respawnAt(player: Entity, checkpoint: Entity): void {
    const c = checkpoint.transform;
    if (this.dimensions === 3) {
      // Standing on the checkpoint's bottom, +y up.
      const bottom = c.y - checkpoint.body!.height / 2;
      player.spawn = { x: c.x, y: player.character ? bottom + player.body!.height / 2 : c.y, z: c.z };
    } else {
      const bottom = c.y + checkpoint.body!.height / 2;
      player.spawn = { x: c.x, y: player.platformer ? bottom - player.body!.height / 2 : c.y, z: 0 };
    }
  }

  private gameOver(entity: string, cause: string): void {
    if (this.lost) return;
    this.lost = true;
    const e = this.get(entity);
    this.emit({ type: "gameover", entity, cause, x: e?.transform.x ?? 0, y: e?.transform.y ?? 0 });
  }

  /** Sends a player back to where it started. Collected items stay collected. */
  private kill(player: Entity, cause: string): void {
    const b = player.body!;
    this.deaths++;
    this.emit({ type: "die", entity: player.id, cause, ...this.at(player) });
    if (this.lives !== undefined) {
      this.lives--;
      // Out of lives: the player stays where it fell and the game is over.
      if (this.lives <= 0) return this.gameOver(player.id, cause);
    }
    player.transform.x = player.spawn?.x ?? player.transform.x;
    player.transform.y = player.spawn?.y ?? player.transform.y;
    player.transform.z = player.spawn?.z ?? player.transform.z;
    b.vx = 0;
    b.vy = 0;
    b.vz = 0;
    b.grounded = false;
    b.standingOn = undefined;
    if (player.flight) {
      player.flight.now = player.flight.speed;
      player.transform.rotationX = 0;
      player.transform.rotation = 0;
    }
    if (player.character) player.character.pitch = 0;
    if (player.vehicle) Object.assign(player.vehicle, { speed: 0, steer: 0, boostLeft: 0, drifting: false, driftTime: 0, driftDir: 0 });
    for (const p of [player.platformer, player.character]) {
      if (!p) continue;
      p.coyoteTimer = 0;
      p.bufferTimer = 0;
      p.jumping = false;
    }
    restoreHealth(player);
    if (this.respawnGrace > 0) {
      player.grace = this.respawnGrace;
      if (player.health) player.health.invulnerableLeft = Math.max(player.health.invulnerableLeft, this.respawnGrace);
    }
    // Hunters after it give up and go home: the one that caught it must not wait on the spawn point.
    for (const e of this.entities) {
      const c = e.chase;
      if (!c || c.mode === "idle" || c.mode === "home") continue;
      const target = c.target === "player" ? this.entities.find(isPlayer) : this.get(c.target);
      if (target !== player) continue;
      c.mode = c.home ? "home" : "idle";
      c.repathIn = 0;
      this.emit({ type: "giveup", entity: e.id, x: e.transform.x, y: e.transform.y });
    }
  }
}

function createEntity(def: EntityDef): Entity {
  const c = def.components;
  const transform = resolveTransform(c.transform);
  const entity: Entity = { id: def.id, state: {}, transform };
  if (c.body) entity.body = { ...resolveComponent<Body>("body", c.body), grounded: false };
  if (c.sprite) entity.sprite = resolveComponent<Sprite>("sprite", c.sprite);
  if (c.platformer) {
    entity.platformer = {
      ...resolveComponent<Platformer>("platformer", c.platformer),
      coyoteTimer: 0,
      bufferTimer: 0,
      jumping: false,
    };
  }
  if (c.topdown) entity.topdown = resolveComponent<Topdown>("topdown", c.topdown);
  if (c.character) entity.character = { ...resolveComponent<Character>("character", c.character), pitch: 0, coyoteTimer: 0, bufferTimer: 0, jumping: false };
  if (c.flight) entity.flight = newFlightState(resolveComponent<Flight>("flight", c.flight));
  if (c.vehicle) entity.vehicle = newVehicleState(resolveComponent<Vehicle>("vehicle", c.vehicle));
  if (c.driver) entity.driver = resolveComponent<Driver>("driver", c.driver);
  if (c.track) entity.track = { ...resolveComponent<TrackState>("track", c.track), racers: {}, finishers: 0 };
  if (c.follow) {
    const f = resolveComponent<FollowState>("follow", c.follow);
    entity.follow = { ...f, path: Array.isArray(f.path) ? f.path.map((p) => [...p]) : f.path, along: f.start, arrived: false };
  }
  if (entity.platformer || entity.topdown || entity.character || entity.flight || (entity.vehicle && !entity.driver)) entity.spawn = { x: transform.x, y: transform.y, z: transform.z };
  if (c.collectible) entity.collectible = resolveComponent<Collectible>("collectible", c.collectible);
  if (c.patrol) entity.patrol = { ...resolveComponent<Patrol>("patrol", c.patrol), originX: transform.x, originY: transform.y, originZ: transform.z };
  if (c.chase) {
    entity.chase = { ...resolveComponent<Chase>("chase", c.chase), mode: "idle", homeX: transform.x, homeY: transform.y, homeZ: transform.z, lastX: transform.x, lastY: transform.y, lastZ: transform.z, searchLeft: 0, path: [], repathIn: 0 };
  }
  if (c.hazard) entity.hazard = resolveComponent<Hazard>("hazard", c.hazard);
  if (c.goal) entity.goal = resolveComponent<Goal>("goal", c.goal);
  if (c.item) entity.item = resolveComponent<Item>("item", c.item);
  if (c.lock) entity.lock = resolveComponent<Lock>("lock", c.lock);
  if (c.dialogue) entity.dialogue = resolveDialogues(c.dialogue);
  if (c.checkpoint) entity.checkpoint = {};
  if (c.joint) entity.joints = (Array.isArray(c.joint) ? c.joint : [c.joint]).map((j) => resolveComponent<Joint>("joint", j as Record<string, unknown>));
  if (c.emitter) entity.emitter = resolveComponent<Emitter>("emitter", c.emitter);
  if (c.camera) entity.camera = resolveComponent<Camera>("camera", c.camera);
  if (c.cameraZone) entity.cameraZone = resolveComponent<CameraZone>("cameraZone", c.cameraZone);
  if (c.mesh) entity.mesh = resolveComponent<Mesh>("mesh", c.mesh);
  if (c.light) entity.light = resolveComponent<Light>("light", c.light);
  if (c.camera3d) entity.camera3d = resolveComponent<Camera3D>("camera3d", c.camera3d);
  if (c.clickable) entity.clickable = resolveComponent<Clickable>("clickable", c.clickable);
  if (c.ui) entity.ui = resolveComponent<UIElement>("ui", c.ui);
  if (c.card) entity.card = { ...resolveComponent<Card>("card", c.card), order: 0 };
  if (c.pile) entity.pile = resolveComponent<Pile>("pile", c.pile);
  if (c.gridTarget) entity.gridTarget = {};
  if (c.tween) {
    entity.tweens = (Array.isArray(c.tween) ? c.tween : [c.tween]).map((t) => {
      const spec = resolveComponent<Tween>("tween", t as Record<string, unknown>);
      return createTween(spec, readTweened(entity, spec.property));
    });
  }
  return entity;
}

/** A transform from JSON: rotation is degrees in 2D, or { x, y, z } degrees in 3D. */
function resolveTransform(raw: Record<string, unknown> | undefined): Transform {
  if (!raw) return { x: 0, y: 0, z: 0, rotation: 0, rotationX: 0, rotationY: 0 };
  const { rotation, ...rest } = raw;
  const t = resolveComponent<Omit<Transform, "rotationX" | "rotationY"> & { rotation: number }>("transform", rest);
  const r = typeof rotation === "object" && rotation !== null ? (rotation as { x?: number; y?: number; z?: number }) : undefined;
  return {
    x: t.x,
    y: t.y,
    z: t.z,
    rotation: r ? (r.z ?? 0) : typeof rotation === "number" ? rotation : 0,
    rotationX: r?.x ?? 0,
    rotationY: r?.y ?? 0,
  };
}

function readTweened(e: Entity, property: Tween["property"]): number {
  if (property !== "scale" && property !== "opacity") return e.transform[property];
  return e.sprite?.[property] ?? 1;
}

function writeTweened(e: Entity, property: Tween["property"], value: number): void {
  if (property !== "scale" && property !== "opacity") e.transform[property] = value;
  else if (e.sprite) e.sprite[property] = Math.max(0, value);
}

/** How high a step a walker in 3D climbs without going around it, in metres. */
const STEP_3D = 0.3;

/** A 3D hunter's defaults, in metres and m/s: a brisk walk, and a room or two of sight. */
const CHASE_3D = { speed: 3.5, sight: 10 };

/** A grid cell for a walker of `size`: half its width, within sensible bounds. */
function defaultCell(size: number, is3D: boolean): number {
  return is3D ? Math.min(1, Math.max(0.25, size / 2)) : Math.min(32, Math.max(8, Math.round(size / 2)));
}

function isPlayer(e: Entity): boolean {
  return !!(e.platformer || e.topdown || e.character || e.flight || (e.vehicle && !e.driver)) && !!e.body;
}

/** The chart's tally for snapshots and assertions ("notes.miss == 0"). */
function notesSnapshot(entities: readonly Entity[]): Pick<WorldSnapshot, "notes"> {
  const b = entities.find((e) => e.beat)?.beat;
  return b && b.chartNotes.length > 0 ? { notes: { ...b.tally } } : {};
}

/** The race for snapshots and assertions ("race.player.place == 1"). */
function raceSnapshot(entities: readonly Entity[], frame: number): Pick<WorldSnapshot, "race"> {
  const view = raceView(entities, frame);
  if (!view) return {};
  const race: NonNullable<WorldSnapshot["race"]> = {};
  for (const r of view.racers) race[r.id] = { lap: r.lap, place: r.place, best: r.best, finished: r.finished };
  return { race };
}

/** A stomp is a falling player whose feet were above the enemy's top on the previous frame. */
function isStomp(player: Entity, enemy: Entity, yUp: boolean): boolean {
  const b = player.body!;
  if (yUp) {
    // 3D: falling (-y), with its feet at or above the enemy's top a step ago (tolerance in metres).
    if (b.vy >= 0) return false;
    const previousBottom = player.transform.y - b.vy * FIXED_DT - b.height / 2;
    const enemyTop = enemy.transform.y + enemy.body!.height / 2;
    return previousBottom >= enemyTop - STOMP_TOLERANCE_3D;
  }
  if (b.vy <= 0) return false;
  const previousBottom = player.transform.y - b.vy * FIXED_DT + b.height / 2;
  const enemyTop = enemy.transform.y - enemy.body!.height / 2;
  return previousBottom <= enemyTop + STOMP_TOLERANCE;
}

/** AABB overlap, as the arcade engine computes it. Kept here for code that imported it from the world. */
export { overlaps } from "./arcade.ts";

/**
 * A game event as hooks see it: its name (a custom event's own name), when and where, who caused it and
 * its details in `data` (bump: { other }, command: { ids }, hit: { from, by, amount, health }...).
 * `copy` gives update hooks their own copy of the details, so changing them changes nothing.
 */
export function scriptEvent(event: GameEvent, copy = false): ScriptEvent {
  const { type: _type, frame: _frame, time, x, y, entity, ...details } = event as GameEvent & { data?: unknown };
  const data = event.type === "custom" ? event.data : details;
  return { name: event.type === "custom" ? event.name : event.type, time, x, y, entity, data: copy && data !== undefined ? structuredClone(data) : data };
}
