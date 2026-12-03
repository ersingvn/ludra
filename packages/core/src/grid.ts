/**
 * Step-by-step games on a grid: a scene `grid`, `gridMove` things that move one cell at a time
 * (pushing like sokoban, sliding like ice), cells blocked by walls (tilemap tiles are static bodies),
 * `gridTarget` cells that want a box, `turns` for roguelikes and tactics, `world.undo()`, helpers
 * for match-3 and falling blocks, and an exact breadth-first solver for grid puzzles.
 *
 * Everything here is integer cells and counted frames, so it is deterministic by construction.
 */
import { FPS } from "./time.ts";
import type { Action } from "./types.ts";
import type { Entity } from "./world.ts";

// ------------------------------------------------------------------ definitions

/** The scene's grid: `"grid": { "cell": 40 }`. */
export interface GridDef {
  /** Cell size in px. */
  cell: number;
  /** The top-left corner of cell (0, 0), in px. */
  x: number;
  y: number;
  columns: number;
  rows: number;
  /** A key that undoes the last move (puzzles), or none. */
  undo: "none" | "action" | "jump";
  /** The scene a solved puzzle moves on to (like a goal's next), or "". */
  next: string;
}

/** `"turns": {}`: the player moves, then every `ai` mover takes its steps, then the player again. */
export interface TurnsDef {
  /** Steps each ai mover takes per turn. */
  steps: number;
  /** A key that passes the player's turn, or none. */
  wait: "none" | "action" | "jump";
}

export interface GridMove {
  player: boolean;
  push: boolean;
  pushable: boolean;
  slide: boolean;
  solid: boolean;
  speed: number;
  repeat: number;
  ai: "none" | "chase" | "flee" | "wander";
  every: number;
  kind: string;
  /** Damage a bump deals to a solid thing with health on another team (roguelike attacks). 0 = bumps only. */
  attack: number;
}

/** A mover as the world keeps it: its cell, and the glide its picture is making toward it. */
export interface GridMoveState extends GridMove {
  col: number;
  row: number;
  /** Where the glide started (px) and how far through it is, in frames of `glideFrames`. */
  fromX: number;
  fromY: number;
  glide: number;
  glideFrames: number;
  /** A direction pressed while gliding, done on arrival. */
  buffered: number;
  /** Frames the direction has been held (key repeat), and frames until the next ai step. */
  held: number;
  aiLeft: number;
}

/** What the grid remembers between frames, outside the entities: plain JSON, saved with the world. */
export interface GridState {
  /** Moves the player has made (undone ones taken off). */
  moves: number;
  /** Turns played, when the scene has `turns`. */
  turn: number;
  /** One entry per undoable move: every mover's cell and the counters, before it. */
  history: { cells: Record<string, [number, number]>; moves: number; turn: number }[];
}

export function newGridState(): GridState {
  return { moves: 0, turn: 0, history: [] };
}

export function resolveGrid(raw: Partial<GridDef> | undefined, world: { width: number; height: number }): GridDef {
  const cell = raw?.cell && raw.cell > 0 ? raw.cell : 40;
  const x = raw?.x ?? 0;
  const y = raw?.y ?? 0;
  return {
    cell,
    x,
    y,
    columns: raw?.columns ?? Math.max(1, Math.floor((world.width - x) / cell)),
    rows: raw?.rows ?? Math.max(1, Math.floor((world.height - y) / cell)),
    undo: raw?.undo ?? "none",
    next: raw?.next ?? "",
  };
}

export function resolveTurns(raw: Partial<TurnsDef> | undefined): TurnsDef | undefined {
  if (!raw) return undefined;
  return { steps: raw.steps ?? 1, wait: raw.wait ?? "none" };
}

/** The four directions, in the order keys are looked at and the solver tries them. */
export const DIRECTIONS: readonly { action: Action; dx: number; dy: number }[] = [
  { action: "left", dx: -1, dy: 0 },
  { action: "right", dx: 1, dy: 0 },
  { action: "up", dx: 0, dy: -1 },
  { action: "down", dx: 0, dy: 1 },
];

/** Frames a mover's picture takes to glide one cell. 0 = it jumps there. */
export function framesPerCell(m: GridMove): number {
  return m.speed > 0 ? Math.max(1, Math.round(FPS / m.speed)) : 0;
}

// ------------------------------------------------------------------ the simulation's side

type Mover = Entity & { gridMove: GridMoveState };

/** What the world lends this file. */
export interface GridHost {
  readonly entities: readonly Entity[];
  readonly grid: GridDef;
  readonly turns: TurnsDef | undefined;
  readonly state: GridState;
  get(id: string): Entity | undefined;
  event(type: "move" | "push" | "bump" | "undo" | "turn", entity: Entity | undefined, extra?: Record<string, unknown>): void;
  /** A bump that attacks: `amount` damage from `by` to `target`. True when the target is a living foe (struck, even if its invulnerable time spared it). */
  attack(by: Entity, target: Entity, amount: number): boolean;
  /** The puzzle is solved: `next` is the scene to move on to ("" for none). */
  win(by: Entity | undefined, next: string): void;
  random(): number;
}

export function isMover(e: Entity): e is Mover {
  return !!(e as Partial<Mover>).gridMove && !e.removed;
}

/** The px centre of a cell. */
export function cellCenter(grid: GridDef, col: number, row: number): { x: number; y: number } {
  return { x: grid.x + col * grid.cell + grid.cell / 2, y: grid.y + row * grid.cell + grid.cell / 2 };
}

/** The cell a point is in. */
export function cellAt(grid: GridDef, x: number, y: number): { col: number; row: number } {
  return { col: Math.floor((x - grid.x) / grid.cell), row: Math.floor((y - grid.y) / grid.cell) };
}

/** A new mover's state: snapped to the cell its transform is in. */
export function placeMover(e: Entity, raw: GridMove, grid: GridDef): GridMoveState {
  const { col, row } = cellAt(grid, e.transform.x, e.transform.y);
  const c = cellCenter(grid, col, row);
  e.transform.x = c.x;
  e.transform.y = c.y;
  return { ...raw, col, row, fromX: c.x, fromY: c.y, glide: 0, glideFrames: 0, buffered: -1, held: 0, aiLeft: Math.round(raw.every * FPS) };
}

/** Cells that static, solid bodies cover (walls, tilemap tiles), as a set of "col,row". */
export function wallCells(entities: readonly Entity[], grid: GridDef): Set<string> {
  const walls = new Set<string>();
  for (const e of entities) {
    const b = e.body;
    if (!b || b.type !== "static" || b.sensor || (e as Partial<Mover>).gridMove || e.removed) continue;
    const w = b.width;
    const h = b.height;
    // Every cell whose centre is inside the body.
    const c0 = Math.ceil((e.transform.x - w / 2 - grid.x) / grid.cell - 0.5);
    const c1 = Math.floor((e.transform.x + w / 2 - grid.x) / grid.cell - 0.5);
    const r0 = Math.ceil((e.transform.y - h / 2 - grid.y) / grid.cell - 0.5);
    const r1 = Math.floor((e.transform.y + h / 2 - grid.y) / grid.cell - 0.5);
    for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) walls.add(`${c},${r}`);
  }
  return walls;
}

/** Answers "can something go here" for one frame's moves. */
class Board {
  private readonly walls: Set<string>;
  private readonly host: GridHost;

  constructor(host: GridHost) {
    this.host = host;
    this.walls = wallCells(host.entities, host.grid);
  }

  inside(col: number, row: number): boolean {
    return col >= 0 && row >= 0 && col < this.host.grid.columns && row < this.host.grid.rows;
  }

  wall(col: number, row: number): boolean {
    return !this.inside(col, row) || this.walls.has(`${col},${row}`);
  }

  /** The solid mover in a cell, if any. */
  occupant(col: number, row: number, except?: Entity): Mover | undefined {
    for (const e of this.host.entities) if (isMover(e) && e !== except && e.gridMove.solid && e.gridMove.col === col && e.gridMove.row === row) return e;
    return undefined;
  }

  free(col: number, row: number, except?: Entity): boolean {
    return !this.wall(col, row) && !this.occupant(col, row, except);
  }
}

function glideTo(m: Mover, grid: GridDef, col: number, row: number, cells: number): void {
  const g = m.gridMove;
  g.fromX = m.transform.x;
  g.fromY = m.transform.y;
  g.col = col;
  g.row = row;
  g.glideFrames = framesPerCell(g) * cells;
  g.glide = 0;
  if (g.glideFrames === 0) {
    const c = cellCenter(grid, col, row);
    m.transform.x = c.x;
    m.transform.y = c.y;
  }
}

/** How far a slider goes from (col, row) in a direction before something stops it (at least `min`). */
function slideEnd(board: Board, m: Entity, col: number, row: number, dx: number, dy: number): { col: number; row: number; cells: number } {
  let cells = 0;
  while (board.free(col + dx, row + dy, m)) {
    col += dx;
    row += dy;
    cells++;
  }
  return { col, row, cells };
}

/**
 * One step of `m` in a direction, pushing what it may push. Sliders keep going until stopped.
 * Returns false (and changes nothing) when it can't move.
 */
export function step(host: GridHost, m: Mover, dx: number, dy: number, board = new Board(host)): boolean {
  return act(host, m, dx, dy, board) === "move";
}

/** A bump: the event, and a strike when the bumper has `attack`. True when it struck. */
function bump(host: GridHost, m: Mover, other: Entity): boolean {
  host.event("bump", m, { other: other.id });
  return m.gridMove.attack > 0 && host.attack(m, other, m.gridMove.attack);
}

/** One step, or a strike at what blocks the way (gridMove.attack), or nothing. */
function act(host: GridHost, m: Mover, dx: number, dy: number, board: Board): "move" | "strike" | "blocked" {
  const g = m.gridMove;
  const col = g.col + dx;
  const row = g.row + dy;
  if (board.wall(col, row)) return "blocked";
  const other = board.occupant(col, row, m);
  if (other) {
    if (!g.push || !other.gridMove.pushable || !board.free(col + dx, row + dy, other)) return bump(host, m, other) ? "strike" : "blocked";
    const o = other.gridMove;
    const end = o.slide ? slideEnd(board, other, col, row, dx, dy) : { col: col + dx, row: row + dy, cells: 1 };
    glideTo(other, host.grid, end.col, end.row, end.cells);
    host.event("push", other, { by: m.id, col: end.col, row: end.row });
  }
  const end = g.slide && !other ? slideEnd(board, m, g.col, g.row, dx, dy) : { col, row, cells: 1 };
  glideTo(m, host.grid, end.col, end.row, end.cells);
  host.event("move", m, { col: end.col, row: end.row });
  return "move";
}

/** Remembers every mover's cell before a move, for undo. */
function remember(host: GridHost): void {
  const cells: Record<string, [number, number]> = {};
  for (const e of host.entities) if (isMover(e)) cells[e.id] = [e.gridMove.col, e.gridMove.row];
  host.state.history.push({ cells, moves: host.state.moves, turn: host.state.turn });
  // A long game keeps its last thousand moves.
  if (host.state.history.length > 1000) host.state.history.shift();
}

/** Takes back the last move: every mover jumps back to its cell. False when there's nothing to undo. */
export function undo(host: GridHost): boolean {
  const last = host.state.history.pop();
  if (!last) return false;
  for (const e of host.entities) {
    if (!isMover(e)) continue;
    const cell = last.cells[e.id];
    if (!cell) continue;
    const g = e.gridMove;
    g.col = cell[0];
    g.row = cell[1];
    g.glide = g.glideFrames = 0;
    g.buffered = -1;
    const c = cellCenter(host.grid, g.col, g.row);
    e.transform.x = c.x;
    e.transform.y = c.y;
  }
  host.state.moves = last.moves;
  host.state.turn = last.turn;
  host.event("undo", undefined, { moves: last.moves });
  return true;
}

const gliding = (m: Mover) => m.gridMove.glide < m.gridMove.glideFrames;

/** The player's move this frame: a newly pressed direction, a held one repeating, or one buffered. */
function wanted(m: Mover, held: ReadonlySet<Action>, pressed: ReadonlySet<Action>): number {
  const g = m.gridMove;
  const fresh = DIRECTIONS.findIndex((d) => pressed.has(d.action));
  if (fresh >= 0) {
    g.held = 0;
    if (gliding(m)) {
      g.buffered = fresh;
      return -1;
    }
    return fresh;
  }
  const holding = DIRECTIONS.findIndex((d) => held.has(d.action));
  if (holding < 0) {
    g.held = 0;
    return gliding(m) ? -1 : takeBuffered(g);
  }
  g.held++;
  if (gliding(m)) return -1;
  const buffered = takeBuffered(g);
  if (buffered >= 0) return buffered;
  return g.repeat > 0 && g.held >= Math.round(g.repeat * FPS) ? holding : -1;
}

function takeBuffered(g: GridMoveState): number {
  const b = g.buffered;
  g.buffered = -1;
  return b;
}

/** Everything the grid does in a frame: glides, the player's moves, turns and ai, targets. */
export function updateGrid(host: GridHost, held: ReadonlySet<Action>, pressed: ReadonlySet<Action>): void {
  const movers = host.entities.filter(isMover);
  if (movers.length === 0) return;
  const grid = host.grid;

  // Pictures glide toward their cells.
  for (const m of movers) {
    const g = m.gridMove;
    if (!gliding(m)) continue;
    g.glide++;
    const c = cellCenter(grid, g.col, g.row);
    const t = g.glide / g.glideFrames;
    m.transform.x = g.fromX + (c.x - g.fromX) * t;
    m.transform.y = g.fromY + (c.y - g.fromY) * t;
  }

  if (grid.undo !== "none" && pressed.has(grid.undo)) {
    undo(host);
    return;
  }

  let moved = false;
  // A bump that attacks (gridMove.attack) takes the player's turn too, but isn't a move (and can't be undone).
  let struck = false;
  for (const m of movers) {
    if (!m.gridMove.player || m.removed) continue;
    const d = wanted(m, held, pressed);
    if (d < 0) continue;
    const before = host.state.history.length;
    remember(host);
    const result = act(host, m, DIRECTIONS[d]!.dx, DIRECTIONS[d]!.dy, new Board(host));
    if (result === "move") {
      host.state.moves++;
      moved = true;
    } else {
      host.state.history.length = before;
      if (result === "strike") struck = true;
    }
  }
  const passed = host.turns && host.turns.wait !== "none" && pressed.has(host.turns.wait);
  if (host.turns && (moved || struck || passed)) {
    if (passed && !moved) remember(host);
    endTurn(host);
  }

  // Without turns, ai movers step on their own clock.
  if (!host.turns) {
    for (const m of movers) {
      const g = m.gridMove;
      if (g.ai === "none" || m.removed || gliding(m)) continue;
      if (--g.aiLeft > 0) continue;
      g.aiLeft = Math.max(1, Math.round(g.every * FPS));
      think(host, m);
    }
  }
  checkTargets(host);
}

/** The player's turn is over: every ai mover takes its steps, then a new turn starts. Fires "turn". */
export function endTurn(host: GridHost): void {
  const turns = host.turns ?? { steps: 1, wait: "none" };
  for (const m of host.entities.filter(isMover)) {
    if (m.gridMove.ai === "none") continue;
    for (let i = 0; i < turns.steps && !m.removed; i++) think(host, m);
  }
  host.state.turn++;
  host.event("turn", undefined, { turn: host.state.turn });
}

/** One ai step: toward the player round walls (chase), away from it (flee), or anywhere free (wander). */
function think(host: GridHost, m: Mover): void {
  const board = new Board(host);
  const g = m.gridMove;
  const player = host.entities.find((e) => isMover(e) && e.gridMove.player) as Mover | undefined;
  if (g.ai === "wander") {
    const free = DIRECTIONS.filter((d) => board.free(g.col + d.dx, g.row + d.dy, m));
    if (free.length === 0) return;
    const d = free[Math.floor(host.random() * free.length)]!;
    step(host, m, d.dx, d.dy, board);
    return;
  }
  if (!player) return;
  const p = player.gridMove;
  if (g.ai === "flee") {
    const far = (c: number, r: number) => Math.abs(c - p.col) + Math.abs(r - p.row);
    let best: (typeof DIRECTIONS)[number] | undefined;
    let bestDistance = far(g.col, g.row);
    for (const d of DIRECTIONS) {
      if (!board.free(g.col + d.dx, g.row + d.dy, m)) continue;
      const distance = far(g.col + d.dx, g.row + d.dy);
      if (distance > bestDistance) [best, bestDistance] = [d, distance];
    }
    if (best) step(host, m, best.dx, best.dy, board);
    return;
  }
  // chase: next to the player it bumps it (an attack, for part A's damage); else one step along the shortest way.
  if (Math.abs(g.col - p.col) + Math.abs(g.row - p.row) === 1) {
    bump(host, m, player);
    return;
  }
  const first = firstStep(board, m, g.col, g.row, p.col, p.row, player);
  if (first) step(host, m, first.dx, first.dy, board);
}

/** Breadth-first: the first step of a shortest way from one cell to another, round walls and solid movers. */
function firstStep(board: Board, self: Entity, c0: number, r0: number, c1: number, r1: number, goal: Entity): { dx: number; dy: number } | undefined {
  const key = (c: number, r: number) => `${c},${r}`;
  const first = new Map<string, number>([[key(c0, r0), -1]]);
  let frontier: [number, number][] = [[c0, r0]];
  for (let depth = 0; frontier.length > 0 && depth < 400; depth++) {
    const next: [number, number][] = [];
    for (const [c, r] of frontier) {
      for (const [i, d] of DIRECTIONS.entries()) {
        const nc = c + d.dx;
        const nr = r + d.dy;
        const k = key(nc, nr);
        if (first.has(k)) continue;
        const origin = first.get(key(c, r))! < 0 ? i : first.get(key(c, r))!;
        if (nc === c1 && nr === r1) return DIRECTIONS[origin]!;
        if (board.wall(nc, nr)) continue;
        const o = board.occupant(nc, nr, self);
        if (o && o !== goal) continue;
        first.set(k, origin);
        next.push([nc, nr]);
      }
    }
    frontier = next;
  }
  return undefined;
}

/** Every `gridTarget` covered by something pushable, or the player on a `goal`'s cell: the puzzle is solved. */
function checkTargets(host: GridHost): void {
  const grid = host.grid;
  const targets = host.entities.filter((e) => (e as { gridTarget?: unknown }).gridTarget && !e.removed);
  if (targets.length === 0) {
    const player = host.entities.find((e) => isMover(e) && e.gridMove.player) as Mover | undefined;
    if (!player || gliding(player)) return;
    const goal = host.entities.find((e) => e.goal && !e.removed && cellAt(grid, e.transform.x, e.transform.y).col === player.gridMove.col && cellAt(grid, e.transform.x, e.transform.y).row === player.gridMove.row);
    if (goal) host.win(player, goal.goal!.next || grid.next);
    return;
  }
  const boxes = host.entities.filter((e) => isMover(e) && e.gridMove.pushable && !gliding(e)) as Mover[];
  const covered = targets.every((t) => {
    const { col, row } = cellAt(grid, t.transform.x, t.transform.y);
    return boxes.some((b) => b.gridMove.col === col && b.gridMove.row === row);
  });
  if (covered) host.win(host.entities.find((e) => isMover(e) && e.gridMove.player), grid.next);
}

// ------------------------------------------------------------------ helpers scripts call

/** Moves a mover a step from a script, with the same rules as a key press (and undo). */
export function scriptedStep(host: GridHost, m: Entity, dx: number, dy: number): boolean {
  if (!isMover(m)) return false;
  const before = host.state.history.length;
  remember(host);
  const ok = step(host, m, dx, dy);
  if (!ok) host.state.history.length = before;
  return ok;
}

/**
 * Runs of `min` or more movers of the same `kind` in a row or a column (match-3). Runs that share a
 * mover are one group (an L or a T). Movers without a kind never match.
 */
export function findMatches(entities: readonly Entity[], min = 3): Entity[][] {
  const at = new Map<string, Mover>();
  for (const e of entities) if (isMover(e) && e.gridMove.kind !== "") at.set(`${e.gridMove.col},${e.gridMove.row}`, e);
  const groups: Set<Mover>[] = [];
  const groupOf = new Map<Mover, Set<Mover>>();
  const add = (run: Mover[]) => {
    const joined = new Set<Mover>(run);
    for (const m of run) {
      const g = groupOf.get(m);
      if (g && g !== joined) {
        for (const x of g) joined.add(x);
        groups.splice(groups.indexOf(g), 1);
      }
    }
    for (const m of joined) groupOf.set(m, joined);
    groups.push(joined);
  };
  for (const m of at.values()) {
    const { col, row, kind } = m.gridMove;
    for (const [dx, dy] of [[1, 0], [0, 1]] as const) {
      // Only from the start of a run.
      if (at.get(`${col - dx},${row - dy}`)?.gridMove.kind === kind) continue;
      const run: Mover[] = [m];
      for (let k = 1; ; k++) {
        const next = at.get(`${col + dx * k},${row + dy * k}`);
        if (next?.gridMove.kind !== kind) break;
        run.push(next);
      }
      if (run.length >= min) add(run);
    }
  }
  // In reading order, each group too: the same game gives the same list.
  const order = (a: Mover, b: Mover) => a.gridMove.row - b.gridMove.row || a.gridMove.col - b.gridMove.col;
  return groups.map((g) => [...g].sort(order)).sort((a, b) => order(a[0]!, b[0]!));
}

/**
 * Gravity per column: every non-player mover with a `kind` falls to the lowest free cell below it,
 * bottom ones first. Returns how many moved (glides, so it shows).
 */
export function fall(host: GridHost): number {
  const board = new Board(host);
  const pieces = host.entities.filter((e) => isMover(e) && !e.gridMove.player && e.gridMove.kind !== "") as Mover[];
  pieces.sort((a, b) => b.gridMove.row - a.gridMove.row || a.gridMove.col - b.gridMove.col);
  let moved = 0;
  for (const m of pieces) {
    const g = m.gridMove;
    let row = g.row;
    while (board.free(g.col, row + 1, m)) row++;
    if (row !== g.row) {
      glideTo(m, host.grid, g.col, row, row - g.row);
      moved++;
    }
  }
  return moved;
}

/** Rows every open cell of which holds a mover (falling-block games clear these). Top to bottom. */
export function fullRows(host: GridHost): number[] {
  const board = new Board(host);
  const rows: number[] = [];
  for (let r = 0; r < host.grid.rows; r++) {
    let open = 0;
    let full = true;
    for (let c = 0; c < host.grid.columns && full; c++) {
      if (board.wall(c, r)) continue;
      open++;
      if (!board.occupant(c, r)) full = false;
    }
    if (full && open > 0) rows.push(r);
  }
  return rows;
}

/** Swaps two movers' cells (match-3 swaps), gliding both. */
export function swap(host: GridHost, a: Entity, b: Entity): boolean {
  if (!isMover(a) || !isMover(b)) return false;
  const [ac, ar, bc, br] = [a.gridMove.col, a.gridMove.row, b.gridMove.col, b.gridMove.row];
  glideTo(a, host.grid, bc, br, 1);
  glideTo(b, host.grid, ac, ar, 1);
  return true;
}

/** The movers in a cell. */
export function moversAt(entities: readonly Entity[], col: number, row: number): Entity[] {
  return entities.filter((e) => isMover(e) && e.gridMove.col === col && e.gridMove.row === row);
}

export function freeCell(host: GridHost, col: number, row: number): boolean {
  return new Board(host).free(col, row);
}

export function isWall(host: GridHost, col: number, row: number): boolean {
  return new Board(host).wall(col, row);
}

// ------------------------------------------------------------------ the exact solver

/** A grid puzzle reduced to cells: what the breadth-first search moves through. */
export interface GridPuzzle {
  columns: number;
  rows: number;
  /** 1 = wall (or a solid thing that never moves). */
  walls: Uint8Array;
  player: number;
  push: boolean;
  slide: boolean;
  boxes: number[];
  boxSlide: boolean;
  targets: number[];
  /** Cells of `goal` entities: reaching one wins, when there are no targets. */
  goals: number[];
  /** Frames the player's picture takes per cell, for the inputs. */
  frames: number;
}

/**
 * The puzzle in a world, when it is one the exact search understands: one `player` mover, things it
 * pushes, targets or goals, and nothing that moves on its own (no ai, no turns). Undefined otherwise,
 * with the reason, so `solve` can say why it searched frames instead.
 */
export function gridPuzzle(entities: readonly Entity[], grid: GridDef | undefined, turns: TurnsDef | undefined): { puzzle?: GridPuzzle; why?: string } {
  if (!grid) return { why: "the scene has no grid" };
  const movers = entities.filter(isMover);
  const players = movers.filter((m) => m.gridMove.player);
  if (players.length !== 1) return { why: players.length === 0 ? "no gridMove has player: true" : "more than one gridMove player" };
  if (turns || movers.some((m) => m.gridMove.ai !== "none")) return { why: "things move on their own (ai or turns)" };
  const index = (c: number, r: number) => r * grid.columns + c;
  const walls = new Uint8Array(grid.columns * grid.rows);
  for (const key of wallCells(entities, grid)) {
    const [c, r] = key.split(",").map(Number) as [number, number];
    if (c >= 0 && r >= 0 && c < grid.columns && r < grid.rows) walls[index(c, r)] = 1;
  }
  const player = players[0]!;
  const boxes: number[] = [];
  let boxSlide: boolean | undefined;
  for (const m of movers) {
    if (m === player || !m.gridMove.solid) continue;
    if (m.gridMove.pushable && player.gridMove.push) {
      if (boxSlide !== undefined && boxSlide !== m.gridMove.slide) return { why: "some boxes slide and some don't" };
      boxSlide = m.gridMove.slide;
      boxes.push(index(m.gridMove.col, m.gridMove.row));
    } else walls[index(m.gridMove.col, m.gridMove.row)] = 1;
  }
  const cellOf = (e: Entity) => {
    const { col, row } = cellAt(grid, e.transform.x, e.transform.y);
    return col >= 0 && row >= 0 && col < grid.columns && row < grid.rows ? index(col, row) : -1;
  };
  const targets = entities.filter((e) => (e as { gridTarget?: unknown }).gridTarget && !e.removed).map(cellOf).filter((c) => c >= 0);
  const goals = entities.filter((e) => e.goal && !e.removed).map(cellOf).filter((c) => c >= 0);
  if (targets.length === 0 && goals.length === 0) return { why: "nothing to reach: no gridTarget and no goal" };
  if (targets.length > boxes.length) return { puzzle: undefined, why: `${targets.length} targets but only ${boxes.length} boxes` };
  return {
    puzzle: {
      columns: grid.columns,
      rows: grid.rows,
      walls,
      player: index(player.gridMove.col, player.gridMove.row),
      push: player.gridMove.push,
      slide: player.gridMove.slide,
      boxes: boxes.sort((a, b) => a - b),
      boxSlide: boxSlide ?? false,
      targets,
      goals,
      frames: framesPerCell(player.gridMove),
    },
  };
}

export interface GridSolution {
  solved: boolean;
  /** The shortest solution, in moves (directions). */
  moves?: Action[];
  /** Every state reachable was found. */
  exhausted: boolean;
  /** Distinct states (player cell and box cells) reached. */
  states: number;
  /** Reachable states from which the puzzle can no longer be solved (known when exhausted). */
  deadEnds?: number;
  /** The shortest way into a dead end, when there is one: the mistake a player can make first. */
  firstDeadEnd?: Action[];
}

/**
 * Breadth-first over every state (the player's cell and the boxes' cells, boxes alike), so the first
 * win found is a shortest one, and when the search runs out, nothing else can be reached: unsolved
 * means impossible. Then, from the wins backwards, which reachable states can still win: the rest
 * are dead ends (a box in a corner).
 */
export function solveGridPuzzle(p: GridPuzzle, options: { budget?: number; deadline?: () => boolean } = {}): GridSolution {
  const budget = options.budget ?? 2_000_000;
  const W = p.columns;
  const wall = (i: number) => p.walls[i] === 1;
  const neighbour = (i: number, d: (typeof DIRECTIONS)[number]) => {
    const c = (i % W) + d.dx;
    const r = Math.floor(i / W) + d.dy;
    return c < 0 || r < 0 || c >= W || r >= p.rows ? -1 : r * W + c;
  };
  const keyOf = (player: number, boxes: readonly number[]) => `${player}|${boxes.join(",")}`;
  const targets = new Set(p.targets);
  const won = (player: number, boxes: readonly number[]) =>
    targets.size > 0 ? [...targets].every((t) => boxes.includes(t)) : p.goals.includes(player);

  const keys: string[] = [];
  const states: { player: number; boxes: number[] }[] = [];
  const parent: number[] = [];
  const how: number[] = [];
  const edges: number[][] = [];
  const index = new Map<string, number>();
  const add = (player: number, boxes: number[], from: number, dir: number) => {
    const key = keyOf(player, boxes);
    const known = index.get(key);
    if (known !== undefined) return known;
    const id = states.length;
    index.set(key, id);
    keys.push(key);
    states.push({ player, boxes });
    parent.push(from);
    how.push(dir);
    edges.push([]);
    return id;
  };
  const path = (id: number): Action[] => {
    const out: Action[] = [];
    for (let s = id; parent[s]! >= 0; s = parent[s]!) out.push(DIRECTIONS[how[s]!]!.action);
    return out.reverse();
  };

  /** The state after moving one way from a state, or undefined when nothing moves. */
  const move = (s: { player: number; boxes: number[] }, d: (typeof DIRECTIONS)[number]): { player: number; boxes: number[] } | undefined => {
    const occupied = (i: number) => s.boxes.includes(i);
    const free = (i: number, boxes: readonly number[]) => i >= 0 && !wall(i) && !boxes.includes(i);
    let next = neighbour(s.player, d);
    if (next < 0 || wall(next)) return undefined;
    if (occupied(next)) {
      if (!p.push) return undefined;
      let to = neighbour(next, d);
      if (!free(to, s.boxes)) return undefined;
      const rest = s.boxes.filter((b) => b !== next);
      if (p.boxSlide) while (free(neighbour(to, d), rest)) to = neighbour(to, d);
      const boxes = [...rest, to].sort((a, b) => a - b);
      return { player: next, boxes };
    }
    if (p.slide) while (free(neighbour(next, d), s.boxes)) next = neighbour(next, d);
    return { player: next, boxes: s.boxes };
  };

  const start = add(p.player, [...p.boxes].sort((a, b) => a - b), -1, -1);
  const wins: number[] = [];
  let solution: number | undefined = won(p.player, p.boxes) ? start : undefined;
  if (solution !== undefined) wins.push(start);
  let exhausted = true;
  for (let i = 0; i < states.length; i++) {
    if (states.length > budget || (i % 2048 === 0 && options.deadline?.())) {
      exhausted = false;
      break;
    }
    const s = states[i]!;
    if (won(s.player, s.boxes)) continue;
    for (const [dir, d] of DIRECTIONS.entries()) {
      const after = move(s, d);
      if (!after) continue;
      const before = states.length;
      const id = add(after.player, after.boxes, i, dir);
      edges[i]!.push(id);
      if (id === before && won(after.player, after.boxes)) {
        wins.push(id);
        solution ??= id;
      }
    }
  }

  const result: GridSolution = { solved: solution !== undefined, exhausted, states: states.length };
  if (solution !== undefined) result.moves = path(solution);
  if (exhausted) {
    // Backwards from every win: whatever can't get there is a dead end.
    const back: number[][] = states.map(() => []);
    edges.forEach((to, from) => to.forEach((t) => back[t]!.push(from)));
    const alive = new Uint8Array(states.length);
    const queue = [...wins];
    for (const w of wins) alive[w] = 1;
    while (queue.length > 0) {
      const s = queue.pop()!;
      for (const f of back[s]!) if (!alive[f]) {
        alive[f] = 1;
        queue.push(f);
      }
    }
    let dead = 0;
    let first: number | undefined;
    for (let s = 0; s < states.length; s++) {
      if (alive[s]) continue;
      dead++;
      // States are in breadth-first order: the first dead one is the soonest a player can get stuck.
      first ??= s;
    }
    result.deadEnds = dead;
    if (first !== undefined) result.firstDeadEnd = path(first);
  }
  return result;
}

/** A solution as an input script: each move pressed for a frame, then a wait while the picture glides there. */
export function gridInputs(moves: readonly Action[], puzzle: GridPuzzle): string {
  // A slide covers several cells: wait as long as the longest one could take, so the next press isn't early.
  const longest = puzzle.slide || puzzle.boxSlide ? Math.max(puzzle.columns, puzzle.rows) : 1;
  const wait = puzzle.frames * longest + 1;
  return moves.map((m) => `${m}:1f, wait:${wait}f`).join(", ");
}

// ------------------------------------------------------------------ checking a scene

type Report = (code: string, path: string, message: string, fix?: string) => void;

const GRID_FIELDS = ["cell", "x", "y", "columns", "rows", "undo", "next"];
const TURNS_FIELDS = ["steps", "wait"];
const KEYS = ["none", "action", "jump"];

/** `ludra check` for the scene's "grid" and "turns". */
export function validateGridSettings(raw: Record<string, unknown>, error: Report, warn: Report): void {
  const object = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  const number = (v: unknown, min: number) => typeof v === "number" && Number.isFinite(v) && v >= min;
  if (raw.grid !== undefined) {
    const g = raw.grid;
    if (!object(g)) error("E_GRID", "grid", '"grid" must be an object.', 'Use "grid": { "cell": 40 }.');
    else {
      if (g.cell !== undefined && !(number(g.cell, 1))) error("E_GRID", "grid.cell", `grid.cell is the cell size in px, a number of at least 1, got ${JSON.stringify(g.cell)}.`, 'Use "cell": 40.');
      for (const key of ["x", "y"]) if (g[key] !== undefined && !number(g[key], -Infinity)) error("E_GRID", `grid.${key}`, `grid.${key} must be a number (px), got ${JSON.stringify(g[key])}.`);
      for (const key of ["columns", "rows"]) if (g[key] !== undefined && !(Number.isInteger(g[key]) && (g[key] as number) >= 1)) error("E_GRID", `grid.${key}`, `grid.${key} must be a whole number of at least 1, got ${JSON.stringify(g[key])}.`, "Leave it out to fill the world.");
      if (g.next !== undefined && (typeof g.next !== "string" || g.next === "")) error("E_GRID", "grid.next", `grid.next is the scene a solved puzzle moves on to, a path like "scenes/level2.scene.json", got ${JSON.stringify(g.next)}.`);
      if (g.undo !== undefined && !KEYS.includes(g.undo as string)) error("E_GRID", "grid.undo", `grid.undo must be one of ${KEYS.join(", ")}, got ${JSON.stringify(g.undo)}.`);
      for (const key of Object.keys(g)) if (!GRID_FIELDS.includes(key)) warn("W_UNKNOWN_FIELD", `grid.${key}`, `"${key}" is not a grid field.`, `Fields: ${GRID_FIELDS.join(", ")}.`);
    }
  }
  if (raw.turns !== undefined) {
    const t = raw.turns;
    if (!object(t)) error("E_TURNS", "turns", '"turns" must be an object.', 'Use "turns": {} (or { "steps": 1, "wait": "action" }).');
    else {
      if (t.steps !== undefined && !(Number.isInteger(t.steps) && (t.steps as number) >= 1)) error("E_TURNS", "turns.steps", `turns.steps must be a whole number of at least 1, got ${JSON.stringify(t.steps)}.`);
      if (t.wait !== undefined && !KEYS.includes(t.wait as string)) error("E_TURNS", "turns.wait", `turns.wait must be one of ${KEYS.join(", ")}, got ${JSON.stringify(t.wait)}.`);
      for (const key of Object.keys(t)) if (!TURNS_FIELDS.includes(key)) warn("W_UNKNOWN_FIELD", `turns.${key}`, `"${key}" is not a turns field.`, `Fields: ${TURNS_FIELDS.join(", ")}.`);
    }
  }
}

/** `ludra components grid`: the scene's grid, turns, and what scripts and tools do with them. */
export const GRID_REFERENCE = `Scene level (not components):
  "grid": { "cell": 40, "x": 0, "y": 0, "columns": 24, "rows": 13, "undo": "action", "next": "scenes/level2.scene.json" }
      cell: size in px; x, y: where cell (0, 0)'s top-left is; columns, rows: default to fill the world;
      undo: a key ("action" or "jump") that takes back the last move, or "none" (default);
      next: the scene a solved puzzle moves on to (a goal's own next wins when the player reaches it).
  "turns": { "steps": 1, "wait": "action" }
      Turn by turn: the player's move ends its turn, then every gridMove with ai takes "steps" steps.
      wait: a key that passes the turn. Scripts: world.turn, world.endTurn(). Event "turn".

gridMove things snap to the cell their transform is in. Walls are static solid bodies (tilemap tiles too).
A level is a tilemap: "#" a wall tile, "@" the player prefab, "$" a crate prefab, "o" a target prefab.
  player prefab: { "sprite": {...}, "gridMove": { "player": true, "push": true } }
  crate prefab:  { "sprite": {...}, "gridMove": { "pushable": true } }
  target prefab: { "sprite": {...}, "gridTarget": {} }     every target under a crate wins the level

Scripts: world.grid.cellOf(e), toCell(x, y), center(col, row), at(col, row), free, wall, move(e, dx, dy),
place(e, col, row), swap(a, b), matches(min) (match-3: runs of the same gridMove kind), fall() (gravity per
column), fullRows() (falling blocks); world.undo().
Tests: "moves == 8", "turn >= 3", "events.push == 2"; inputs "right:1f, wait:6f" (a press, then the glide).
Tools: ludra solve searches a push or slide puzzle exactly (breadth-first over every arrangement): the
shortest solution, how many arrangements are dead ends and the quickest way into one. ludra fuzz plays
moves at random; ludra review flags a puzzle that can't be solved.`;
