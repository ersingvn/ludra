import type { DrawContext, Script } from "@ludra/core";

/**
 * Your side of the table, drawn over everything: your life, your shield and your light (energy),
 * the turn, what just happened (numbers that rise and fade), a word when a move is refused, and
 * the end of the duel.
 */

interface Rules {
  hp: number;
  maxHp: number;
  block: number;
  energy: number;
  turn: number;
  phase: string;
  message: string;
  foe: number;
}

function flame(g: CanvasRenderingContext2D, x: number, y: number, lit: boolean, time: number): void {
  g.save();
  g.translate(x, y);
  g.fillStyle = lit ? "#e8b64c" : "rgba(243, 230, 196, 0.18)";
  if (lit) {
    g.shadowColor = "#e8b64c";
    g.shadowBlur = 12;
  }
  const f = lit ? 1 + Math.sin(time * 8 + x) * 0.08 : 1;
  g.beginPath();
  g.moveTo(0, 10);
  g.bezierCurveTo(-9, 6, -8, -4, 0, -13 * f);
  g.bezierCurveTo(8, -4, 9, 6, 0, 10);
  g.fill();
  g.restore();
}

export default {
  drawUI({ g, world, time, view, recent }: DrawContext) {
    const s = world.get("rules")?.state as unknown as Rules | undefined;
    if (!s || s.hp === undefined) return;
    g.save();
    g.textBaseline = "middle";

    // Turn, top-left.
    g.font = "700 18px Cinzel, serif";
    g.textAlign = "left";
    g.fillStyle = "#e8b64c";
    g.fillText(`Turn ${s.turn}`, 24, 38);
    g.font = "700 14px Cinzel, serif";
    g.fillStyle = "#b9a3e3";
    g.fillText(s.phase === "you" ? "Your move" : "The Moth stirs…", 24, 62);

    // You: life, shield, light. Bottom-left, above Deal.
    const px = 24;
    const py = 392;
    g.fillStyle = "rgba(18, 13, 31, 0.78)";
    g.strokeStyle = "rgba(232, 182, 76, 0.5)";
    g.lineWidth = 1.5;
    g.beginPath();
    g.roundRect(px, py, 196, 62, 10);
    g.fill();
    g.stroke();
    const hit = recent("moth-bite", 0.4).length > 0;
    g.fillStyle = hit ? "#f3e6c4" : "#e2553f";
    g.beginPath();
    g.roundRect(px + 10, py + 12, 120 * (s.hp / s.maxHp), 10, 5);
    g.fill();
    g.font = "700 14px Cinzel, serif";
    g.fillStyle = "#f3e6c4";
    g.fillText(`${s.hp}`, px + 138, py + 17);
    if (s.block > 0) {
      g.fillStyle = "#6fd3c7";
      g.fillText(`+${s.block}`, px + 162, py + 17);
    }
    for (let i = 0; i < 3; i++) flame(g, px + 22 + i * 26, py + 44, i < s.energy, time);
    g.font = "700 12px Cinzel, serif";
    g.fillStyle = "rgba(243, 230, 196, 0.7)";
    g.fillText("LIGHT", px + 100, py + 44);

    // Numbers that rise where they happened.
    g.textAlign = "center";
    g.font = "700 26px Cinzel, serif";
    for (const e of recent(undefined, 1)) {
      const age = time - e.time;
      const data = e.data as { amount?: number } | undefined;
      if (!data || data.amount === undefined) continue;
      const spot: Record<string, [number, number, string, string]> = {
        scorch: [480, 70, "#e2553f", `−${data.amount}`],
        "moth-bite": [122, 380, "#e2553f", `−${data.amount}`],
        "shield-up": [122, 380, "#6fd3c7", `+${data.amount} shield`],
        cocoon: [600, 60, "#6fd3c7", `shell ${data.amount}`],
        kindle: [480, 380, "#e8b64c", `draw ${data.amount}`],
      };
      const at = spot[e.name];
      if (!at) continue;
      g.globalAlpha = Math.max(0, 1 - age);
      g.fillStyle = at[2];
      g.fillText(at[3], at[0], at[1] - age * 40);
    }
    g.globalAlpha = 1;

    // Hurt: a red pulse at the edges.
    const bite = recent("moth-bite", 0.6)[0];
    if (bite && (bite.data as { amount?: number }).amount) {
      const k = 1 - (time - bite.time) / 0.6;
      const edge = g.createRadialGradient(480, 270, 200, 480, 270, 560);
      edge.addColorStop(0, "rgba(226, 85, 63, 0)");
      edge.addColorStop(1, `rgba(226, 85, 63, ${0.45 * k})`);
      g.fillStyle = edge;
      g.fillRect(0, 0, view.width, view.height);
    }

    // A refused move says why, for a moment.
    const refused = recent("refuse", 1.6).at(-1);
    if (refused && s.message) {
      const k = Math.min(1, (1.6 - (time - refused.time)) * 2);
      g.globalAlpha = k;
      g.font = "700 17px Cinzel, serif";
      const w = g.measureText(s.message).width + 40;
      g.fillStyle = "rgba(18, 13, 31, 0.85)";
      g.beginPath();
      g.roundRect(480 - w / 2, 186, w, 34, 17);
      g.fill();
      g.fillStyle = "#e8b64c";
      g.fillText(s.message, 480, 204);
      g.globalAlpha = 1;
    }

    // The end of the duel.
    if (world.won || world.lost) {
      const end = recent(world.won ? "win" : "gameover", 99).at(-1);
      const k = end ? Math.min(1, (time - end.time) / 0.8) : 1;
      g.fillStyle = `rgba(18, 13, 31, ${0.78 * k})`;
      g.fillRect(0, 0, view.width, view.height);
      g.globalAlpha = k;
      g.font = "700 46px Cinzel, serif";
      g.fillStyle = world.won ? "#e8b64c" : "#e2553f";
      g.shadowColor = g.fillStyle;
      g.shadowBlur = 24;
      g.fillText(world.won ? "The Moth is banished" : "Your lantern goes out", 480, 236);
      g.shadowBlur = 0;
      g.font = "700 18px Cinzel, serif";
      g.fillStyle = "#f3e6c4";
      g.fillText(world.won ? `Turn ${s.turn} · ${s.hp} life left` : `The Moth had ${s.foe} left`, 480, 292);
      g.fillStyle = "#b9a3e3";
      g.fillText(view.touch ? "Tap Restart to duel again" : "Press R to duel again", 480, 330);
      g.globalAlpha = 1;
    }
    g.restore();
  },
} satisfies Script;
