import type { Script } from "@ludra/core";

/**
 * The player's ship. The shooter, health and topdown components fly and fight; this script is the
 * power curve: every aurora core picked up brings a wing pod (two at most, pod-left and pod-right), and after that a core
 * heals one point and is worth 100. Fires "powerup". Draws the ship, its flame and its hitbox.
 */
export default {
  start({ self }) {
    self.state.cores = 0;
    self.state.pods = 0;
  },
  update({ self, world }) {
    const cores = world.items.get("core");
    while ((self.state.cores as number) < cores) {
      self.state.cores = (self.state.cores as number) + 1;
      const pods = self.state.pods as number;
      if (pods < 2) {
        // pod.ts flies a pod beside the ship once its rank is reached.
        self.state.pods = pods + 1;
      } else {
        world.heal(self, 1);
        world.score += 100;
      }
      world.emit("powerup", { pods: self.state.pods });
    }
  },
  draw({ g, self, time, recent }) {
    // Blink while the hit's grace time lasts.
    const hit = recent("hit", 1.2).filter((e) => e.entity === self.id).at(-1);
    if (hit && Math.floor((time - hit.time) * 16) % 2 === 0) return;
    const { x, y } = self;

    // Engine flame, flickering.
    const flame = 12 + Math.sin(time * 40) * 3 + Math.sin(time * 23) * 2;
    g.globalCompositeOperation = "lighter";
    const fire = g.createLinearGradient(0, y + 8, 0, y + 8 + flame);
    fire.addColorStop(0, "rgba(255, 244, 214, 0.95)");
    fire.addColorStop(0.4, "rgba(255, 211, 110, 0.8)");
    fire.addColorStop(1, "rgba(255, 138, 61, 0)");
    g.fillStyle = fire;
    g.beginPath();
    g.moveTo(x - 5, y + 8);
    g.lineTo(x + 5, y + 8);
    g.lineTo(x, y + 8 + flame);
    g.closePath();
    g.fill();
    const halo = g.createRadialGradient(x, y, 0, x, y, 34);
    halo.addColorStop(0, "rgba(255, 211, 110, 0.35)");
    halo.addColorStop(1, "rgba(255, 211, 110, 0)");
    g.fillStyle = halo;
    g.fillRect(x - 34, y - 34, 68, 68);
    g.globalCompositeOperation = "source-over";

    // The hull: a gold lance with swept wings, lit from above.
    const body = g.createLinearGradient(0, y - 20, 0, y + 12);
    body.addColorStop(0, "#fff4d6");
    body.addColorStop(0.5, "#ffd36e");
    body.addColorStop(1, "#ff8a3d");
    g.fillStyle = body;
    g.shadowColor = "#ffd36e";
    g.shadowBlur = 14;
    g.beginPath();
    g.moveTo(x, y - 20);
    g.lineTo(x + 5, y - 6);
    g.lineTo(x + 17, y + 8);
    g.lineTo(x + 6, y + 6);
    g.lineTo(x + 4, y + 11);
    g.lineTo(x - 4, y + 11);
    g.lineTo(x - 6, y + 6);
    g.lineTo(x - 17, y + 8);
    g.lineTo(x - 5, y - 6);
    g.closePath();
    g.fill();
    g.shadowBlur = 0;
    g.strokeStyle = "#13254f";
    g.lineWidth = 1;
    g.stroke();
    // Cockpit.
    g.fillStyle = "#13254f";
    g.beginPath();
    g.ellipse(x, y - 6, 2.5, 5, 0, 0, Math.PI * 2);
    g.fill();
    // The hitbox, shown: a player dodges with it, not with the wings.
    g.fillStyle = "#fff4d6";
    g.strokeStyle = "#ff8a3d";
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(x, y + 1, 3, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  },
} satisfies Script;
