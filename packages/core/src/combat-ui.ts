import type { World } from "./world.ts";

/**
 * The default HUD for health (combat.ts): the first player's hearts, or a bar when it has more than
 * 10 (or `"hud": "bar"`), under the score line. Drawn by the browser when the game has no drawUI;
 * a game's own drawUI reads self.health / world.get(id).health and draws it any way it likes.
 */
export function drawHealth(ctx: CanvasRenderingContext2D, world: World, top = 44): void {
  const player = world.entities.find((e) => !e.removed && e.health && e.health.hud !== "none" && (e.platformer || e.topdown || e.character));
  const h = player?.health;
  if (!h) return;
  const blink = h.invulnerableLeft > 0 && Math.floor(world.frame / 4) % 2 === 0;
  ctx.save();
  ctx.globalAlpha = blink ? 0.55 : 1;
  if (h.hud === "bar" || (h.hud === "auto" && h.max > 10)) {
    const width = 160;
    const share = Math.max(0, Math.min(1, h.current / h.max));
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
    ctx.fillRect(16, top, width, 12);
    ctx.fillStyle = share > 0.5 ? "#7ee081" : share > 0.25 ? "#ffd166" : "#ff5d73";
    ctx.fillRect(16, top, width * share, 12);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.8)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(16, top, width, 12);
  } else {
    for (let i = 0; i < h.max; i++) {
      const full = i < Math.floor(h.current);
      const half = !full && i < h.current;
      heart(ctx, 16 + i * 24, top, full ? "#ff5d73" : half ? "#ff9aa8" : "rgba(255, 255, 255, 0.22)");
    }
  }
  ctx.restore();
}

function heart(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  ctx.beginPath();
  ctx.moveTo(x + 9, y + 17);
  ctx.bezierCurveTo(x - 4, y + 9, x + 1, y - 2, x + 9, y + 4);
  ctx.bezierCurveTo(x + 17, y - 2, x + 22, y + 9, x + 9, y + 17);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
  ctx.lineWidth = 1;
  ctx.stroke();
}
