import { parseDuration, secondsToFrames } from "./time.ts";
import { ACTIONS, type Action } from "./types.ts";

export class InputScriptError extends Error {}

/**
 * Where the pointer (mouse, touch or pen) is on one frame, as a host hands it to `World.step`.
 * Give world coordinates (`x`, `y`), screen coordinates (`sx`, `sy`: canvas px, for `ui`), or both:
 * the world works out the one left out from its camera. The browser gives both, as it drew them.
 */
export interface PointerInput {
  x?: number;
  y?: number;
  sx?: number;
  sy?: number;
  down: boolean;
}

/** One frame's input: the actions held, and the pointer when it is given (it stays where it was otherwise). */
export type FrameInput = ReadonlySet<Action> & { readonly pointer?: PointerInput; readonly look?: LookInput };

/** How far the view turns on one frame, in degrees (mouse look, the right stick): `look:dx,dy` in input scripts. */
export interface LookInput {
  dx: number;
  dy: number;
}

/** The look a frame's input carries, if any. */
export function lookOf(input: ReadonlySet<Action>): LookInput | undefined {
  return (input as FrameInput).look;
}

/** An input set with the pointer and/or look on it. A new set: `actions` is left as it was. */
export function withInput(actions: Iterable<Action>, extra: { pointer?: PointerInput; look?: LookInput }): FrameInput {
  const set = new Set(actions) as Set<Action> & { pointer?: PointerInput; look?: LookInput };
  if (extra.pointer) set.pointer = extra.pointer;
  if (extra.look) set.look = extra.look;
  return set;
}

/** The pointer a frame's input carries, if any. */
export function pointerOf(input: ReadonlySet<Action>): PointerInput | undefined {
  return (input as FrameInput).pointer;
}

/** An input set with the pointer on it. A new set: `actions` is left as it was. */
export function withPointer(actions: Iterable<Action>, pointer: PointerInput | undefined): FrameInput {
  const set = new Set(actions) as Set<Action> & { pointer?: PointerInput };
  if (pointer) set.pointer = pointer;
  return set;
}

export const POINTER_VERBS = ["click", "press", "move", "release", "drag"] as const;
export type PointerVerb = (typeof POINTER_VERBS)[number];

/** A pointer position in a script: world coordinates, screen ones (`screen:`), or both (`x,y@sx,sy`). */
interface Point {
  x?: number;
  y?: number;
  sx?: number;
  sy?: number;
}

interface PointerStep {
  verb: PointerVerb;
  at?: Point;
  /** drag: where it ends. */
  to?: Point;
  /** click and drag: frames the button is held / the drag moves. */
  hold: number;
}

export interface InputSegment {
  actions: ReadonlySet<Action>;
  frames: number;
  pointer?: PointerStep;
  /** Degrees turned over the whole segment. */
  look?: LookInput;
}

/** A tap without a duration holds the action for 0.1s. */
const TAP_FRAMES = 6;
/** A drag without a duration moves for 0.3s. */
const DRAG_FRAMES = 18;
const NOTHING: ReadonlySet<Action> = new Set();

const POINTER_HELP = 'Pointer inputs: "click:x,y", "press:x,y", "move:x,y", "release", "drag:x1,y1>x2,y2:0.3s" (world px; "click:screen:x,y" for screen px, as ui is laid out).';

/**
 * Scripted input for headless runs, e.g. `"right:1s, jump:0.4s, wait:0.5s, left+jump:0.3s"`.
 *
 * Segments run back to back. A jump only triggers when it is newly pressed,
 * so two consecutive jump segments need a `wait` between them.
 *
 * The pointer too: `click:x,y` (down one frame, then up), `press:x,y` (down, and it stays down),
 * `move:x,y`, `release`, `drag:x1,y1>x2,y2:0.3s`, in world px, or `screen:` px for `ui`
 * (`click:screen:480,500`). Held actions go in front: `right+move:200,100:1s`. The pointer stays
 * where the last pointer input left it, so `press:..., wait:1s, release` holds it down for a second.
 */
export class InputScript {
  readonly segments: readonly InputSegment[];
  readonly totalFrames: number;
  /** True when any segment uses the pointer. */
  readonly usesPointer: boolean;
  private readonly starts: number[];
  /** The pointer as each segment begins (undefined before the first pointer input). */
  private readonly pointers: (PointerInput | undefined)[];

  constructor(segments: readonly InputSegment[]) {
    this.segments = segments;
    this.starts = [];
    this.pointers = [];
    let frame = 0;
    let pointer: PointerInput | undefined;
    for (const segment of segments) {
      this.starts.push(frame);
      this.pointers.push(pointer);
      if (segment.pointer) pointer = pointerAt(segment.pointer, segment.frames, segment.frames - 1, pointer);
      frame += segment.frames;
    }
    this.totalFrames = frame;
    this.usesPointer = segments.some((s) => s.pointer);
  }

  static parse(text: string): InputScript {
    const segments: InputSegment[] = [];
    for (const token of tokens(text)) {
      // "press:1,2&look:3,0:1f": a pointer input and a look on the same frames (the parts' lengths must agree).
      const parts = token.split("&").map((part) => InputScript.segment(part.trim()));
      if (parts.length === 1) {
        segments.push(parts[0]!);
        continue;
      }
      if (parts.some((p) => p.frames !== parts[0]!.frames)) throw new InputScriptError(`The parts of "${token}" last different times; give each the same duration, e.g. "press:1,2:1f&look:3,0:1f".`);
      if (parts.filter((p) => p.pointer).length > 1 || parts.filter((p) => p.look).length > 1) throw new InputScriptError(`"${token}" joins two pointer inputs or two looks; "&" joins one of each.`);
      const pointer = parts.find((p) => p.pointer)?.pointer;
      const look = parts.find((p) => p.look)?.look;
      segments.push({ actions: new Set(parts.flatMap((p) => [...p.actions])), frames: parts[0]!.frames, ...(pointer ? { pointer } : {}), ...(look ? { look } : {}) });
    }
    return new InputScript(segments);
  }

  private static segment(token: string): InputSegment {
    {
      const [head = "", ...rest] = token.split(":").map((t) => t.trim());

      const actions = new Set<Action>();
      let verb: PointerVerb | undefined;
      let looking = false;
      const names = head.split("+").map((n) => n.trim());
      for (const [i, name] of names.entries()) {
        if (name === "wait") continue;
        if (name === "look") {
          if (i !== names.length - 1) throw new InputScriptError(`"look" must come last in "${token}", after the held actions, e.g. "up+look:30,0:0.5s".`);
          looking = true;
          continue;
        }
        if ((POINTER_VERBS as readonly string[]).includes(name)) {
          if (i !== names.length - 1) throw new InputScriptError(`"${name}" must come last in "${token}", after the held actions, e.g. "right+${name}:100,200".`);
          verb = name as PointerVerb;
          continue;
        }
        if (!(ACTIONS as readonly string[]).includes(name)) {
          throw new InputScriptError(`Unknown action "${name}" in "${token}". Valid actions: ${ACTIONS.join(", ")}, wait. ${POINTER_HELP}`);
        }
        actions.add(name as Action);
      }

      let pointer: PointerStep | undefined;
      if (verb) {
        const screen = rest[0] === "screen";
        if (screen) rest.shift();
        let at: Point | undefined;
        let to: Point | undefined;
        const coordinates = rest[0] !== undefined && /[,>@]/.test(rest[0]) ? rest.shift()! : undefined;
        if (coordinates === undefined && verb !== "release") throw new InputScriptError(`"${token}" needs a place, e.g. "${verb}:${verb === "drag" ? "100,200>300,200" : "100,200"}". ${POINTER_HELP}`);
        if (coordinates !== undefined) {
          const [from, end, more] = coordinates.split(">");
          if (more !== undefined || (verb === "drag") !== (end !== undefined)) {
            throw new InputScriptError(verb === "drag" ? `"${token}" needs where it starts and ends: "drag:x1,y1>x2,y2:0.3s".` : `Only drag has a ">" in "${token}".`);
          }
          at = parsePoint(from!, screen, token);
          if (end !== undefined) to = parsePoint(end, screen, token);
        }
        pointer = { verb, at, to, hold: 1 };
      }
      let look: LookInput | undefined;
      if (looking) {
        const turn = rest[0] !== undefined && rest[0].includes(",") ? rest.shift()! : undefined;
        const [dx, dy, extra] = (turn ?? "").split(",").map((n) => Number(n.trim()));
        if (turn === undefined || extra !== undefined || !Number.isFinite(dx) || !Number.isFinite(dy)) {
          throw new InputScriptError(`"${token}" needs how far to turn, in degrees: "look:dx,dy" (once) or "look:90,0:0.5s" (over half a second; +dx right, +dy down).`);
        }
        look = { dx: dx!, dy: dy! };
      }

      if (rest.length > 1) throw new InputScriptError(`Invalid input "${token}". Use "action:duration", e.g. "right:1s". ${POINTER_HELP}`);
      const durationPart = rest[0];
      let frames = verb === "drag" ? DRAG_FRAMES : verb || look ? 1 : TAP_FRAMES;
      if (durationPart !== undefined) {
        try {
          frames = secondsToFrames(parseDuration(durationPart));
        } catch (err) {
          throw new InputScriptError(`${(err as Error).message} (in "${token}")`);
        }
      }
      if (frames < 1) throw new InputScriptError(`Duration in "${token}" is shorter than one frame (1/60s).`);
      if (pointer && (pointer.verb === "click" || pointer.verb === "drag")) {
        // A click holds for its duration and lets go on the frame after; a drag presses, moves, then lets go.
        pointer.hold = frames;
        frames = pointer.verb === "click" ? frames + 1 : frames + 2;
      }
      return { actions, frames, ...(pointer ? { pointer } : {}), ...(look ? { look } : {}) };
    }
  }

  /** Actions held during the step that advances from `frame` to `frame + 1`, and where the pointer is. */
  at(frame: number): FrameInput {
    // Binary search: a recorded session has thousands of segments, and this runs every frame.
    let low = 0;
    let high = this.segments.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (this.starts[middle]! <= frame) low = middle;
      else high = middle - 1;
    }
    const start = this.starts[low];
    if (start === undefined || frame < start) return NOTHING;
    const segment = this.segments[low]!;
    if (frame >= start + segment.frames) return NOTHING;
    const before = this.usesPointer ? this.pointers[low] : undefined;
    const pointer = segment.pointer ? pointerAt(segment.pointer, segment.frames, frame - start, before) : before;
    const look = segment.look ? lookAt(segment.look, segment.frames, frame - start) : undefined;
    return pointer || look ? withInput(segment.actions, { pointer, look }) : segment.actions;
  }
}

/** Splits on commas, keeping "x,y" together: a piece that starts with a number belongs to the one before. */
function tokens(text: string): string[] {
  const out: string[] = [];
  for (const piece of text.split(",").map((t) => t.trim())) {
    if (/^-?\.?\d/.test(piece) && out.length > 0) out[out.length - 1] += `,${piece}`;
    else if (piece) out.push(piece);
  }
  return out;
}

function parsePoint(text: string, screen: boolean, token: string): Point {
  const [main = "", second, extra] = text.split("@");
  const pair = (part: string): [number, number] => {
    const numbers = part.split(",").map((n) => n.trim());
    const [a, b] = numbers.map(Number);
    if (numbers.length !== 2 || numbers.some((n) => n === "") || !Number.isFinite(a) || !Number.isFinite(b)) {
      throw new InputScriptError(`"${part}" in "${token}" is not a place: use "x,y", e.g. "120,300".`);
    }
    return [a!, b!];
  };
  if (extra !== undefined || (second !== undefined && screen)) throw new InputScriptError(`"${text}" in "${token}": use "x,y", "screen:x,y" or "x,y@sx,sy".`);
  const [x, y] = pair(main);
  if (second !== undefined) {
    const [sx, sy] = pair(second);
    return { x, y, sx, sy };
  }
  return screen ? { sx: x, sy: y } : { x, y };
}

/** Where the pointer is `offset` frames into a pointer segment of `frames` frames. */
function pointerAt(step: PointerStep, frames: number, offset: number, before: PointerInput | undefined): PointerInput {
  const place = (p: Point | undefined): Omit<PointerInput, "down"> => (p ? { ...p } : before ? withoutDown(before) : {});
  switch (step.verb) {
    case "press":
      return { ...place(step.at), down: true };
    case "move":
      return { ...place(step.at), down: before?.down ?? false };
    case "release":
      return { ...place(step.at), down: false };
    case "click":
      return { ...place(step.at), down: offset < frames - 1 };
    case "drag": {
      if (offset === 0) return { ...place(step.at), down: true };
      if (offset >= frames - 1) return { ...place(step.to), down: false };
      const t = offset / step.hold;
      const a = step.at!;
      const b = step.to!;
      const lerp = (p: number | undefined, q: number | undefined) => (p === undefined || q === undefined ? undefined : p + (q - p) * t);
      const point: Point = {};
      for (const key of ["x", "y", "sx", "sy"] as const) {
        const v = lerp(a[key], b[key]);
        if (v !== undefined) point[key] = v;
      }
      return { ...point, down: true };
    }
  }
}

/** A look segment spread evenly over its frames; the last frame takes what's left, so the total is exact. */
function lookAt(look: LookInput, frames: number, offset: number): LookInput {
  const each = { dx: look.dx / frames, dy: look.dy / frames };
  if (offset < frames - 1) return each;
  return { dx: look.dx - each.dx * (frames - 1), dy: look.dy - each.dy * (frames - 1) };
}

function withoutDown(p: PointerInput): Omit<PointerInput, "down"> {
  const { down: _, ...rest } = p;
  return rest;
}

/** A pointer as input-script text, the way recordings write it: "x,y", "screen:sx,sy" or "x,y@sx,sy". */
export function pointerPlace(p: PointerInput): string {
  const world = p.x !== undefined && p.y !== undefined ? `${p.x},${p.y}` : undefined;
  const screen = p.sx !== undefined && p.sy !== undefined ? `${p.sx},${p.sy}` : undefined;
  if (world && screen) return `${world}@${screen}`;
  if (screen) return `screen:${screen}`;
  return world ?? "0,0";
}

/** The input-script segment head for going from pointer `before` to `now`: press, release or move. */
export function pointerSegment(before: PointerInput | undefined, now: PointerInput): string {
  const verb = now.down && !before?.down ? "press" : !now.down && before?.down ? "release" : "move";
  return `${verb}:${pointerPlace(now)}`;
}

/** True when two pointers are in the same place with the same button state. */
export function samePointer(a: PointerInput | undefined, b: PointerInput | undefined): boolean {
  if (!a || !b) return a === b;
  return a.down === b.down && a.x === b.x && a.y === b.y && a.sx === b.sx && a.sy === b.sy;
}

/** `ludra components pointer`: the pointer in input scripts, scripts and tests. */
export const POINTER_REFERENCE = `The pointer is the mouse, a finger or a pen: one pointer (the primary one), in the browser and in tests.
A touch on the on-screen buttons is theirs; anywhere else on the game it is the pointer.

Input scripts (tests, ludra play --inputs), in world px:
  click:x,y                 down for a frame, up on the next (click:x,y:0.2s holds it 0.2 s)
  press:x,y                 down, and it stays down until release
  move:x,y                  moves it (still down if it was)
  release                   lets go where it is (release:x,y lets go there)
  drag:x1,y1>x2,y2:0.3s     presses at the first place, moves there in a straight line, lets go
  click:screen:x,y          screen (canvas) px instead, as ui elements are laid out
  right+move:200,100:1s     held actions go first
The pointer stays where the last pointer input left it: "press:100,100, wait:1s, release" holds it a second.

Scripts: world.pointer { x, y, screenX, screenY, down, pressed, released, over, present } (see ludra components script).
Components: clickable (click, hover, drag, select), ui (button, panel, text, bar, slot), card and pile.
Events: click, hover, drag, drop, select, command (a click on the ground with something selected), deal.
Assertions: "events.click >= 1", "pile.hand == 5", "selected == 3".
Recordings keep the pointer: press:/move:/release: segments with world and screen places ("x,y@sx,sy").`;
