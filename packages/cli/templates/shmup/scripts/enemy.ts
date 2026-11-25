import type { DrawContext, Script } from "@ludra/core";

type G = DrawContext["g"];

/** A dark plum hull with a lighter rim: every enemy is built from it, lit by hot magenta. */
function hull(g: G, flash: number): void {
  const fill = g.createLinearGradient(0, -20, 0, 20);
  fill.addColorStop(0, flash > 0 ? "#fff4d6" : "#5a2f6e");
  fill.addColorStop(1, flash > 0 ? "#ffd36e" : "#1d1030");
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = "#ff8a3d";
  g.shadowColor = "#ff3d7f";
  g.shadowBlur = 10;
  g.stroke();
  g.shadowBlur = 0;
}

/** A glowing eye: what makes a shape read as a living enemy. */
function eye(g: G, x: number, y: number, r: number, time: number): void {
  g.globalCompositeOperation = "lighter";
  const glow = g.createRadialGradient(x, y, 0, x, y, r * 3);
  glow.addColorStop(0, "rgba(255, 61, 127, 0.9)");
  glow.addColorStop(1, "rgba(255, 61, 127, 0)");
  g.fillStyle = glow;
  g.fillRect(x - r * 3, y - r * 3, r * 6, r * 6);
  g.globalCompositeOperation = "source-over";
  g.fillStyle = "#ff3d7f";
  g.beginPath();
  g.arc(x, y, r * (0.85 + 0.15 * Math.sin(time * 9)), 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#fff4d6";
  g.beginPath();
  g.arc(x - r * 0.3, y - r * 0.3, r * 0.35, 0, Math.PI * 2);
  g.fill();
}

const SHAPES: Record<string, (g: G, time: number, flash: number) => void> = {
  /** A sharp arrowhead pointing where it flies. */
  dart(g, time, flash) {
    g.beginPath();
    g.moveTo(0, 13);
    g.lineTo(13, -9);
    g.lineTo(4, -5);
    g.lineTo(0, -12);
    g.lineTo(-4, -5);
    g.lineTo(-13, -9);
    g.closePath();
    hull(g, flash);
    eye(g, 0, 0, 3.5, time);
  },
  /** Crescent wings that beat. */
  swallow(g, time, flash) {
    const beat = Math.sin(time * 10) * 4;
    g.beginPath();
    g.moveTo(-18, -6 + beat);
    g.quadraticCurveTo(-8, 10, 0, 8);
    g.quadraticCurveTo(8, 10, 18, -6 + beat);
    g.quadraticCurveTo(8, 0, 0, -10);
    g.quadraticCurveTo(-8, 0, -18, -6 + beat);
    hull(g, flash);
    eye(g, 0, 0, 4, time);
  },
  /** A hexagonal lantern with three gun ports underneath. */
  lantern(g, time, flash) {
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      g.lineTo(Math.cos(a) * 22, Math.sin(a) * 20);
    }
    g.closePath();
    hull(g, flash);
    g.fillStyle = "#ff8a3d";
    for (const x of [-12, 0, 12]) g.fillRect(x - 2.5, 14, 5, 7);
    eye(g, 0, -2, 7, time);
  },
  /** A round barge carrying a mint aurora core: the thing to shoot for a power-up. */
  carrier(g, time, flash) {
    g.beginPath();
    g.ellipse(0, 0, 18, 15, 0, 0, Math.PI * 2);
    hull(g, flash);
    g.globalCompositeOperation = "lighter";
    const r = 7 + Math.sin(time * 5) * 1.5;
    const glow = g.createRadialGradient(0, 0, 0, 0, 0, r * 2.5);
    glow.addColorStop(0, "rgba(60, 240, 180, 0.95)");
    glow.addColorStop(1, "rgba(60, 240, 180, 0)");
    g.fillStyle = glow;
    g.fillRect(-r * 2.5, -r * 2.5, r * 5, r * 5);
    g.globalCompositeOperation = "source-over";
    g.fillStyle = "#3cf0b4";
    g.beginPath();
    g.moveTo(0, -r);
    g.lineTo(r * 0.7, 0);
    g.lineTo(0, r);
    g.lineTo(-r * 0.7, 0);
    g.closePath();
    g.fill();
  },
};

/** Draws an enemy by params.kind, turned toward where it flies, flashing white when hit. Presentation only. */
export default {
  draw({ g, self, params, time, recent }) {
    const hit = recent("hit", 0.12).some((e) => e.entity === self.id);
    const moving = Math.hypot(self.vx, self.vy) > 1;
    const angle = moving && params.kind !== "lantern" && params.kind !== "carrier" ? Math.atan2(self.vy, self.vx) - Math.PI / 2 : 0;
    g.save();
    g.translate(self.x, self.y);
    g.rotate(angle);
    (SHAPES[params.kind as string] ?? SHAPES.dart!)(g, time + self.x * 0.01, hit ? 1 : 0);
    g.restore();
  },
} satisfies Script;
