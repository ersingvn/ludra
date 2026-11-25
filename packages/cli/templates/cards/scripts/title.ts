import type { DrawContext, Script } from "@ludra/core";

/** The title card: the name in gold, a moth circling a lantern, and how to play in one line. */
export default {
  drawUI({ g, time }: DrawContext) {
    g.save();
    const fade = Math.min(1, time / 1.2);
    g.globalAlpha = fade;

    // The lantern.
    const cx = 480;
    const cy = 150;
    const glow = g.createRadialGradient(cx, cy, 4, cx, cy, 120);
    glow.addColorStop(0, `rgba(232, 182, 76, ${0.55 + 0.08 * Math.sin(time * 6)})`);
    glow.addColorStop(1, "rgba(232, 182, 76, 0)");
    g.fillStyle = glow;
    g.fillRect(cx - 130, cy - 130, 260, 260);
    g.strokeStyle = "#e8b64c";
    g.lineWidth = 3;
    g.beginPath();
    g.roundRect(cx - 18, cy - 22, 36, 46, 8);
    g.stroke();
    g.beginPath();
    g.moveTo(cx - 10, cy - 22);
    g.quadraticCurveTo(cx, cy - 40, cx + 10, cy - 22);
    g.stroke();
    g.fillStyle = "#f3e6c4";
    g.shadowColor = "#e8b64c";
    g.shadowBlur = 16;
    g.beginPath();
    g.ellipse(cx, cy + 2, 7, 12 + Math.sin(time * 9) * 1.5, 0, 0, Math.PI * 2);
    g.fill();
    g.shadowBlur = 0;

    // A moth circling it.
    const a = time * 1.4;
    const mx = cx + Math.cos(a) * 70;
    const my = cy + Math.sin(a * 2) * 22 - 6;
    const flap = 0.55 + 0.45 * Math.abs(Math.sin(time * 14));
    g.fillStyle = "#b9a3e3";
    for (const side of [-1, 1]) {
      g.beginPath();
      g.ellipse(mx + side * 7 * flap, my, 8 * flap, 5, side * 0.5, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = "#3b2a55";
    g.beginPath();
    g.ellipse(mx, my, 2, 5, 0, 0, Math.PI * 2);
    g.fill();

    // The name.
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = "700 64px Cinzel, serif";
    g.fillStyle = "#e8b64c";
    g.shadowColor = "rgba(232, 182, 76, 0.6)";
    g.shadowBlur = 20;
    g.fillText("Moth & Lantern", 480, 262);
    g.shadowBlur = 0;
    g.font = "700 18px Cinzel, serif";
    g.fillStyle = "#b9a3e3";
    g.fillText("A duel by candlelight", 480, 312);
    g.font = "700 14px Cinzel, serif";
    g.fillStyle = "rgba(243, 230, 196, 0.7)";
    g.fillText("Deal your hand · drag cards into the lantern · end your turn before the Moth bites", 480, 476);
    g.restore();
  },
} satisfies Script;
