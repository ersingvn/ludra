import type { Script } from "@ludra/core";

/**
 * The Aurora Warden. Its phases follow its health: a turning ring of petals, then (below two
 * thirds) a fast spiral, then (below one third) a dense ring and an aimed fan together. An entity
 * has one shooter and phase 3 fires two patterns at once, so each pattern is its own cannon entity
 * (cannon.ts) that rides on the boss while its phase lasts. (One pattern at a time could be a single
 * shooter that the script retunes: self.shooter.pattern, rate, projectile.) Fires "phase" (phase 2 and 3).
 *
 * It flies in from above to params.top (default 130), then sways from side to side, faster as it weakens.
 */
export default {
  update({ self, world, params }) {
    const top = (params.top as number | undefined) ?? 130;
    if (self.y < top) {
      self.vx = 0;
      self.vy = 90;
    } else {
      self.vy = 0;
      const dir = (self.state.dir as number | undefined) ?? 1;
      const next = self.x > 340 ? -1 : self.x < 140 ? 1 : dir;
      self.state.dir = next;
      self.vx = next * (40 + 25 * ((self.state.phase as number | undefined) ?? 1));
    }
    const health = self.health ?? 0;
    const max = self.maxHealth ?? 1;
    const phase = health * 3 > max * 2 ? 1 : health * 3 > max ? 2 : 3;
    if (phase === self.state.phase) return;
    if (self.state.phase !== undefined) world.emit("phase", { phase });
    self.state.phase = phase;
  },
  draw({ g, self, time, recent }) {
    const hit = recent("hit", 0.1).some((e) => e.entity === self.id);
    const rage = (self.state.phase as number) === 3 ? 1 : 0;
    const { x, y } = self;
    const beat = Math.sin(time * 3) * 6;

    // Aurora wings: violet sails edged in green, beating slowly.
    g.globalCompositeOperation = "lighter";
    for (const side of [-1, 1]) {
      const wing = g.createLinearGradient(x, y, x + side * 90, y);
      wing.addColorStop(0, "rgba(138, 125, 255, 0.85)");
      wing.addColorStop(1, rage ? "rgba(255, 61, 127, 0.2)" : "rgba(60, 240, 180, 0.2)");
      g.fillStyle = wing;
      g.beginPath();
      g.moveTo(x + side * 14, y - 10);
      g.quadraticCurveTo(x + side * 70, y - 46 - beat, x + side * 92, y - 4 + beat);
      g.quadraticCurveTo(x + side * 60, y + 8, x + side * 76, y + 34 + beat);
      g.quadraticCurveTo(x + side * 40, y + 30, x + side * 14, y + 14);
      g.closePath();
      g.fill();
    }
    g.globalCompositeOperation = "source-over";

    // The armored body.
    const body = g.createLinearGradient(0, y - 30, 0, y + 30);
    body.addColorStop(0, hit ? "#fff4d6" : "#5a2f6e");
    body.addColorStop(1, hit ? "#ffd36e" : "#1d1030");
    g.fillStyle = body;
    g.strokeStyle = "#ff8a3d";
    g.lineWidth = 2.5;
    g.shadowColor = "#ff3d7f";
    g.shadowBlur = 18;
    g.beginPath();
    g.moveTo(x, y - 32);
    g.lineTo(x + 26, y - 10);
    g.lineTo(x + 20, y + 20);
    g.lineTo(x, y + 32);
    g.lineTo(x - 20, y + 20);
    g.lineTo(x - 26, y - 10);
    g.closePath();
    g.fill();
    g.stroke();
    g.shadowBlur = 0;

    // The eye, bigger and hotter in the last phase.
    const r = 9 + rage * 3 + Math.sin(time * 6) * 1.5;
    g.globalCompositeOperation = "lighter";
    const glow = g.createRadialGradient(x, y, 0, x, y, r * 4);
    glow.addColorStop(0, "rgba(255, 61, 127, 1)");
    glow.addColorStop(1, "rgba(255, 61, 127, 0)");
    g.fillStyle = glow;
    g.fillRect(x - r * 4, y - r * 4, r * 8, r * 8);
    g.globalCompositeOperation = "source-over";
    g.fillStyle = "#ff3d7f";
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#fff4d6";
    g.beginPath();
    g.arc(x, y, r * 0.4, 0, Math.PI * 2);
    g.fill();
  },
} satisfies Script;
