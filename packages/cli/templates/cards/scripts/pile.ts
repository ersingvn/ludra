import type { DrawContext, Script } from "@ludra/core";

/**
 * Paints where a pile lies: a gilded outline and its name and count. The lantern (the "altar"
 * pile, where cards are played) is a pool of light that brightens when a card is played in it.
 */
export default {
  draw({ g, self, world, time, recent, params }: DrawContext) {
    const name = String(params.label ?? "");
    const pile = world.deck(self.id);
    g.save();
    if (self.id === "altar") {
      const cx = 480;
      const cy = self.y;
      const flash = recent("scorch", 0.6).length + recent("shield-up", 0.6).length + recent("kindle", 0.6).length > 0 ? 0.25 : 0;
      const pulse = 0.5 + 0.08 * Math.sin(time * 2.3) + 0.04 * Math.sin(time * 7.1) + flash;
      const light = g.createRadialGradient(cx, cy, 10, cx, cy, 190);
      light.addColorStop(0, `rgba(232, 182, 76, ${0.42 * pulse})`);
      light.addColorStop(0.55, `rgba(226, 85, 63, ${0.1 * pulse})`);
      light.addColorStop(1, "rgba(226, 85, 63, 0)");
      g.fillStyle = light;
      g.fillRect(cx - 200, cy - 200, 400, 400);
      // The lantern's ring on the table.
      g.strokeStyle = `rgba(232, 182, 76, ${0.35 + flash})`;
      g.lineWidth = 2;
      g.setLineDash([3, 7]);
      g.beginPath();
      g.ellipse(cx, cy, 150, 82, 0, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
      if (pile.size === 0 && !world.pointer.down) {
        g.font = "700 15px Cinzel, serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillStyle = "rgba(243, 230, 196, 0.55)";
        g.fillText("Lay cards in the lantern", cx, cy);
      }
      g.restore();
      return;
    }
    if (self.id === "hand") {
      g.restore();
      return;
    }
    // A slot for the deck or the ashes.
    g.strokeStyle = "rgba(232, 182, 76, 0.45)";
    g.lineWidth = 1.5;
    g.setLineDash([5, 5]);
    g.beginPath();
    g.roundRect(self.x - 46, self.y - 63, 92, 126, 9);
    g.stroke();
    g.setLineDash([]);
    g.font = "700 14px Cinzel, serif";
    g.textAlign = "center";
    g.textBaseline = "top";
    g.fillStyle = "#e8b64c";
    g.fillText(`${name.toUpperCase()}  ${pile.size}`, self.x, self.y + 72);
    g.restore();
  },
} satisfies Script;
