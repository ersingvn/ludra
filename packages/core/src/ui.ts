/**
 * The pointer as game input: what it touches (`ui` elements on the screen, then `clickable` things
 * in the world), clicking, dragging, selecting and box-selecting, `ui` elements laid out by anchors,
 * and cards in piles. All of it runs in the simulation (deterministic, saved, testable); the drawing
 * functions at the bottom are the engine's default look, which a game's own draw hooks replace.
 */
import type { Entity, PointerState } from "./world.ts";

// ------------------------------------------------------------------ components

export interface Clickable {
  /** The pointer can drag it; it follows the pointer while held. */
  drag: boolean;
  /** Dropped where nothing takes it, it goes back to where the drag began. */
  return: boolean;
  /** Dropped, it lands on the nearest multiple of this many px (0 = anywhere). */
  snap: number;
  /** A click selects it, and a box drawn round it selects it (strategy games: world.selected). */
  select: boolean;
  /** False: it ignores the pointer for now. */
  enabled: boolean;
}

export const UI_TYPES = ["button", "panel", "text", "bar", "slot"] as const;
export const UI_ANCHORS = ["top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right"] as const;

export interface UIElement {
  type: (typeof UI_TYPES)[number];
  anchor: (typeof UI_ANCHORS)[number];
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  value: string;
  max: number;
  color: string;
  background: string;
  size: number;
  emit: string;
  goto: string;
  enabled: boolean;
  visible: boolean;
  layer: number;
  image: string;
}

export interface Card {
  face: string;
  back: string;
  up: boolean;
  suit: string;
  rank: number;
  pile: string;
  width: number;
  height: number;
  /** Its place in its pile (0 = bottom), so the top card draws and is picked first. Set by the engine. */
  order: number;
}

export interface Pile {
  name: string;
  dx: number;
  dy: number;
  up: "keep" | "up" | "down";
  drop: boolean;
  shuffle: boolean;
  max: number;
}

/** The parts of an entity this file reads. */
type Thing = Entity & { clickable?: Clickable; ui?: UIElement; card?: Card; pile?: Pile };

/** What the pointer, clicks, drags and selection remember between frames. Plain JSON: saved with the world. */
export interface InteractionState {
  /** The clickable or ui element under the pointer last frame. */
  hover?: string;
  /** What the pointer went down on, and where (world and screen px). */
  pressOn?: string;
  pressX: number;
  pressY: number;
  pressSX: number;
  pressSY: number;
  /** What is being dragged, the pointer's offset from its centre, and where it started. */
  dragging?: string;
  dragDX: number;
  dragDY: number;
  fromX: number;
  fromY: number;
  /** A box being drawn to select, in world px. */
  box?: { x1: number; y1: number; x2: number; y2: number };
  /** Selected entity ids, in the order they were picked. */
  selected: string[];
  /** Card piles: name → card ids, bottom first. */
  piles: Record<string, string[]>;
}

export function newInteraction(): InteractionState {
  return { pressX: 0, pressY: 0, pressSX: 0, pressSY: 0, dragDX: 0, dragDY: 0, fromX: 0, fromY: 0, selected: [], piles: {} };
}

export function cloneInteraction(s: InteractionState): InteractionState {
  return JSON.parse(JSON.stringify(s)) as InteractionState;
}

/** How far (screen px) the pointer moves, held, before a press becomes a drag or a box. */
export const DRAG_THRESHOLD = 4;

// ------------------------------------------------------------------ boxes and hitting

/** A 2D entity's box in the world: its body, else its card or sprite, else a small square around its centre. */
export function worldBox(e: Entity): { x: number; y: number; w: number; h: number } {
  const t = e as Thing;
  const body = e.body as { width?: number; height?: number; radius?: number } | undefined;
  const sprite = e.sprite as { width?: number; height?: number } | undefined;
  const round = body?.radius !== undefined && body.radius > 0 ? body.radius * 2 : undefined;
  const w = (body?.width || undefined) ?? round ?? t.card?.width ?? sprite?.width ?? 24;
  const h = (body?.height || undefined) ?? round ?? t.card?.height ?? sprite?.height ?? 24;
  return { x: e.transform.x - w / 2, y: e.transform.y - h / 2, w, h };
}

const ANCHOR: Record<UIElement["anchor"], [number, number]> = {
  "top-left": [0, 0],
  top: [0.5, 0],
  "top-right": [1, 0],
  left: [0, 0.5],
  center: [0.5, 0.5],
  right: [1, 0.5],
  "bottom-left": [0, 1],
  bottom: [0.5, 1],
  "bottom-right": [1, 1],
};

/**
 * A ui element's box on the screen (canvas px). Its anchor point sits at the same anchor of the
 * screen, moved by x, y: "bottom-right" with x -16, y -16 is 16 px in from that corner.
 */
export function uiBox(ui: UIElement, view: { width: number; height: number }): { x: number; y: number; w: number; h: number } {
  const [ax, ay] = ANCHOR[ui.anchor] ?? [0, 0];
  return { x: ax * view.width + ui.x - ax * ui.width, y: ay * view.height + ui.y - ay * ui.height, w: ui.width, h: ui.height };
}

const inside = (b: { x: number; y: number; w: number; h: number }, x: number, y: number) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;

/** Something the pointer can work: an enabled clickable, or a visible, enabled button or slot. */
export function interactive(e: Entity): boolean {
  const t = e as Thing;
  if (t.ui) return t.ui.visible && t.ui.enabled && (t.ui.type === "button" || t.ui.type === "slot" || !!t.clickable);
  return !!t.clickable?.enabled;
}

/**
 * The entity under the pointer: a visible `ui` element on the screen first (the highest layer, then
 * the last listed), then a `clickable` in the world (the top card, then the last listed), else the
 * smallest entity there, so a coin in front of a big wall wins.
 */
export function pointerTarget(entities: readonly Entity[], p: { x: number; y: number; sx: number; sy: number }, view: { width: number; height: number } = { width: 960, height: 540 }, skip?: string): Entity | undefined {
  let ui: Thing | undefined;
  let best: Entity | undefined;
  let bestArea = Infinity;
  let clickable: Thing | undefined;
  for (const entity of entities) {
    const e = entity as Thing;
    if (e.removed || e.id === skip) continue;
    if (e.ui) {
      if (e.ui.visible && inside(uiBox(e.ui, view), p.sx, p.sy) && (!ui || e.ui.layer >= ui.ui!.layer)) ui = e;
      continue;
    }
    const b = worldBox(e);
    if (!inside(b, p.x, p.y)) continue;
    if (e.clickable && (!clickable || (e.card?.order ?? 0) >= (clickable.card?.order ?? 0))) clickable = e;
    const area = b.w * b.h;
    if (area < bestArea) {
      best = e;
      bestArea = area;
    }
  }
  return ui ?? clickable ?? best;
}

// ------------------------------------------------------------------ the simulation's side

/** What the world lends this file each frame. */
export interface InteractionHost {
  readonly entities: readonly Entity[];
  readonly pointer: PointerState;
  readonly view: { width: number; height: number };
  readonly state: InteractionState;
  get(id: string): Entity | undefined;
  /** Fires a built-in event at an entity's place. */
  event(type: "click" | "hover" | "drag" | "drop" | "select" | "command" | "deal", entity: Entity | undefined, extra?: Record<string, unknown>): void;
  /** Runs the clicked entity's script `click` hook, if it has one. */
  clicked(entity: Entity): void;
  /** Runs the dropped entity's script `drop` hook, if it has one, after the engine has placed it. */
  dropped(entity: Entity, on: Entity | undefined, pile: string | undefined, from: string | undefined): void;
  /** A button's `emit` and `goto`. */
  custom(name: string, entity: Entity): void;
  goto(scene: string, entity: Entity): void;
  random(): number;
}

/**
 * Clicks, hovers, drags, drops and selection for this frame, after the pointer has moved.
 * `buttonsOnly`: once the game is won or lost, only `ui` buttons still answer ("Play again", "Menu").
 */
export function updateInteraction(host: InteractionHost, buttonsOnly = false): void {
  const p = host.pointer;
  const s = host.state;
  if (!p.present) return;
  const target = p.over === undefined ? undefined : host.get(p.over);
  const working = target && interactive(target) && (!buttonsOnly || (target as Thing).ui?.type === "button") ? target : undefined;
  if (buttonsOnly) {
    // A drag under way when the game ended is dropped where it began.
    if (s.dragging) {
      const dragged = host.get(s.dragging);
      if (dragged && !dragged.card) {
        dragged.transform.x = s.fromX;
        dragged.transform.y = s.fromY;
      }
      s.dragging = undefined;
    }
    s.box = undefined;
    if (working?.id !== s.hover) {
      s.hover = working?.id;
      if (working) host.event("hover", working);
    }
    if (p.pressed) s.pressOn = working?.id;
    if (p.released) {
      if (working && s.pressOn === working.id) click(host, working);
      s.pressOn = undefined;
    }
    return;
  }

  if (working?.id !== s.hover) {
    s.hover = working?.id;
    if (working) host.event("hover", working);
  }

  if (p.pressed) {
    s.pressOn = working?.id;
    s.pressX = p.x;
    s.pressY = p.y;
    s.pressSX = p.sx;
    s.pressSY = p.sy;
    // Pressed on nothing that clicks, in a game with things to select: a selection box starts.
    if (!working && host.entities.some((e) => (e as Thing).clickable?.select)) s.box = { x1: p.x, y1: p.y, x2: p.x, y2: p.y };
  }

  const moved = () => Math.abs(p.sx - s.pressSX) > DRAG_THRESHOLD || Math.abs(p.sy - s.pressSY) > DRAG_THRESHOLD;
  if (p.down && !p.pressed) {
    const pressed = s.pressOn === undefined ? undefined : (host.get(s.pressOn) as Thing | undefined);
    if (!s.dragging && pressed?.clickable?.drag && pressed.clickable.enabled && moved()) {
      s.dragging = pressed.id;
      s.dragDX = pressed.transform.x - s.pressX;
      s.dragDY = pressed.transform.y - s.pressY;
      s.fromX = pressed.transform.x;
      s.fromY = pressed.transform.y;
      if (pressed.card) pressed.card.order = 1e6;
      host.event("drag", pressed);
    }
    if (s.box) {
      s.box.x2 = p.x;
      s.box.y2 = p.y;
    }
  }
  if (s.dragging) {
    const dragged = host.get(s.dragging);
    if (dragged) {
      dragged.transform.x = p.x + s.dragDX;
      dragged.transform.y = p.y + s.dragDY;
      if (dragged.body) {
        dragged.body.vx = 0;
        dragged.body.vy = 0;
      }
    }
  }

  if (p.released) {
    if (s.dragging) drop(host, s.dragging);
    else if (s.pressOn !== undefined && s.pressOn === working?.id) click(host, working);
    else if (s.box) {
      const box = s.box;
      if (moved()) {
        const [x1, x2] = box.x1 < box.x2 ? [box.x1, box.x2] : [box.x2, box.x1];
        const [y1, y2] = box.y1 < box.y2 ? [box.y1, box.y2] : [box.y2, box.y1];
        const picked = host.entities.filter((e) => (e as Thing).clickable?.select && (e as Thing).clickable!.enabled && !e.removed && e.transform.x >= x1 && e.transform.x <= x2 && e.transform.y >= y1 && e.transform.y <= y2);
        select(host, picked.map((e) => e.id));
      } else if (s.selected.length > 0) {
        // A click on the ground with something selected: a command ("go there").
        host.event("command", undefined, { ids: [...s.selected] });
      }
    }
    s.pressOn = undefined;
    s.dragging = undefined;
    s.box = undefined;
  }
}

function click(host: InteractionHost, e: Entity): void {
  const t = e as Thing;
  host.event("click", e);
  if (t.clickable?.select) select(host, [e.id]);
  host.clicked(e);
  if (t.ui?.type === "button") {
    if (t.ui.emit) host.custom(t.ui.emit, e);
    if (t.ui.goto) host.goto(t.ui.goto, e);
  }
}

/** Replaces the selection, and says so when it changed. */
export function select(host: InteractionHost, ids: string[]): void {
  const s = host.state;
  if (ids.length === s.selected.length && ids.every((id, i) => id === s.selected[i])) return;
  s.selected = ids;
  host.event("select", ids.length > 0 ? host.get(ids[0]!) : undefined, { ids: [...ids] });
}

function drop(host: InteractionHost, id: string): void {
  const s = host.state;
  const e = host.get(id) as Thing | undefined;
  if (!e) return;
  // What it was dropped on: a pile (or a card in one) or a slot, else whatever is there.
  const under = pointerTarget(host.entities, host.pointer, host.view, id) as Thing | undefined;
  const pileName = under?.pile?.name ?? (under?.card ? pileOf(s, under.id) : undefined);
  const pile = pileName === undefined ? undefined : pileEntity(host.entities, pileName);
  host.event("drop", e, { on: under?.id ?? null, ...(pileName === undefined ? {} : { pile: pileName }) });
  if (e.card) {
    const from = pileOf(s, id);
    const full = pile?.pile && pile.pile.max > 0 && (s.piles[pileName!]?.length ?? 0) >= pile.pile.max;
    if (pileName !== undefined && pileName !== from && pile?.pile?.drop && !full) moveCard(host, id, pileName);
    layoutPiles(host.entities, s);
    host.dropped(e, under, pileName, from);
    return;
  }
  const c = e.clickable!;
  const onSomething = under && (under.ui?.type === "slot" || under.pile);
  if (c.return && !onSomething) {
    e.transform.x = s.fromX;
    e.transform.y = s.fromY;
  } else if (c.snap > 0) {
    e.transform.x = Math.round(e.transform.x / c.snap) * c.snap;
    e.transform.y = Math.round(e.transform.y / c.snap) * c.snap;
  }
  host.dropped(e, under, pileName, undefined);
}

// ------------------------------------------------------------------ cards and piles

/** The pile a card is in, if any. */
export function pileOf(s: InteractionState, card: string): string | undefined {
  for (const [name, cards] of Object.entries(s.piles)) if (cards.includes(card)) return name;
  return undefined;
}

export function pileEntity(entities: readonly Entity[], name: string): Thing | undefined {
  return entities.find((e) => (e as Thing).pile?.name === name) as Thing | undefined;
}

/** Fills the piles from the scene: each pile entity's name, each card's starting pile; shuffles those that ask. */
export function setUpPiles(entities: readonly Entity[], s: InteractionState, random: () => number): void {
  for (const e of entities as Thing[]) if (e.pile) s.piles[e.pile.name] ??= [];
  for (const e of entities as Thing[]) if (e.card && e.card.pile !== "") (s.piles[e.card.pile] ??= []).push(e.id);
  for (const e of entities as Thing[]) if (e.pile?.shuffle) shuffle(s.piles[e.pile.name]!, random);
  layoutPiles(entities, s);
}

/** Fisher-Yates with the world's seeded random: the same seed deals the same game. */
export function shuffle(cards: string[], random: () => number): void {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [cards[i], cards[j]] = [cards[j]!, cards[i]!];
  }
}

/** Moves a card to the top of a pile (or `at` a place in it), out of the pile it was in. Fires "deal". */
export function moveCard(host: Pick<InteractionHost, "state" | "get" | "event" | "entities">, id: string, to: string, at?: number): void {
  const s = host.state;
  const from = pileOf(s, id);
  if (from !== undefined) s.piles[from] = s.piles[from]!.filter((c) => c !== id);
  const pile = (s.piles[to] ??= []);
  pile.splice(at === undefined ? pile.length : Math.max(0, Math.min(pile.length, at)), 0, id);
  host.event("deal", host.get(id), { from: from ?? null, to });
}

/** Puts every card where its pile says: fanned out from the pile entity, face up or down as it says. */
export function layoutPiles(entities: readonly Entity[], s: InteractionState): void {
  const byId = new Map(entities.map((e) => [e.id, e as Thing]));
  for (const [name, cards] of Object.entries(s.piles)) {
    const pile = pileEntity(entities, name);
    cards.forEach((id, i) => {
      const card = byId.get(id);
      if (!card?.card) return;
      card.card.order = i;
      if (s.dragging === id) return;
      if (pile?.pile) {
        card.transform.x = pile.transform.x + pile.pile.dx * i;
        card.transform.y = pile.transform.y + pile.pile.dy * i;
        if (pile.pile.up !== "keep") card.card.up = pile.pile.up === "up";
      }
    });
  }
}

// ------------------------------------------------------------------ text

/**
 * A ui element's text with its {placeholders} filled: {score}, {lives}, {deaths}, {time},
 * {items.<name>}, {flags.<name>}, {state.<key>} (the element's own state), {selected}, {pile.<name>}.
 */
export function fillText(text: string, look: (key: string) => unknown): string {
  return text.replace(/\{([a-zA-Z0-9_.\-]+)\}/g, (_, key: string) => {
    const value = look(key);
    return value === undefined ? "" : typeof value === "number" && !Number.isInteger(value) ? value.toFixed(1) : String(value);
  });
}

// ------------------------------------------------------------------ the default look (browser only)

interface Theme {
  font: string | undefined;
  image: (path: string) => HTMLImageElement | undefined;
}

function rounded(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const k = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + k, y);
  g.arcTo(x + w, y, x + w, y + h, k);
  g.arcTo(x + w, y + h, x, y + h, k);
  g.arcTo(x, y + h, x, y, k);
  g.arcTo(x, y, x + w, y, k);
  g.closePath();
}

const isImage = (s: string) => /\.(png|jpe?g|gif|webp|svg)$/i.test(s);

/** One ui element, in screen px, in the engine's look: calm panels, clear text, buttons that answer the pointer. */
export function drawUIElement(g: CanvasRenderingContext2D, e: Entity, view: { width: number; height: number }, text: string, value: number | undefined, state: { hover: boolean; down: boolean }, theme: Theme): void {
  const ui = (e as Thing).ui;
  if (!ui || !ui.visible) return;
  const b = uiBox(ui, view);
  const font = (weight: number, size: number) => `${weight} ${size}px ${theme.font ? `"${theme.font}", ` : ""}system-ui, sans-serif`;
  g.save();
  if (ui.type === "button" || ui.type === "panel" || ui.type === "slot" || ui.type === "bar") {
    const base = ui.background || (ui.type === "button" ? "#3b6fd8" : ui.type === "slot" ? "rgba(255,255,255,0.06)" : "rgba(16, 20, 30, 0.72)");
    g.fillStyle = base;
    rounded(g, b.x, b.y, b.w, b.h, ui.type === "bar" ? b.h / 2 : 10);
    g.fill();
    if (ui.type === "button") {
      if (!ui.enabled) g.globalAlpha = 0.45;
      g.fillStyle = state.down ? "rgba(0,0,0,0.25)" : state.hover ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.06)";
      g.fill();
      g.strokeStyle = "rgba(255,255,255,0.35)";
      g.lineWidth = 1.5;
      g.stroke();
    }
    if (ui.type === "slot") {
      g.setLineDash([6, 5]);
      g.strokeStyle = state.hover ? "rgba(255,255,255,0.8)" : "rgba(255,255,255,0.35)";
      g.lineWidth = 2;
      g.stroke();
      g.setLineDash([]);
    }
    if (ui.type === "bar" && value !== undefined) {
      const k = Math.max(0, Math.min(1, ui.max > 0 ? value / ui.max : 0));
      if (k > 0) {
        g.fillStyle = ui.color || "#5ad17a";
        rounded(g, b.x + 3, b.y + 3, (b.w - 6) * k, b.h - 6, (b.h - 6) / 2);
        g.fill();
      }
    }
  }
  if (ui.image) {
    const img = theme.image(ui.image);
    if (img) g.drawImage(img, b.x, b.y, b.w, b.h);
  }
  if (text) {
    g.fillStyle = ui.type === "bar" ? "#ffffff" : ui.color || "#ffffff";
    g.font = font(ui.type === "button" ? 700 : 600, ui.size);
    g.textBaseline = "middle";
    g.textAlign = ui.type === "text" ? (ui.anchor.endsWith("right") ? "right" : ui.anchor === "top" || ui.anchor === "bottom" || ui.anchor === "center" ? "center" : "left") : "center";
    const x = g.textAlign === "left" ? b.x : g.textAlign === "right" ? b.x + b.w : b.x + b.w / 2;
    if (ui.type === "text") {
      g.shadowColor = "rgba(0,0,0,0.6)";
      g.shadowBlur = 4;
    }
    g.fillText(text, x, b.y + b.h / 2 + 1, b.w);
  }
  g.restore();
}

/** A card in the world, face up or down, lifted a little when it's under the pointer. */
export function drawCard(g: CanvasRenderingContext2D, e: Entity, state: { hover: boolean; dragging: boolean; selected: boolean }, theme: Theme): void {
  const card = (e as Thing).card;
  if (!card) return;
  const { x: cx, y: cy } = e.transform;
  const lift = state.dragging ? 6 : state.hover ? 3 : 0;
  const x = cx - card.width / 2;
  const y = cy - card.height / 2 - lift;
  const r = Math.min(card.width, card.height) * 0.08;
  g.save();
  g.shadowColor = "rgba(0,0,0,0.35)";
  g.shadowBlur = state.dragging ? 14 : 6;
  g.shadowOffsetY = state.dragging ? 6 : 2;
  rounded(g, x, y, card.width, card.height, r);
  if (card.up) {
    g.fillStyle = "#fbfaf5";
    g.fill();
    g.shadowColor = "transparent";
    const img = isImage(card.face) ? theme.image(card.face) : undefined;
    if (img) g.drawImage(img, x + 4, y + 4, card.width - 8, card.height - 8);
    else {
      const red = /[♥♦]|hearts|diamonds/i.test(`${card.suit}${card.face}`);
      g.fillStyle = red ? "#c8323c" : "#1d2333";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = `700 ${Math.round(card.width * 0.32)}px ${theme.font ? `"${theme.font}", ` : ""}system-ui, sans-serif`;
      g.fillText(card.face, cx, y + card.height / 2, card.width - 8);
      g.font = `700 ${Math.round(card.width * 0.17)}px system-ui, sans-serif`;
      g.textAlign = "left";
      g.textBaseline = "top";
      if (card.face.length <= 4) g.fillText(card.face, x + 5, y + 5);
    }
  } else {
    const back = card.back && !isImage(card.back) ? card.back : "#2d4a8a";
    g.fillStyle = back;
    g.fill();
    g.shadowColor = "transparent";
    const img = isImage(card.back) ? theme.image(card.back) : undefined;
    if (img) g.drawImage(img, x, y, card.width, card.height);
    else {
      g.strokeStyle = "rgba(255,255,255,0.45)";
      g.lineWidth = 2;
      rounded(g, x + 6, y + 6, card.width - 12, card.height - 12, r * 0.6);
      g.stroke();
    }
  }
  rounded(g, x, y, card.width, card.height, r);
  g.lineWidth = state.selected ? 3 : 1;
  g.strokeStyle = state.selected ? "#ffd24a" : "rgba(0,0,0,0.35)";
  g.stroke();
  g.restore();
}

/** Selection rings round selected things, and the box being drawn. World space. */
export function drawSelection(g: CanvasRenderingContext2D, entities: readonly Entity[], s: InteractionState, zoom: number): void {
  const byId = new Map(entities.map((e) => [e.id, e]));
  g.save();
  g.lineWidth = 2 / zoom;
  g.strokeStyle = "#ffd24a";
  for (const id of s.selected) {
    const e = byId.get(id);
    if (!e || (e as Thing).card) continue;
    const b = worldBox(e);
    const pad = 3 / zoom;
    g.strokeRect(b.x - pad, b.y - pad, b.w + pad * 2, b.h + pad * 2);
  }
  if (s.box) {
    const { x1, y1, x2, y2 } = s.box;
    g.fillStyle = "rgba(255, 210, 74, 0.12)";
    g.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    g.setLineDash([5 / zoom, 4 / zoom]);
    g.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
  }
  g.restore();
}
