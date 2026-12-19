import { MOTION_COMPONENTS } from "./motion-components.ts";

export type FieldSpec =
  | { type: "number"; default?: number; min?: number; description: string }
  | { type: "string"; default?: string; description: string }
  | { type: "boolean"; default?: boolean; description: string }
  | { type: "enum"; values: readonly string[]; default?: string; description: string }
  /** Spritesheet frame indices: "0", "1-4" or "0,2,4-6". Empty = not used. */
  | { type: "frames"; default?: string; description: string }
  /** Any JSON object. */
  | { type: "object"; default?: Record<string, unknown>; description: string }
  /** A list of [x, y] points in px. */
  | { type: "points"; default?: [number, number][]; description: string }
  /** A list of strings (tilemap rows). */
  | { type: "strings"; default?: string[]; description: string }
  /** A list of JSON objects, checked by the component's own rules (dialogue lines). */
  | { type: "list"; default?: Record<string, unknown>[]; description: string }
  /** A path: an entity's id (a track) or a list of points [[x, y], ...]. */
  | { type: "path"; default?: string; description: string }
  /** Degrees: a number in 2D, { "x", "y", "z" } in 3D. */
  | { type: "rotation"; default?: number; description: string }
  /** A direction: degrees in 2D, an { "x", "y", "z" } vector in 3D. */
  | { type: "axis"; default?: number; description: string };

export interface ComponentSpec {
  description: string;
  requires?: readonly string[];
  /** Fields without a default are required. */
  fields: Record<string, FieldSpec>;
}

export const COMPONENT_NAMES = [
  "transform",
  "body",
  "sprite",
  "platformer",
  "topdown",
  "character",
  "collectible",
  "item",
  "lock",
  "dialogue",
  "patrol",
  "chase",
  "hazard",
  "goal",
  "checkpoint",
  "joint",
  "emitter",
  "script",
  "camera",
  "cameraZone",
  "mesh",
  "light",
  "camera3d",
  "tilemap",
  "tween",
  "health",
  "damage",
  "projectile",
  "shooter",
  "melee",
  "spawner",
  "vehicle",
  "driver",
  "track",
  "follow",
  "beat",
  "flight",
  "clickable",
  "ui",
  "card",
  "pile",
  "gridMove",
  "gridTarget",
] as const;
export type ComponentName = (typeof COMPONENT_NAMES)[number];

/** Shared by the `emitter` component and the particles of scene `effects`. Purely visual. */
export const PARTICLE_FIELDS: Record<string, FieldSpec> = {
  count: { type: "number", min: 1, default: 10, description: "Particles per burst (effects only)." },
  color: { type: "string", default: "#ffffff", description: "Any CSS color." },
  speed: { type: "number", min: 0, default: 120, description: "Launch speed in px/s." },
  direction: { type: "number", default: -90, description: "Launch angle in degrees. 0 = right, -90 = up, 90 = down." },
  spread: { type: "number", min: 0, default: 360, description: "Random spread around direction, in degrees. 360 = all directions." },
  life: { type: "number", min: 0, default: 0.5, description: "Seconds each particle lives; it shrinks and fades over that time." },
  size: { type: "number", min: 0, default: 3, description: "Starting size in pixels." },
  gravity: { type: "number", default: 400, description: "Downward acceleration in px/s². Negative values float up." },
};

/**
 * The single source of truth for components. Validation, defaults and
 * `ludra components` are all generated from this table, so adding a field
 * here documents it for agents automatically.
 */
export const COMPONENTS: Record<ComponentName, ComponentSpec> = {
  transform: {
    description:
      'Position of the entity\'s center. 2D: pixels, +x right, +y down. 3D ("dimensions": 3): metres, +x right, +y up, +z toward the viewer.',
    fields: {
      x: { type: "number", description: "Center x (2D px, 3D m)." },
      y: { type: "number", description: "Center y (2D px, +y down; 3D m, +y up)." },
      z: { type: "number", default: 0, description: "3D only: center z in metres, +z toward the viewer." },
      rotation: {
        type: "rotation",
        default: 0,
        description:
          '2D: degrees clockwise (rapier only; arcade bodies never rotate). 3D: { "x", "y", "z" } in degrees, applied y (turn), then x (tilt), then z (roll).',
      },
    },
  },
  body: {
    description:
      "Collider. static = never moves (ground, walls). dynamic = falls with gravity and collides with other bodies. kinematic = moves at a constant velocity, ignores gravity. With arcade physics (the default) every body is an axis-aligned box; with \"physics\": \"rapier\" bodies can be circles or capsules, rotate, and have friction and mass.",
    requires: ["transform"],
    fields: {
      type: { type: "enum", values: ["static", "dynamic", "kinematic"], default: "static", description: "How the body moves." },
      width: { type: "number", min: 0.001, description: "Collider width (2D px, 3D m)." },
      height: { type: "number", min: 0.001, description: "Collider height (2D px, 3D m)." },
      depth: { type: "number", min: 0, default: 0, description: "3D only: size along z in metres. 0 = the same as width." },
      sensor: { type: "boolean", default: false, description: "Sensors detect overlaps but never block movement (coins, triggers)." },
      gravityScale: { type: "number", default: 1, description: "Multiplier on world gravity for dynamic bodies." },
      bounce: {
        type: "number",
        min: 0,
        default: 0,
        description: "How much speed a dynamic body keeps when it hits a solid: 0 stops it, 1 bounces it back at full speed (balls, pinballs).",
      },
      vx: { type: "number", default: 0, description: "Initial horizontal velocity in px/s." },
      vy: { type: "number", default: 0, description: "Initial vertical velocity in px/s (3D: m/s, +y up)." },
      vz: { type: "number", default: 0, description: "3D only: initial velocity along z in m/s." },
      shape: {
        type: "enum",
        values: ["box", "circle", "capsule", "polygon", "polyline", "sphere", "cylinder", "convex", "mesh"],
        default: "box",
        description:
          "Rapier only. 2D: circle (diameter = width), capsule (a rounded box, upright when taller than wide), polygon (the convex shape around `points`), polyline (an open line through `points`; static or kinematic only). 3D: box, sphere (diameter = width), capsule (upright, height total, radius width/2), cylinder (upright), convex (the hull around [x, y, z] `points`, or around a model), mesh (exact triangles: `points` + `triangles`, or a model's; static or kinematic only, for terrain, caves and level geometry).",
      },
      points: {
        type: "points",
        default: [],
        description: "Rapier only, for polygon and polyline shapes: [[x, y], ...] offsets from the center in px; for 3D convex and mesh shapes [[x, y, z], ...] in metres. width and height stay the bounding box.",
      },
      triangles: {
        type: "points",
        default: [],
        description: "3D mesh shape: [[a, b, c], ...] indices into `points`, one per triangle. Generate them for terrain, or leave them out and use a model.",
      },
      model: {
        type: "string",
        default: "",
        description:
          '3D convex and mesh shapes: the glTF model whose geometry becomes the collider, fitted exactly like the entity\'s mesh (fit, scale, turn, offset). "" = the mesh\'s own model. Point it at a simpler model to collide with fewer triangles than you draw.',
      },
      friction: { type: "number", min: 0, default: 0.5, description: "Rapier only. 0 = ice, 1 = rubber." },
      density: { type: "number", min: 0, default: 1, description: "Rapier only. Mass per area: heavier bodies push lighter ones." },
      fixedRotation: { type: "boolean", default: false, description: "Rapier only. Keeps a dynamic body upright (crates that slide but never tip). Players are always upright." },
      bullet: { type: "boolean", default: false, description: "Rapier only. Continuous collision detection, so fast bodies (bullets, balls) can't pass through thin walls." },
    },
  },
  sprite: {
    description:
      "How the entity is drawn: a colored shape, or an image (SVG, PNG...) path relative to the project. An image can be a horizontal spritesheet with animations; platformers pick idle/run/jump/fall automatically, everything else plays run while moving and idle otherwise. Size defaults to the body size.",
    requires: ["transform"],
    fields: {
      shape: { type: "enum", values: ["rect", "circle"], default: "rect", description: "Shape to draw when there is no image." },
      color: { type: "string", default: "#ffffff", description: "Any CSS color. Used when there is no image." },
      image: { type: "string", default: "", description: 'Image path relative to the project, e.g. "assets/player.svg".' },
      frameWidth: { type: "number", min: 0, default: 0, description: "Width of one spritesheet frame in image pixels. 0 = the whole image is one frame." },
      frameHeight: { type: "number", min: 0, default: 0, description: "Height of one frame in image pixels. 0 = the image height." },
      idle: { type: "frames", default: "0", description: 'Frames to loop when standing still, e.g. "0" or "0-1".' },
      run: { type: "frames", default: "", description: 'Frames to loop while moving, e.g. "2-5". Empty = use idle.' },
      jump: { type: "frames", default: "", description: "Frames while moving up in the air. Empty = use idle." },
      fall: { type: "frames", default: "", description: "Frames while falling. Empty = use jump." },
      fps: { type: "number", min: 0, default: 8, description: "Animation speed in frames per second." },
      flip: { type: "boolean", default: true, description: "Mirror the image while moving left. Draw images facing right." },
      tile: { type: "boolean", default: false, description: "Repeat the image to fill the sprite instead of stretching it (ground, walls, spikes)." },
      variants: { type: "strings", default: [], description: 'With tile: more images of the same size, mixed in cell by cell so the repetition doesn\'t show, e.g. ["assets/rock2.svg", "assets/rock3.svg"].' },
      width: { type: "number", min: 0, default: 0, description: "Draw width in pixels. 0 = use the body width." },
      height: { type: "number", min: 0, default: 0, description: "Draw height in pixels. 0 = use the body height." },
      layer: { type: "number", default: 0, description: "Higher layers are drawn on top." },
      scale: { type: "number", min: 0, default: 1, description: "Draw size multiplier (a tween can pulse or pop it). Never changes the body." },
      opacity: { type: "number", min: 0, default: 1, description: "0 = invisible, 1 = solid. A tween can fade it." },
    },
  },
  platformer: {
    description: "Side-view player control: run with left/right, jump with jump. Needs a dynamic body.",
    requires: ["transform", "body"],
    fields: {
      speed: { type: "number", min: 0, default: 240, description: "Run speed in px/s." },
      jumpSpeed: { type: "number", min: 0, default: 680, description: "Upward launch speed in px/s. Jump height = jumpSpeed² / (2 · gravity)." },
      coyoteTime: { type: "number", min: 0, default: 0.1, description: "Seconds after leaving a ledge during which a jump still works." },
      jumpBuffer: { type: "number", min: 0, default: 0.1, description: "Seconds a jump press is remembered before landing." },
      variableJump: { type: "boolean", default: true, description: "Releasing jump early cuts the jump short." },
      maxSlope: { type: "number", min: 0, default: 50, description: "Rapier only. Steepest slope in degrees the player can walk up; steeper ones slide it back down." },
      stepHeight: { type: "number", min: 0, default: 10, description: "Rapier only. Ledges up to this many px are stepped onto without jumping (stairs, bumps). 0 turns it off." },
      push: { type: "number", min: 0, default: 1, description: "Rapier only. How hard the player pushes dynamic bodies, as a multiple of its own mass (scripts read it as self.mass; it is density × width × height). A body much heavier than push × its mass barely moves: make crates the player should shove lighter than that. 0 = can't push." },
      weight: { type: "number", min: 0, default: 1, description: "Rapier only. How hard the player presses down on a dynamic body it stands on, as a multiple of its own weight (mass × gravity): seesaws tip, scales sink. 0 = weightless." },
    },
  },
  topdown: {
    description:
      "Player control seen from above or for vehicles: moves with the arrow keys, no gravity. directions picks 8-way, 4-way, or one axis (\"x\" for a breakout paddle or a shooter ship). Needs a dynamic body (collides with walls) or a kinematic one (passes through, use clampToWorld).",
    requires: ["transform", "body"],
    fields: {
      speed: { type: "number", min: 0, default: 200, description: "Move speed in px/s." },
      directions: {
        type: "enum",
        values: ["8", "4", "x", "y"],
        default: "8",
        description: '"8": any direction (diagonals keep the same speed). "4": up/down/left/right only. "x" or "y": one axis.',
      },
      clampToWorld: { type: "boolean", default: true, description: "Keep the entity inside the world bounds." },
    },
  },
  character: {
    description:
      '3D player control: walks with the arrow keys (left/right along x, up/down along z: up is away from the viewer, -z) and jumps with jump, through Rapier\'s character controller: slopes, steps, pushing bodies, riding moving platforms. Needs a dynamic body (a capsule is the usual shape) in a 3D world.',
    requires: ["transform", "body"],
    fields: {
      speed: { type: "number", min: 0, default: 5, description: "Walk speed in m/s." },
      jumpSpeed: { type: "number", min: 0, default: 7, description: "Upward launch speed in m/s. Jump height = jumpSpeed² / (2 · gravity): the defaults (7, 9.81) give 2.5 m." },
      coyoteTime: { type: "number", min: 0, default: 0.1, description: "Seconds after leaving a ledge during which a jump still works." },
      jumpBuffer: { type: "number", min: 0, default: 0.1, description: "Seconds a jump press is remembered before landing." },
      variableJump: { type: "boolean", default: true, description: "Releasing jump early cuts the jump short." },
      maxSlope: { type: "number", min: 0, default: 50, description: "Steepest slope in degrees it can walk up." },
      stepHeight: { type: "number", min: 0, default: 0.3, description: "Ledges up to this many metres are stepped onto without jumping (stairs). 0 turns it off." },
      push: { type: "number", min: 0, default: 1, description: "How hard it pushes dynamic bodies, as a multiple of its own mass (self.mass: density × its volume). A body much heavier than push × its mass barely moves. 0 = can't push." },
      weight: { type: "number", min: 0, default: 1, description: "How hard it presses down on a dynamic body it stands on, as a multiple of its own weight (mass × gravity): seesaws tip, scales sink. 0 = weightless." },
      faceMovement: { type: "boolean", default: true, description: "Turns to face the way it walks (rotation y), so its mesh looks where it goes." },
      look: {
        type: "enum",
        values: ["none", "pointer", "stick"],
        default: "none",
        description:
          'First- and third-person control. "pointer": the mouse turns the view (pointer lock: click the game; touch: drag; the right stick too), up/down walk forward and back where it faces, left/right strafe. "stick": left/right turn it (keyboard and d-pad aiming; the right stick and mouse still look), up/down walk. "none": the arrow keys walk along x/z. Input scripts turn it with "look:dx,dy" (degrees right and down). Pair it with camera3d "firstPerson" or "thirdPerson".',
      },
      turnSpeed: { type: "number", min: 0, default: 150, description: 'look "stick": degrees per second left/right turn it.' },
      pitchLimit: { type: "number", min: 0, default: 80, description: "How far up or down it can look, in degrees." },
      invertY: { type: "boolean", default: false, description: "Looking: moving the mouse or stick up looks down (flight-stick style)." },
      sensitivity: { type: "number", min: 0, default: 0.15, description: "Degrees the view turns per pixel the mouse moves (browser; input scripts give degrees)." },
    },
  },
  collectible: {
    description: "Removed when a player (platformer or topdown) touches it and adds to the score. Its body must be a sensor.",
    requires: ["transform", "body"],
    fields: {
      score: { type: "number", default: 1, description: "Points added when collected." },
    },
  },
  patrol: {
    description:
      "Moves a kinematic body back and forth between its start position and `distance` pixels along +axis. Use it for moving platforms (players standing on them are carried) and walking enemies.",
    requires: ["transform", "body"],
    fields: {
      axis: { type: "enum", values: ["x", "y", "z"], default: "x", description: "x = right and back, y = down and back (3D: up), z = toward the viewer and back (3D only)." },
      distance: { type: "number", min: 0, description: "Travel in pixels from the start position along +axis." },
      speed: { type: "number", min: 0, default: 80, description: "Speed in px/s." },
    },
  },
  chase: {
    description:
      'Hunts a target: once it sees it (within "sight" px, with nothing solid in between) it goes after it, around walls in a top-down world (gravity 0) or along the ground in a side view (it stops at ledges). When the target gets away it searches where it last saw it for "memory" seconds, then walks back home. When its target dies it gives up at once and goes home (and a respawned player has world.respawnGrace seconds, 1 by default, when hunters ignore it and enemies spare it). Fires "spot" and "giveup" events, for effects and tests. With a "patrol", it patrols until it spots something. Needs a dynamic or kinematic body. In 3D it walks the ground on x/z around what is in its way and turns to face where it goes; sight, lose and speed are then in metres and m/s (defaults 10 m and 3.5 m/s).',
    requires: ["transform", "body"],
    fields: {
      target: { type: "string", default: "player", description: 'Who it hunts: "player" (the first platformer, topdown or character) or an entity id.' },
      speed: { type: "number", min: 0, default: 120, description: "Speed in px/s while it hunts, searches and goes home." },
      sight: { type: "number", min: 0, default: 240, description: "How far it can spot the target from, in px." },
      lose: { type: "number", min: 0, default: 0, description: "Past this distance in px it loses the target. 0 = 1.5 × sight." },
      memory: { type: "number", min: 0, default: 2, description: "Seconds it searches where it last saw the target before it gives up." },
      seeThroughWalls: { type: "boolean", default: false, description: "Spots the target through walls too (a sense of smell, a radar)." },
      home: { type: "boolean", default: true, description: "Walks back to where it started after giving up. false = waits where it gave up." },
    },
  },
  hazard: {
    description:
      "Touching it kills a platformer, which respawns at its start position. Use for spikes, lava and enemies. Its body must be a sensor. For world.respawnGrace seconds after a respawn (1 by default) moving hazards (enemies) spare the player, which blinks; static ones (spikes, lava) still kill.",
    requires: ["transform", "body"],
    fields: {
      stompable: { type: "boolean", default: false, description: "Landing on it from above destroys it and bounces the player instead." },
      score: { type: "number", default: 0, description: "Points added when stomped." },
      damage: {
        type: "number",
        min: 0,
        default: 0,
        description: 'Health it takes from a player with a "health" component (with its invulnerable time between hits). 0 = kills outright, as for a player without health.',
      },
    },
  },
  health: {
    description:
      'Can be hurt and destroyed. Anything with "damage" that touches it (bullets, swords, enemies) takes health away, unless it is on the same team; at 0 it is "dead". Fires "hit" (amount, from, health left) and "dead". A player\'s health is on the default HUD (hearts, or a bar past 10) and comes back full when it respawns. Tests: "health.<id> >= 2", "alive.enemy == 0".',
    requires: ["transform"],
    fields: {
      max: { type: "number", min: 1, default: 3, description: "Full health, and what it starts with." },
      team: { type: "string", default: "", description: 'Its side: "player", "enemy", "ally", "base", anything. Damage never hurts its own team unless its "to" names it. "" = "player" for players, "enemy" for everything else.' },
      invulnerable: { type: "number", min: 0, default: 0, description: 'Seconds it can\'t be hurt after a hit (the blink after a player is struck). 0 = every hit counts. Players usually want 0.5 to 1.' },
      onZero: {
        type: "enum",
        values: ["", "remove", "respawn", "event"],
        default: "",
        description: 'What dead means: remove (gone), respawn (back where it started, full health; a player loses a life), event (stays at 0 and only fires "dead", for a script to decide). "" = respawn for players, remove for everything else.',
      },
      score: { type: "number", default: 0, description: "Points added when it dies (an enemy shot down)." },
      drop: { type: "string", default: "", description: 'A prefab spawned where it dies: a coin, a heart, a power-up. "" = nothing.' },
      lose: { type: "boolean", default: false, description: "The game is over when it dies: the base in tower defense, the one you escort." },
      hud: { type: "enum", values: ["auto", "hearts", "bar", "none"], default: "auto", description: "Players: how the default HUD shows it. auto = hearts up to 10, a bar above. A game's own drawUI replaces it." },
    },
  },
  damage: {
    description:
      'Hurts what it touches: a bullet, a sword, spikes, an enemy\'s body. Each new touch takes "amount" from the other\'s health (staying in contact hurts again once the target\'s invulnerable time is over). Teams keep friendly fire out: by default it hurts every team but its own (its own health\'s team, or for a projectile the shooter\'s); "to" lists the teams it hurts instead.',
    requires: ["transform", "body"],
    fields: {
      amount: { type: "number", min: 0, default: 1, description: "Health taken per hit." },
      to: { type: "strings", default: [], description: 'Teams it hurts, e.g. ["player"] for an enemy bullet, ["enemy"] for the player\'s. [] = every team but its own.' },
      knockback: { type: "number", min: 0, default: 0, description: "Speed (px/s, 3D m/s) the target is pushed away from it with, for a moment its controls can't override." },
      once: { type: "boolean", default: false, description: "Hurts each target once in its life (an explosion, a trap that springs), instead of again on every new touch." },
    },
  },
  projectile: {
    description:
      'Flies by itself: a bullet, an arrow, a fireball. A "shooter" spawns it pointed where it aims (it moves at "speed" along that line; a dynamic body arcs under gravity instead). It is removed after "life" seconds, when it leaves the world, or when it hits a solid (unless it bounces). With "damage" it hurts what it hits and is used up (unless it pierces). Use a sensor body.',
    requires: ["transform", "body"],
    fields: {
      speed: { type: "number", min: 0, default: 480, description: "px/s (3D: m/s; default there 20)." },
      life: { type: "number", min: 0, default: 2, description: "Seconds before it disappears." },
      pierce: { type: "number", min: 0, default: 0, description: "Targets it passes through before it is used up. 0 = stops at the first." },
      bounce: { type: "number", min: 0, default: 0, description: "Times it bounces off solids before it is removed." },
      homing: { type: "number", min: 0, default: 0, description: "Degrees per second it turns toward the nearest target it can hurt. 0 = flies straight." },
    },
  },
  shooter: {
    description:
      'Fires "projectile" prefabs. A player fires while its trigger is held; anything else fires on its own (when a target is within "range", if set). "aim": facing (the way it moves or last moved), pointer (the mouse or touch, when the game has one; facing otherwise), stick (the arrow keys held now, else facing), target (the nearest one it can hurt, or "target"), or a number: degrees clockwise from right (2D: -90 is up; 3D: a turn around y, 0 = -z). "pattern" fans or rings shots and spins them: bullet hell. In 3D (or 2D) "hitscan" fires an instant ray instead of a projectile. Fires "shoot".',
    requires: ["transform"],
    fields: {
      projectile: { type: "string", default: "", description: 'The prefab to fire, e.g. "bullet". It needs a "projectile" component (and "damage" to hurt).' },
      rate: { type: "number", min: 0.01, default: 4, description: "Shots per second while firing." },
      aim: { type: "string", default: "facing", description: 'facing, pointer, stick, target, or a number of degrees (see above), e.g. "aim": -90.' },
      trigger: { type: "enum", values: ["", "action", "jump", "always"], default: "", description: '"" = action for a player, always for anything else.' },
      target: { type: "string", default: "", description: 'aim target and range: an entity id or a team. "" = the nearest thing it can hurt.' },
      lead: {
        type: "enum",
        values: ["auto", "always", "never"],
        default: "auto",
        description:
          'aim "target" with projectiles: shoot where a moving target will be when the shot gets there, from its velocity and the projectile speed. auto = lead anything but a player (towers hit fast creeps; enemies still aim straight at the player, which is fair); always; never.',
      },
      range: { type: "number", min: 0, default: 0, description: "Only fires when its target is this close (towers, turrets, enemies that wait). 0 = any distance." },
      pattern: { type: "object", default: {}, description: '{ "count": shots per volley, "spread": degrees they fan over (360 = a ring), "spin": degrees per second the pattern turns }. E.g. { "count": 12, "spread": 360, "spin": 40 } spirals.' },
      offset: { type: "number", min: 0, default: 0, description: "How far ahead of its center shots appear. 0 = just outside its body." },
      delay: { type: "number", min: 0, default: 0, description: "Seconds before the first shot." },
      hitscan: { type: "boolean", default: false, description: 'An instant ray instead of a projectile (3D guns, lasers): hurts the first thing with health on the line, up to "distance".' },
      damage: { type: "number", min: 0, default: 1, description: "hitscan: health each shot takes." },
      distance: { type: "number", min: 0, default: 0, description: "hitscan: how far the ray reaches. 0 = 1000 px (100 m in 3D)." },
    },
  },
  melee: {
    description:
      'A short swing that hurts what is in front of it: a sword, a punch, a bite. A player swings when it presses its trigger; anything else when a target is in reach. A swing winds up, strikes for "active" seconds (a box of width × height, "reach" ahead of its center, hurts each target once) and recovers; it can\'t swing again until then. Fires "swing" when it strikes.',
    requires: ["transform"],
    fields: {
      damage: { type: "number", min: 0, default: 1, description: "Health each strike takes." },
      width: { type: "number", min: 0, default: 0, description: "Strike box size along its facing. 0 = 32 px (3D: 1 m)." },
      height: { type: "number", min: 0, default: 0, description: "Strike box size across. 0 = 32 px (3D: 1 m)." },
      reach: { type: "number", min: 0, default: 0, description: "From its center to the box's center. 0 = just outside its body." },
      windup: { type: "number", min: 0, default: 0.08, description: "Seconds between the press and the strike (anticipation)." },
      active: { type: "number", min: 0.01, default: 0.12, description: "Seconds the strike hurts." },
      recovery: { type: "number", min: 0, default: 0.2, description: "Seconds after, before it can swing again." },
      trigger: { type: "enum", values: ["", "action", "jump", "always"], default: "", description: '"" = action for a player; anything else swings when a target is in reach.' },
      knockback: { type: "number", min: 0, default: 0, description: "Speed the target is pushed away with." },
      to: { type: "strings", default: [], description: "Teams it hurts. [] = every team but its own." },
    },
  },
  spawner: {
    description:
      'Makes copies of a prefab over time: enemies from a cave, cars on a road, meteors. Every "every" seconds, up to "count" in all and "max" alive at once, at its position (or anywhere in "area" around it, by the world\'s seed). With "path", what it spawns walks that path (tower defense). Fires "spawn".',
    requires: ["transform"],
    fields: {
      prefab: { type: "string", description: 'The prefab to spawn, e.g. "slime".' },
      every: { type: "number", min: 0.01, default: 1, description: "Seconds between spawns." },
      count: { type: "number", min: 0, default: 0, description: "How many in all. 0 = no end." },
      max: { type: "number", min: 0, default: 0, description: "Most alive at once: it waits while there are this many. 0 = no limit." },
      delay: { type: "number", min: 0, default: 0, description: "Seconds before the first one." },
      area: { type: "object", default: {}, description: '{ "width", "height" } (3D: and "depth") around it to spawn anywhere in. {} = exactly at its center.' },
      path: { type: "path", default: "", description: 'What it spawns walks (it gets a "follow"): a track\'s id, or world points [[x, y], ...]. "" = none.' },
    },
  },
  item: {
    description:
      'Something the player picks up and carries: a key, a hammer, gold. Touching it removes it and adds "count" of "name" to world.items (no score, unlike collectible). Fires "pickup". Items carry over to the next scene; "goal.requires", "lock" and dialogue use them. Its body must be a sensor.',
    requires: ["transform", "body"],
    fields: {
      name: { type: "string", description: 'What it is, e.g. "key". Several entities can share a name: they add up.' },
      count: { type: "number", min: 1, default: 1, description: "How many it gives." },
    },
  },
  lock: {
    description:
      'A locked door or gate: a solid that opens (is removed) when a player carrying "count" of "needs" touches it. Fires "unlock"; without the item it fires "locked" once per touch, so the game can say so.',
    requires: ["transform", "body"],
    fields: {
      needs: { type: "string", description: 'The item that opens it, e.g. "key".' },
      count: { type: "number", min: 1, default: 1, description: "How many of it." },
      take: { type: "boolean", default: true, description: "Uses the item up. false = the item opens it and stays (a pass, a lantern)." },
    },
  },
  dialogue: {
    description:
      'Someone (or a sign) the player talks to: within "range", the player presses action. Lines show one by one (action or jump goes on); a line can offer choices (up/down pick, action takes) and set flags, give or take items, and jump to another line. The player can\'t move while talking. "when"/"has" pick a dialogue by the story so far; a list of dialogues uses the first that holds, so an NPC says new things as the story moves on. Fires talk, say, choose and endtalk; scripts read world.talking. The engine draws a box unless the game has its own drawUI.',
    requires: ["transform"],
    fields: {
      lines: { type: "list", description: 'The lines, in order: [{ "speaker": "Smith", "text": "The bridge is out." }, ...]. Run `ludra components dialogue` for every field of a line.' },
      range: { type: "number", min: 0, default: 0, description: "How near (gap between the two bodies) the player must be to talk. 0 = 48 px in 2D, 1.5 m in 3D." },
      when: { type: "object", default: {}, description: 'Flags that must hold for this dialogue, e.g. { "quest": "done" }. false also matches a flag never set.' },
      has: { type: "object", default: {}, description: 'Items the player must have for this dialogue, e.g. { "hammer": 1 }.' },
    },
  },
  goal: {
    description: "Touching it completes the level: the `won` flag is set and the simulation stops. Its body must be a sensor.",
    requires: ["transform", "body"],
    fields: {
      requireScore: { type: "number", min: 0, default: 0, description: "Score needed before the goal accepts the player." },
      requires: {
        type: "object",
        default: {},
        description: 'Items the player must carry before the goal accepts it, e.g. { "key": 1 } (see the "item" component). They are not used up.',
      },
      next: {
        type: "string",
        default: "",
        description: 'Scene to play after this one is won, e.g. "scenes/level-2.scene.json". The browser moves on and keeps score, deaths and lives; each scene is tested on its own.',
      },
    },
  },
  joint: {
    description:
      'Rapier only. Connects this body to another (`to`) or to a point in the world: a hinge (revolute), a slider (prismatic), a weld (fixed), a rope or a spring. Chains, bridges, pendulums, wheels, doors, cranes. Positions are offsets from each body\'s center in px. Give a list of joints for several connections: "joint": [{ ... }, { ... }].',
    requires: ["transform", "body"],
    fields: {
      type: {
        type: "enum",
        values: ["revolute", "prismatic", "fixed", "rope", "spring", "spherical"],
        default: "revolute",
        description: "revolute = hinge, prismatic = slides along axis, fixed = welded, rope = at most length apart, spring = pulled toward length, spherical = a ball joint that turns any way (3D only: ragdolls, chains, wrecking balls).",
      },
      to: { type: "string", default: "", description: "Id of the other body. Empty: a fixed point in the world." },
      anchor: {
        type: "object",
        default: { x: 0, y: 0 },
        description: "Where the joint sits on this body: { x, y } offset from its center. A hinge, slider or weld joins the other body (or the world) right at that point: a pendulum hinged 200 px to its left is { \"x\": -200, \"y\": 0 }.",
      },
      toAnchor: {
        type: "object",
        default: { x: 0, y: 0 },
        description: "rope and spring: where the other end is, as an offset from the other body's center, or with no `to` from this body's starting center (a rope hanging from 100 px above is { \"x\": 0, \"y\": -100 }).",
      },
      length: { type: "number", min: 0, default: 0, description: "rope: longest it stretches; spring: length it pulls toward. 0 = the distance at the start." },
      stiffness: { type: "number", min: 0, default: 1000, description: "spring: how hard it pulls." },
      damping: { type: "number", min: 0, default: 20, description: "spring: how quickly it stops bouncing." },
      axis: {
        type: "axis",
        default: 0,
        description: 'prismatic: the direction it slides, in degrees clockwise from right. 3D: a { "x", "y", "z" } vector, the hinge axis of a revolute joint (default { "z": 1 }: it swings in the screen plane) or the slide direction of a prismatic one (default { "x": 1 }).',
      },
      min: { type: "number", default: 0, description: "Limit: revolute angle in degrees, prismatic position in px. Used when min < max." },
      max: { type: "number", default: 0, description: "Upper limit (see min)." },
      motorSpeed: { type: "number", default: 0, description: "revolute: degrees per second clockwise; prismatic: px per second. Needs motorForce." },
      motorForce: { type: "number", min: 0, default: 0, description: "How strong the motor is. 0 = no motor." },
      collide: { type: "boolean", default: false, description: "Whether the two connected bodies still collide with each other." },
    },
  },
  checkpoint: {
    description:
      "When a player touches it, that player respawns here after dying (standing on the checkpoint's bottom edge). Fires a checkpoint event once. In the browser, reaching it also saves the player's progress, and Continue starts there. Its body must be a sensor.",
    requires: ["transform", "body"],
    fields: {},
  },
  emitter: {
    description: "Continuously emits visual particles from the entity (torches, sparkles, smoke). It does not affect gameplay.",
    requires: ["transform"],
    fields: {
      rate: { type: "number", min: 0, default: 10, description: "Particles per second." },
      ...Object.fromEntries(Object.entries(PARTICLE_FIELDS).filter(([field]) => field !== "count")),
    },
  },
  script: {
    description:
      "Custom behavior written in TypeScript or JavaScript: a file that default-exports hooks (start, update, touch). Use it for anything the built-in components don't do: chasing, doors and keys, timers, shooting, boss phases. Run `ludra components script` for the API.",
    requires: ["transform"],
    fields: {
      src: { type: "string", description: 'Script path relative to the project, e.g. "scripts/chase.ts".' },
      params: { type: "object", default: {}, description: "Values passed to the script as ctx.params, so one script can serve many entities." },
    },
  },
  camera: {
    description: "The browser camera follows this entity. Without it, the camera follows the first platformer.",
    requires: ["transform"],
    fields: {
      zoom: { type: "number", min: 0.1, default: 1, description: "Camera zoom factor." },
    },
  },
  cameraZone: {
    description:
      "An area that takes over the camera while the followed entity is inside it: \"room\" keeps the view inside the area (Metroid-style rooms, an arena that locks), \"fixed\" holds the view on the area's center (a vista, a boss fight), and \"zoom\" changes the zoom. Entering and leaving blend smoothly. Presentation only: it never changes the game.",
    requires: ["transform"],
    fields: {
      width: { type: "number", min: 1, description: "Area width in px, centered on the transform." },
      height: { type: "number", min: 1, description: "Area height in px, centered on the transform." },
      mode: { type: "enum", values: ["room", "fixed"], default: "room", description: "room = the view stays inside the area and still follows; fixed = the view holds the area's center." },
      zoom: { type: "number", min: 0, default: 0, description: "Zoom while inside. 0 = keep the camera's zoom. Below 1 shows more (a wide vista), above 1 closes in." },
      blend: { type: "number", min: 0, default: 0.5, description: "Seconds to ease the camera in and out of the zone." },
      priority: { type: "number", default: 0, description: "When zones overlap, the highest priority wins (then the last one listed)." },
    },
  },
  mesh: {
    description:
      '3D: how the entity looks, drawn by Three.js with physically based materials. With "shape": "auto" it takes the shape and size of its body. Presentation only: it never changes the game.',
    requires: ["transform"],
    fields: {
      shape: {
        type: "enum",
        values: ["auto", "box", "sphere", "capsule", "cylinder", "cone", "plane", "torus"],
        default: "auto",
        description: "auto = the body's shape and size (a 1 m box without a body). plane lies flat, facing up. torus is a ring (width = outer diameter, height = tube thickness).",
      },
      width: { type: "number", min: 0, default: 0, description: "Size in metres. 0 = the body's width." },
      height: { type: "number", min: 0, default: 0, description: "0 = the body's height." },
      depth: { type: "number", min: 0, default: 0, description: "0 = the body's depth (or width)." },
      color: { type: "string", default: "#c8ccd6", description: "Base color, any CSS color." },
      metalness: { type: "number", min: 0, default: 0, description: "0 = plastic, wood, stone; 1 = metal." },
      roughness: { type: "number", min: 0, default: 0.6, description: "0 = mirror-smooth, 1 = chalk." },
      emissive: { type: "string", default: "#000000", description: "Light the surface gives off itself (lamps, lava, magic): a CSS color." },
      emissiveIntensity: { type: "number", min: 0, default: 1, description: "Strength of emissive." },
      opacity: { type: "number", min: 0, default: 1, description: "0 = invisible, 1 = solid. Below 1 it is drawn see-through (glass, water, ghosts)." },
      texture: { type: "string", default: "", description: 'An image on the surface, e.g. "assets/stone.png".' },
      textureScale: { type: "number", min: 0, default: 0, description: "Metres one copy of the texture covers, so it tiles instead of stretching. 0 = stretch once over each face." },
      flatShading: { type: "boolean", default: false, description: "Faceted, low-poly look." },
      wireframe: { type: "boolean", default: false, description: "Only the edges." },
      castShadow: { type: "boolean", default: true, description: "Throws a shadow from shadow-casting lights." },
      receiveShadow: { type: "boolean", default: true, description: "Shows shadows falling on it." },
      visible: { type: "boolean", default: true, description: "false hides it (an invisible wall, a trigger)." },
      model: {
        type: "string",
        default: "",
        description:
          'A glTF model drawn instead of the shape, e.g. "assets/knight.glb" (.glb or .gltf, from anywhere: made in code, generated, downloaded). It keeps its own materials, so color, texture and the other surface fields are ignored. `ludra inspect` shows its size, bones and animations.',
      },
      fit: {
        type: "enum",
        values: ["height", "box", "none"],
        default: "height",
        description: "model: height = scaled evenly to the mesh's (or body's) height, centred on it with its lowest point at the bottom; box = stretched to width, height and depth; none = its own size in metres.",
      },
      scale: { type: "number", min: 0, default: 1, description: "model: extra scale on top of fit." },
      offset: { type: "object", default: { x: 0, y: 0, z: 0 }, description: "model: moves it inside the entity, { x, y, z } in metres, after fitting." },
      turn: {
        type: "object",
        default: { x: 0, y: 0, z: 0 },
        description: "model: turns it inside the entity, { x, y, z } in degrees. Ludra characters face -z; most glTF characters face +z, so they need { \"y\": 180 }.",
      },
      animation: { type: "string", default: "", description: 'model: a clip that always plays, looping (a windmill\'s "Spin"). A script\'s self.state.animation, when it is a clip name, plays instead.' },
      animations: {
        type: "object",
        default: {},
        description:
          'model: the clip for each movement state, picked automatically: { "idle": "Idle", "walk": "Walk", "run": "Run", "jump": "Jump", "fall": "Fall" }. Any can be left out. Clips blend over `fade`.',
      },
      fade: { type: "number", min: 0, default: 0.2, description: "model: seconds a clip blends into the next one." },
      animationSpeed: { type: "number", min: 0, default: 1, description: "model: playback speed of every clip, 1 = as authored." },
    },
  },
  light: {
    description:
      "3D: a light. directional = sunlight from the entity toward target, with crisp shadows; point = a bulb or torch shining all around; spot = a cone toward target; ambient = flat fill everywhere; hemisphere = sky color from above and groundColor from below (soft outdoor fill). Presentation only.",
    requires: ["transform"],
    fields: {
      type: { type: "enum", values: ["directional", "point", "spot", "ambient", "hemisphere"], default: "directional", description: "What kind of light." },
      color: { type: "string", default: "#ffffff", description: "Light color." },
      intensity: { type: "number", min: 0, default: 1, description: "Brightness. Sun 2-4, fill 0.3-1, torches 5-30 (point and spot fall off with distance)." },
      groundColor: { type: "string", default: "#444444", description: "hemisphere: the color from below." },
      target: { type: "object", default: { x: 0, y: 0, z: 0 }, description: "directional and spot: the point it shines toward, { x, y, z } in metres." },
      distance: { type: "number", min: 0, default: 0, description: "point and spot: how far it reaches, in metres. 0 = no limit." },
      angle: { type: "number", min: 0, default: 30, description: "spot: half the cone's opening, in degrees." },
      penumbra: { type: "number", min: 0, default: 0.3, description: "spot: how soft the cone's edge is, 0..1." },
      castShadow: { type: "boolean", default: true, description: "Throws shadows (directional, point and spot). Shadows cost time: a sun and a few key lights." },
      shadowSize: { type: "number", min: 1, default: 40, description: "directional: the size in metres of the area its shadows cover, centred on the camera's target." },
    },
  },
  camera3d: {
    description:
      '3D: the camera. follow = behind and above the target (the player by default), never turning with it; orbit = circling the target; firstPerson = from the target\'s eyes, looking where it faces; fixed = from this entity\'s position toward lookAt. Without one, a follow camera watches the first character. Presentation only.',
    requires: ["transform"],
    fields: {
      mode: {
        type: "enum",
        values: ["follow", "orbit", "firstPerson", "thirdPerson", "fixed"],
        default: "follow",
        description: "How it moves. thirdPerson: behind the target where it faces and looks (a character with look, a flyer, a car), distance behind and height above, pulled in front of walls so they never hide the player.",
      },
      target: { type: "string", default: "", description: "Id of the entity to watch. Empty = the first character." },
      fov: { type: "number", min: 1, default: 55, description: "Vertical field of view in degrees. 35 = telephoto, 75 = wide." },
      distance: { type: "number", min: 0, default: 9, description: "follow and orbit: how far from the target, in metres." },
      height: { type: "number", default: 4, description: "follow and orbit: how far above the target, in metres." },
      yaw: { type: "number", default: 0, description: "follow and orbit: the direction it looks from, in degrees around y. 0 = from +z (behind the player walking away); 90 = from +x." },
      orbitSpeed: { type: "number", default: 20, description: "orbit: degrees per second it circles." },
      lookAt: { type: "object", default: { x: 0, y: 0, z: 0 }, description: "fixed: the point it looks at, { x, y, z }." },
      smoothing: { type: "number", min: 0, default: 0.12, description: "Seconds the camera takes to catch up (a gentle lag). 0 = locked to the target." },
    },
  },
  tilemap: {
    description:
      'A grid level written as rows of characters, one per cell. Each character is looked up in the legend: a tile ({ "image", "color", "solid", "sensor", "layer", "components", "merge" }) or a prefab name to place in that cell. " " and "." are empty. Neighboring tiles of the same character merge into one body, so a 200-cell wall is one collider. The tilemap\'s transform is its top-left corner. It becomes ordinary entities named <id>-<row>-<col>, so tests, play --watch and scripts can use them.',
    requires: ["transform"],
    fields: {
      tileSize: { type: "number", min: 1, default: 40, description: "Cell size in px." },
      rows: { type: "strings", description: 'One string per row, one character per cell, e.g. ["#..c..#", "#######"].' },
      legend: {
        type: "object",
        description:
          'What each character is: { "#": { "image": "assets/brick.svg" }, "^": { "image": "assets/spikes.svg", "sensor": true, "components": { "hazard": {} } }, "c": "coin" } (a prefab).',
      },
    },
  },
  tween: {
    description:
      'Animates a value over time with easing: a door that slides open, a platform that glides and pauses, a coin that bobs, a sign that fades in. x/y move a kinematic or dynamic body by velocity, so riders are carried like on a patrol. Runs in the simulation (deterministic, testable). Give a list for several: "tween": [{ ... }, { ... }]. Scripts start tweens with self.tween({ ... }).',
    requires: ["transform"],
    fields: {
      property: {
        type: "enum",
        values: ["x", "y", "z", "rotation", "rotationX", "rotationY", "scale", "opacity"],
        default: "y",
        description: "What to animate. z, rotationX and rotationY are 3D. scale and opacity need a sprite.",
      },
      to: { type: "number", default: 0, description: "Target value. Ignored when by is set." },
      by: { type: "number", default: 0, description: "Change relative to the start value (e.g. -120 = up 120 px). Used when not 0." },
      duration: { type: "number", min: 0.01, description: "Seconds for one pass." },
      delay: { type: "number", min: 0, default: 0, description: "Seconds to wait first (and between passes when it repeats)." },
      ease: {
        type: "enum",
        values: ["linear", "sineInOut", "quadIn", "quadOut", "quadInOut", "cubicInOut", "backOut", "elasticOut", "bounceOut"],
        default: "sineInOut",
        description: "The curve: sineInOut glides, quadOut/backOut snap into place, elasticOut and bounceOut wobble and land.",
      },
      repeat: { type: "enum", values: ["once", "loop", "pingpong"], default: "once", description: "once, loop (jump back and go again) or pingpong (there and back forever)." },
      on: { type: "string", default: "", description: 'Start when this event fires (a built-in one like "checkpoint", or a name a script emits). Empty = start with the scene.' },
    },
  },
  ...MOTION_COMPONENTS,
  // Grid components (v1.0 part B), explained in grid.ts.
  gridMove: {
    description:
      'Moves one cell at a time on the scene\'s grid ("grid": { "cell": 40 }; 40 px cells from the top-left if the scene has none). It snaps to the cell its transform is in, and its picture glides from cell to cell. player: the arrow keys (stick, touch) move it a cell per press, repeating while held. Walls are static solid bodies (tilemap tiles), and solid gridMove things. push + pushable is sokoban; slide is ice (it keeps going until something stops it). ai moves it on its own: every `every` seconds, or after each player move when the scene has "turns". attack makes a bump a strike (roguelikes). Events: move, push, bump (other: what it walked into), undo, turn. Give it a sprite, not a body. world.grid has match and fall helpers for match-3 and falling blocks; `ludra solve` solves push and slide puzzles exactly.',
    requires: ["transform"],
    fields: {
      player: { type: "boolean", default: false, description: "The arrow keys (stick, touch, input scripts) move it." },
      push: { type: "boolean", default: false, description: "Walking into a pushable thing pushes it a cell, when the cell beyond is free." },
      pushable: { type: "boolean", default: false, description: "Something with push can push it (a crate). gridTarget cells want these." },
      slide: { type: "boolean", default: false, description: "Ice: once moving it keeps going until a wall or a solid thing stops it." },
      solid: { type: "boolean", default: true, description: "Nothing else moves into its cell. False: things pass over it (a key, a coin)." },
      speed: { type: "number", min: 0, default: 12, description: "Cells per second its picture glides; the move itself is at once. 0 = it jumps." },
      repeat: { type: "number", min: 0, default: 0.2, description: "player: seconds a key is held before it repeats (then one cell each time it arrives). 0 = one cell per press." },
      ai: { type: "enum", values: ["none", "chase", "flee", "wander"], default: "none", description: 'chase walks the shortest way to the player and "bump"s it when next to it; flee steps away; wander steps anywhere free (seeded).' },
      every: { type: "number", min: 0.02, default: 0.5, description: "ai without turns: seconds between steps." },
      kind: { type: "string", default: "", description: 'What it is for matching and falling ("red", "gem-3"): world.grid.matches() groups the same kind; world.grid.fall() drops things with a kind.' },
      attack: {
        type: "number",
        min: 0,
        default: 0,
        description:
          'Roguelike melee: bumping a solid thing that has "health" on another team strikes it for this much damage (a "hit", "dead" at 0). A strike by the player ends its turn (scene "turns") without counting as a move; an ai "chase" mover strikes the player when next to it. 0 = a bump does nothing but fire "bump" (a script can see it in ctx.events).',
      },
    },
  },
  gridTarget: {
    description: "A cell that wants something pushable on it (sokoban's goal squares). When every gridTarget holds a pushable gridMove, the level is won. Usually a sensor-free sprite under the crates.",
    requires: ["transform"],
    fields: {},
  },
  // Pointer components (v1.0 part B), explained in ui.ts.
  clickable: {
    description:
      'The pointer (mouse, touch, pen) can work it. Pressing and letting go on it fires "click" (and its script\'s click hook); the pointer coming over it fires "hover". With drag it follows the pointer ("drag", then "drop" with what it was let go on); with select a click selects it and a box drawn on empty ground selects every one inside (world.selected, "select"); a click on the ground with something selected fires "command" (move there). Tests: "click:x,y", "drag:x1,y1>x2,y2:0.3s".',
    requires: ["transform"],
    fields: {
      drag: { type: "boolean", default: false, description: "The pointer can drag it." },
      return: { type: "boolean", default: false, description: "Dropped where nothing takes it (no pile or slot), it goes back to where the drag began." },
      snap: { type: "number", min: 0, default: 0, description: "Dropped, it lands on the nearest multiple of this many px (a board's cell). 0 = where it was let go." },
      select: { type: "boolean", default: false, description: "A click or a selection box selects it (strategy games): world.selected." },
      enabled: { type: "boolean", default: true, description: "False: it ignores the pointer for now. Scripts change it: self.clickable.enabled = false." },
    },
  },
  ui: {
    description:
      'A screen-space element, laid out on the screen by an anchor (it stays put when the camera moves): "button" (clickable: fires "click", its script\'s click hook, emit and goto), "panel" (a background), "text", "bar" (a meter: value / max), "slot" (a place to drop dragged things). Text fills {score}, {lives}, {deaths}, {time}, {items.<name>}, {flags.<name>}, {state.<key>} (its own state), {selected}, {pile.<name>}. The engine draws it in a calm default look; a script with draw or drawUI on the same entity draws it instead. Tests: "click:screen:x,y".',
    fields: {
      type: { type: "enum", values: ["button", "panel", "text", "bar", "slot"], default: "button", description: "What it is." },
      anchor: {
        type: "enum",
        values: ["top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right"],
        default: "top-left",
        description: 'The corner, edge or middle of the screen it hangs from; that same point of the element sits there, moved by x, y. "bottom-right" with x -16, y -16 is 16 px in from that corner.',
      },
      x: { type: "number", default: 0, description: "Offset from the anchor, screen px (+ right)." },
      y: { type: "number", default: 0, description: "Offset from the anchor, screen px (+ down)." },
      width: { type: "number", min: 1, default: 160, description: "Width in screen px." },
      height: { type: "number", min: 1, default: 48, description: "Height in screen px." },
      text: { type: "string", default: "", description: 'What it says, with {placeholders}: "Score {score}", "Gold {items.gold}".' },
      value: { type: "string", default: "", description: 'bar: what it measures: "score", "lives", "time", "items.<name>", "flags.<name>", "state.<key>" or "pile.<name>".' },
      max: { type: "number", min: 0, default: 1, description: "bar: the value that fills it." },
      color: { type: "string", default: "", description: "Text color (a bar's fill). Empty = the engine's." },
      background: { type: "string", default: "", description: "Fill color behind it. Empty = the engine's." },
      size: { type: "number", min: 1, default: 20, description: "Text size in px." },
      emit: { type: "string", default: "", description: 'button: an event fired when clicked ("deal", "endTurn"): tests count it, effects and scripts react.' },
      goto: { type: "string", default: "", description: 'button: a scene to go to when clicked ("scenes/level-1.scene.json"), like world.goto.' },
      enabled: { type: "boolean", default: true, description: "button: false greys it out and it can't be clicked. Scripts set self.ui.enabled." },
      visible: { type: "boolean", default: true, description: "False hides it (and the pointer goes through)." },
      layer: { type: "number", default: 0, description: "Higher draws on top and takes the pointer first." },
      image: { type: "string", default: "", description: "A picture drawn to fill it (an icon, a portrait)." },
    },
  },
  card: {
    description:
      'A playing card in the world: a face and a back, face up or down. Cards live in piles (world.deck("draw"), the pile component): a pile lays its cards out and turns them; world.deck(name).shuffle() / .draw("hand", 5) / .put(card) move them, with the world\'s seeded random, so a game deals the same way every run. Add clickable { "drag": true } to let the player drag a card onto a pile that takes it ("deal"). Assertions: "pile.hand == 5".',
    requires: ["transform"],
    fields: {
      face: { type: "string", description: 'What the face shows: text ("A♠", "7", "Fireball") or an image path.' },
      back: { type: "string", default: "#2d4a8a", description: "The back: a CSS color or an image path." },
      up: { type: "boolean", default: true, description: "Face up. A pile with up: \"up\" or \"down\" turns its cards." },
      suit: { type: "string", default: "", description: 'For rules: "hearts", "♠"... (♥ ♦ hearts diamonds draw red).' },
      rank: { type: "number", default: 0, description: "For rules: 1 to 13, a cost, a power." },
      pile: { type: "string", default: "", description: "The pile it starts in, bottom first in scene order." },
      width: { type: "number", min: 1, default: 70, description: "Size in px." },
      height: { type: "number", min: 1, default: 100, description: "Size in px." },
    },
  },
  pile: {
    description:
      "Where a pile of cards lies: the bottom card at this entity's transform, each next one dx, dy further (0, 0 is a stack; 24, 0 a hand fanned out). It can turn its cards face up or down, take cards dropped on it, and shuffle at the start (seeded).",
    requires: ["transform"],
    fields: {
      name: { type: "string", description: 'Its name: cards with card.pile of this name start here; world.deck("<name>").' },
      dx: { type: "number", default: 0, description: "Each card this many px right of the one below." },
      dy: { type: "number", default: 0, description: "Each card this many px below the one below it." },
      up: { type: "enum", values: ["keep", "up", "down"], default: "keep", description: "Turns its cards face up or down, or leaves them." },
      drop: { type: "boolean", default: true, description: "A dragged card dropped on it goes into it." },
      shuffle: { type: "boolean", default: false, description: "Shuffled when the scene starts (with the world's seed)." },
      max: { type: "number", min: 0, default: 0, description: "Most cards it takes by drop; 0 = any number." },
    },
  },
};

export interface Transform {
  x: number;
  y: number;
  /** 3D only; 0 in 2D. */
  z: number;
  /** 2D: degrees clockwise (only rapier physics rotates bodies). 3D: degrees around z (roll). */
  rotation: number;
  /** 3D only: degrees around x (tilt) and y (turn). Applied y, then x, then z. */
  rotationX: number;
  rotationY: number;
}

export interface Body {
  type: "static" | "dynamic" | "kinematic";
  width: number;
  height: number;
  sensor: boolean;
  gravityScale: number;
  bounce: number;
  vx: number;
  vy: number;
  vz: number;
  /** 3D: size along z; 0 = the same as width. */
  depth: number;
  shape: "box" | "circle" | "capsule" | "polygon" | "polyline" | "sphere" | "cylinder" | "convex" | "mesh";
  points: number[][];
  triangles: number[][];
  model: string;
  friction: number;
  density: number;
  fixedRotation: boolean;
  bullet: boolean;
}

export interface Sprite {
  shape: "rect" | "circle";
  color: string;
  image: string;
  frameWidth: number;
  frameHeight: number;
  idle: string;
  run: string;
  jump: string;
  fall: string;
  fps: number;
  flip: boolean;
  tile: boolean;
  variants: string[];
  width: number;
  height: number;
  layer: number;
  scale: number;
  opacity: number;
}

export interface ParticleSpec {
  count: number;
  color: string;
  speed: number;
  direction: number;
  spread: number;
  life: number;
  size: number;
  gravity: number;
}

export interface Emitter extends Omit<ParticleSpec, "count"> {
  rate: number;
}

export interface ScriptComponent {
  src: string;
  params: Record<string, unknown>;
}

export interface Platformer {
  speed: number;
  jumpSpeed: number;
  coyoteTime: number;
  jumpBuffer: number;
  variableJump: boolean;
  maxSlope: number;
  stepHeight: number;
  push: number;
  weight: number;
}

export interface Topdown {
  speed: number;
  directions: "8" | "4" | "x" | "y";
  clampToWorld: boolean;
}

export interface Chase {
  target: string;
  speed: number;
  sight: number;
  lose: number;
  memory: number;
  seeThroughWalls: boolean;
  home: boolean;
}

export interface Collectible {
  score: number;
}

export interface Mesh {
  shape: "auto" | "box" | "sphere" | "capsule" | "cylinder" | "cone" | "plane" | "torus";
  width: number;
  height: number;
  depth: number;
  color: string;
  metalness: number;
  roughness: number;
  emissive: string;
  emissiveIntensity: number;
  opacity: number;
  texture: string;
  textureScale: number;
  flatShading: boolean;
  wireframe: boolean;
  castShadow: boolean;
  receiveShadow: boolean;
  visible: boolean;
  model: string;
  fit: "height" | "box" | "none";
  scale: number;
  offset: { x?: number; y?: number; z?: number };
  turn: { x?: number; y?: number; z?: number };
  animation: string;
  animations: Partial<Record<AnimationState, string>>;
  fade: number;
  animationSpeed: number;
}

/** Movement states a model's `animations` map to clips. */
export const ANIMATION_STATES = ["idle", "walk", "run", "jump", "fall"] as const;
export type AnimationState = (typeof ANIMATION_STATES)[number];

export interface Light {
  type: "directional" | "point" | "spot" | "ambient" | "hemisphere";
  color: string;
  intensity: number;
  groundColor: string;
  target: { x?: number; y?: number; z?: number };
  distance: number;
  angle: number;
  penumbra: number;
  castShadow: boolean;
  shadowSize: number;
}

export interface Camera3D {
  mode: "follow" | "orbit" | "firstPerson" | "thirdPerson" | "fixed";
  /** thirdPerson: where the simulation placed it this frame (walls pull it in). */
  pose?: import("./motion3d.ts").CameraPose;
  target: string;
  fov: number;
  distance: number;
  height: number;
  yaw: number;
  orbitSpeed: number;
  lookAt: { x?: number; y?: number; z?: number };
  smoothing: number;
}

export interface Character {
  speed: number;
  jumpSpeed: number;
  coyoteTime: number;
  jumpBuffer: number;
  variableJump: boolean;
  maxSlope: number;
  stepHeight: number;
  push: number;
  weight: number;
  faceMovement: boolean;
  look: "none" | "pointer" | "stick";
  turnSpeed: number;
  pitchLimit: number;
  invertY: boolean;
  sensitivity: number;
}

export interface Patrol {
  axis: "x" | "y" | "z";
  distance: number;
  speed: number;
}

export interface Hazard {
  stompable: boolean;
  score: number;
  /** Health taken from a player with `health`; 0 = kills outright. */
  damage: number;
}

export interface Joint {
  type: "revolute" | "prismatic" | "fixed" | "rope" | "spring" | "spherical";
  to: string;
  /** 3D anchors also have z. */
  anchor: { x: number; y: number; z?: number };
  toAnchor: { x: number; y: number; z?: number };
  length: number;
  stiffness: number;
  damping: number;
  /** 2D: degrees. 3D: a direction vector. */
  axis: number | { x?: number; y?: number; z?: number };
  min: number;
  max: number;
  motorSpeed: number;
  motorForce: number;
  collide: boolean;
}

export interface Goal {
  requireScore: number;
  next: string;
  requires: Record<string, number>;
}

export interface Item {
  name: string;
  count: number;
}

export interface Lock {
  needs: string;
  count: number;
  take: boolean;
}

export interface Camera {
  zoom: number;
}

export function isComponentName(name: string): name is ComponentName {
  return (COMPONENT_NAMES as readonly string[]).includes(name);
}

/** Fills in defaults for a component that has already passed validation. */
export function resolveComponent<T>(name: ComponentName, raw: Record<string, unknown>): T {
  return resolveFields<T>(COMPONENTS[name].fields, raw);
}

export function resolveFields<T>(fields: Record<string, FieldSpec>, raw: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [field, spec] of Object.entries(fields)) {
    out[field] = raw[field] ?? spec.default;
  }
  return out as T;
}

const FRAMES_PATTERN = /^\d+(-\d+)?(,\d+(-\d+)?)*$/;

export function isFrameList(text: string): boolean {
  return text === "" || FRAMES_PATTERN.test(text.replaceAll(" ", ""));
}

/** Expands "0,2-4" to [0, 2, 3, 4]. Assumes `isFrameList(text)`. */
export function parseFrames(text: string): number[] {
  if (text.trim() === "") return [];
  return text
    .replaceAll(" ", "")
    .split(",")
    .flatMap((part) => {
      const [start = 0, end = start] = part.split("-").map(Number);
      const step = end >= start ? 1 : -1;
      return Array.from({ length: Math.abs(end - start) + 1 }, (_, i) => start + i * step);
    });
}
