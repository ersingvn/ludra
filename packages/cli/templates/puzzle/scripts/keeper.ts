import type { Script } from "@ludra/core";

const DIRECTIONS = [
  { action: "left", dx: -1, dy: 0 },
  { action: "right", dx: 1, dy: 0 },
  { action: "up", dx: 0, dy: -1 },
  { action: "down", dx: 0, dy: 1 },
] as const;

/**
 * The harbour keeper (the player). The grid moves it; this script only notices walking into a
 * wall, which the grid lets pass in silence, and fires "thud" so the scene can answer it.
 * (Walking into a crate that won't budge is the grid's own "bump".)
 */
export default {
  update({ self, world, input }) {
    const grid = world.grid!;
    const moves = grid.moves;
    const cell = grid.cellOf(self)!;
    const center = grid.center(cell.col, cell.row);
    const standing = self.x === center.x && self.y === center.y;
    if (standing && moves === Number(self.state.moves ?? 0)) {
      for (const d of DIRECTIONS) {
        if (input.pressed(d.action) && grid.wall(cell.col + d.dx, cell.row + d.dy)) world.emit("thud", { dx: d.dx, dy: d.dy });
      }
    }
    self.state.moves = moves;
  },

  draw({ g, self, time, recent }) {
    // A warm lantern glow around the keeper, so it is the first thing the eye finds.
    g.save();
    g.globalCompositeOperation = "lighter";
    const light = g.createRadialGradient(self.x, self.y, 4, self.x, self.y, 70);
    light.addColorStop(0, "rgba(255, 183, 3, 0.1)");
    light.addColorStop(1, "rgba(255, 183, 3, 0)");
    g.fillStyle = light;
    g.fillRect(self.x - 70, self.y - 70, 140, 140);
    g.restore();
    // A wobble when it walks into a wall.
    const thud = recent("thud", 0.25).at(-1);
    if (thud) {
      const k = 1 - (time - thud.time) / 0.25;
      g.strokeStyle = `rgba(241, 250, 238, ${0.7 * k})`;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(self.x, self.y, 26 + (1 - k) * 10, 0, Math.PI * 2);
      g.stroke();
    }
  },
} satisfies Script;
