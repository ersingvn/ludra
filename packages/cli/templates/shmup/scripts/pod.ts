import type { Script } from "@ludra/core";

/** Far above the world: the shooter's "range" keeps a pod that isn't earned yet silent. */
const PARKED = -5000;

/**
 * A wing pod: once the ship has params.rank pods (ship.ts counts aurora cores), it flies at one
 * side of the ship (params.side, -1 left or 1 right) and fires with it (its shooter's trigger is
 * "action"). Until then it waits far off screen.
 */
export default {
  update({ self, world, params }) {
    const ship = world.get(params.ship as string);
    if (!ship || ((ship.state.pods as number) ?? 0) < (params.rank as number)) {
      self.state.docked = false;
      self.y = PARKED;
      return;
    }
    const tx = ship.x + (params.side as number) * 26;
    const ty = ship.y + 8;
    if (!self.state.docked) {
      // Arrive from just behind the ship rather than from the parking spot.
      self.x = ship.x;
      self.y = ship.y + 30;
      self.state.docked = true;
    }
    self.x += (tx - self.x) * 0.3;
    self.y += (ty - self.y) * 0.3;
  },
  draw({ g, self, time }) {
    if (self.y < -100) return;
    g.globalCompositeOperation = "lighter";
    const glow = g.createRadialGradient(self.x, self.y, 0, self.x, self.y, 18);
    glow.addColorStop(0, "rgba(60, 240, 180, 0.7)");
    glow.addColorStop(1, "rgba(60, 240, 180, 0)");
    g.fillStyle = glow;
    g.fillRect(self.x - 18, self.y - 18, 36, 36);
    g.globalCompositeOperation = "source-over";
    g.strokeStyle = "#3cf0b4";
    g.lineWidth = 2;
    g.beginPath();
    g.arc(self.x, self.y, 7, time * 4, time * 4 + Math.PI * 1.5);
    g.stroke();
    g.fillStyle = "#fff4d6";
    g.beginPath();
    g.arc(self.x, self.y, 3.5, 0, Math.PI * 2);
    g.fill();
  },
} satisfies Script;
