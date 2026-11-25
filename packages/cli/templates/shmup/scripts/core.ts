import type { Script } from "@ludra/core";

/**
 * An aurora core dropped by a carrier: it floats down for a moment, then flies to the ship
 * (the item component gives it to the ship on touch; ship.ts turns it into a wing pod).
 */
export default {
  start({ self, world }) {
    self.state.born = world.time;
  },
  update({ self, world, params }) {
    const ship = world.player();
    if (world.time - (self.state.born as number) < 0.5 || !ship) {
      self.vx = 0;
      self.vy = 70;
    } else {
      const dx = ship.x - self.x;
      const dy = ship.y - self.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const speed = params.speed as number;
      self.vx = (dx / d) * speed;
      self.vy = (dy / d) * speed;
    }
    if (self.y > world.height + 40) world.destroy(self);
  },
  draw({ g, self, time }) {
    g.globalCompositeOperation = "lighter";
    const r = 9 + Math.sin(time * 8) * 2;
    const glow = g.createRadialGradient(self.x, self.y, 0, self.x, self.y, r * 3);
    glow.addColorStop(0, "rgba(60, 240, 180, 0.9)");
    glow.addColorStop(1, "rgba(60, 240, 180, 0)");
    g.fillStyle = glow;
    g.fillRect(self.x - r * 3, self.y - r * 3, r * 6, r * 6);
    g.globalCompositeOperation = "source-over";
    g.save();
    g.translate(self.x, self.y);
    g.rotate(time * 3);
    g.fillStyle = "#3cf0b4";
    g.strokeStyle = "#fff4d6";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, -9);
    g.lineTo(7, 0);
    g.lineTo(0, 9);
    g.lineTo(-7, 0);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
  },
} satisfies Script;
