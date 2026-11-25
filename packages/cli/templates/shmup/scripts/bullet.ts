import type { Script } from "@ludra/core";

/**
 * Draws a shot. Presentation only: the projectile and damage components do the work.
 * params.orb draws a round enemy bullet of that radius (a white core in a colored glow, so
 * danger reads at a glance); otherwise a lance params.length long along its flight.
 */
export default {
  draw({ g, self, params, time }) {
    const color = params.color as string;
    g.globalCompositeOperation = "lighter";
    if (params.orb) {
      const r = params.orb as number;
      const pulse = 1 + 0.15 * Math.sin(time * 18 + self.x);
      const glow = g.createRadialGradient(self.x, self.y, 0, self.x, self.y, r * 2.6 * pulse);
      glow.addColorStop(0, color);
      glow.addColorStop(1, "rgba(255, 61, 127, 0)");
      g.fillStyle = glow;
      g.beginPath();
      g.arc(self.x, self.y, r * 2.6 * pulse, 0, Math.PI * 2);
      g.fill();
      g.globalCompositeOperation = "source-over";
      g.fillStyle = color;
      g.beginPath();
      g.arc(self.x, self.y, r, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#fff4d6";
      g.beginPath();
      g.arc(self.x, self.y, r * 0.5, 0, Math.PI * 2);
      g.fill();
      return;
    }
    const length = params.length as number;
    const speed = Math.hypot(self.vx, self.vy) || 1;
    const dx = self.vx / speed;
    const dy = self.vy / speed;
    g.lineCap = "round";
    g.strokeStyle = color;
    g.shadowColor = color;
    g.shadowBlur = 12;
    g.lineWidth = (params.width as number) + 3;
    g.globalAlpha = 0.5;
    g.beginPath();
    g.moveTo(self.x - dx * length * 1.4, self.y - dy * length * 1.4);
    g.lineTo(self.x + dx * length * 0.5, self.y + dy * length * 0.5);
    g.stroke();
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
    g.shadowBlur = 0;
    g.strokeStyle = "#fff4d6";
    g.lineWidth = params.width as number;
    g.beginPath();
    g.moveTo(self.x - dx * length * 0.6, self.y - dy * length * 0.6);
    g.lineTo(self.x + dx * length * 0.5, self.y + dy * length * 0.5);
    g.stroke();
  },
} satisfies Script;
