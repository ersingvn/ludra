import type { DrawContext, Script } from "@ludra/core";

/**
 * A button in the game's look: dark plum, a gold rim and engraved capitals. A click asks the
 * rules for something through world.flags.ask (params.ask: "deal", "end"); the ui component's
 * own goto and emit do the rest. params.glow makes it breathe while it is the thing to press.
 */

const ANCHOR: Record<string, [number, number]> = {
  "top-left": [0, 0],
  top: [0.5, 0],
  "top-right": [1, 0],
  left: [0, 0.5],
  center: [0.5, 0.5],
  right: [1, 0.5],
  "bottom-left": [0, 1],
  bottom: [0.5, 1],
  "bottom-right": [1, 1],
};

export default {
  click({ world, params }) {
    if (typeof params.ask === "string") world.flags.ask = params.ask;
  },

  drawUI({ g, self, world, time, view, params }: DrawContext) {
    const ui = self.ui as unknown as { anchor: string; x: number; y: number; width: number; height: number; text: string; enabled: boolean; visible: boolean; size: number };
    if (!ui.visible) return;
    const [ax, ay] = ANCHOR[ui.anchor] ?? [0, 0];
    const x = ax * view.width + ui.x - ax * ui.width;
    const y = ay * view.height + ui.y - ay * ui.height;
    const hover = ui.enabled && world.pointer.over?.id === self.id;
    const down = hover && world.pointer.down;
    g.save();
    g.globalAlpha = ui.enabled ? 1 : 0.4;
    if (params.glow && ui.enabled) {
      g.shadowColor = "rgba(232, 182, 76, 0.85)";
      g.shadowBlur = 14 + Math.sin(time * 3) * 6;
    }
    const fill = g.createLinearGradient(0, y, 0, y + ui.height);
    fill.addColorStop(0, hover ? "#4a3569" : "#3b2a55");
    fill.addColorStop(1, "#2a1d3f");
    g.fillStyle = fill;
    g.beginPath();
    g.roundRect(x, y + (down ? 2 : 0), ui.width, ui.height, 12);
    g.fill();
    g.shadowBlur = 0;
    g.strokeStyle = hover ? "#f3e6c4" : "#e8b64c";
    g.lineWidth = 2;
    g.stroke();
    g.strokeStyle = "rgba(232, 182, 76, 0.35)";
    g.lineWidth = 1;
    g.beginPath();
    g.roundRect(x + 4, y + 4 + (down ? 2 : 0), ui.width - 8, ui.height - 8, 9);
    g.stroke();
    g.fillStyle = "#f3e6c4";
    g.font = `700 ${ui.size}px Cinzel, serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(ui.text.toUpperCase(), x + ui.width / 2, y + ui.height / 2 + 1 + (down ? 2 : 0));
    g.restore();
  },
} satisfies Script;
