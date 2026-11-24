/**
 * What the pointer touches: `ui` elements on the screen, then `clickable` things in the world, then
 * anything else there. Kept apart from world.ts so the rules for hitting are in one place.
 */
import type { Entity } from "./world.ts";

/** A 2D entity's box in the world: its body, else its sprite, else a small square around its centre. */
export function worldBox(e: Entity): { x: number; y: number; w: number; h: number } {
  const body = e.body as { width?: number; height?: number; radius?: number } | undefined;
  const sprite = e.sprite as { width?: number; height?: number } | undefined;
  const round = body?.radius !== undefined && body.radius > 0 ? body.radius * 2 : undefined;
  const w = (body?.width || undefined) ?? round ?? sprite?.width ?? 24;
  const h = (body?.height || undefined) ?? round ?? sprite?.height ?? 24;
  return { x: e.transform.x - w / 2, y: e.transform.y - h / 2, w, h };
}

const inside = (b: { x: number; y: number; w: number; h: number }, x: number, y: number) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;

/**
 * The entity under the pointer: a `clickable` before anything else (the one listed last, drawn on
 * top, wins), else the smallest entity there, so a coin in front of a big wall wins.
 */
export function pointerTarget(entities: readonly Entity[], p: { x: number; y: number; sx: number; sy: number }): Entity | undefined {
  let best: Entity | undefined;
  let bestArea = Infinity;
  let clickable: Entity | undefined;
  for (const e of entities) {
    if (e.removed) continue;
    const b = worldBox(e);
    if (!inside(b, p.x, p.y)) continue;
    if ((e as { clickable?: unknown }).clickable) clickable = e;
    const area = b.w * b.h;
    if (area < bestArea) {
      best = e;
      bestArea = area;
    }
  }
  return clickable ?? best;
}
