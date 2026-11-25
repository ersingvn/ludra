import type { Script } from "@ludra/core";

/**
 * A berth on the floor. It notices when a crate or an ice block comes to rest on it and fires
 * "berthed" there (a chime and a burst in the scene's effects), and it glows while it holds one.
 * Undoing a push never counts as a landing: only a move forward does.
 */
export default {
  update({ self, world }) {
    const grid = world.grid!;
    const cell = grid.cellOf(self)!;
    const player = world.player();
    const held = grid.at(cell.col, cell.row).some((e) => e.id !== player?.id);
    const moves = grid.moves;
    if (held && !self.state.held && moves > Number(self.state.moves ?? 0)) world.emit("berthed", { col: cell.col, row: cell.row });
    self.state.held = held;
    self.state.moves = moves;
  },

  draw({ g, self, time, local }) {
    // Fade the glow in and out rather than switching it.
    const want = self.state.held ? 1 : 0;
    const glow = (local.glow = (Number(local.glow ?? 0) * 0.85 + want * 0.15));
    const pulse = 0.75 + 0.25 * Math.sin(time * 3 + self.x * 0.05);
    g.save();
    g.globalCompositeOperation = "lighter";
    const r = 30 + glow * 10;
    const light = g.createRadialGradient(self.x, self.y, 2, self.x, self.y, r);
    light.addColorStop(0, `rgba(255, 183, 3, ${0.18 + 0.5 * glow * pulse})`);
    light.addColorStop(1, "rgba(255, 183, 3, 0)");
    g.fillStyle = light;
    g.fillRect(self.x - r, self.y - r, r * 2, r * 2);
    g.restore();
  },
} satisfies Script;
