import type { DrawContext, Script } from "@ludra/core";

/**
 * A card. A click on a card in your hand lays it in the lantern (rules.ts decides whether that is
 * allowed); dragging it there does the same. The rest only paints: parchment, a gold rim, the cost
 * in a gem, an icon and one line of what it does, a lift under the pointer, a tilt while dragged,
 * a glide into place and a flip when it turns over.
 */

const KIND: Record<string, { color: string; line: (n: number) => string }> = {
  strike: { color: "#e2553f", line: (n) => `${n} fire` },
  ward: { color: "#6fd3c7", line: (n) => `${n} shield` },
  draw: { color: "#e8b64c", line: (n) => `Draw ${n}` },
};
const POWER: Record<string, number> = { Ember: 6, Flare: 13, Lantern: 22, Veil: 6, Wick: 2 };

type G = CanvasRenderingContext2D;

/** The card size in the scene (card.width, card.height). */
const W = 84;
const H = 118;

function icon(g: G, face: string, color: string, time: number): void {
  g.save();
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineWidth = 2.5;
  g.lineCap = "round";
  const flicker = 1 + Math.sin(time * 9) * 0.06;
  if (face === "Ember" || face === "Flare") {
    // A flame; Flare's is doubled.
    const flame = (dx: number, s: number) => {
      g.beginPath();
      g.moveTo(dx, 16 * s);
      g.bezierCurveTo(dx - 14 * s, 10 * s, dx - 12 * s, -6 * s, dx, -20 * s * flicker);
      g.bezierCurveTo(dx + 12 * s, -6 * s, dx + 14 * s, 10 * s, dx, 16 * s);
      g.fill();
    };
    if (face === "Flare") {
      flame(-9, 0.8);
      flame(9, 0.8);
    } else flame(0, 1);
    g.fillStyle = "#f3e6c4";
    g.beginPath();
    g.ellipse(face === "Flare" ? -9 : 0, 8, 4, 7, 0, 0, Math.PI * 2);
    g.fill();
  } else if (face === "Lantern") {
    g.beginPath();
    g.roundRect(-12, -12, 24, 28, 5);
    g.stroke();
    g.beginPath();
    g.moveTo(-6, -12);
    g.quadraticCurveTo(0, -24, 6, -12);
    g.stroke();
    g.shadowColor = color;
    g.shadowBlur = 10;
    g.beginPath();
    g.ellipse(0, 3, 5, 8 * flicker, 0, 0, Math.PI * 2);
    g.fill();
  } else if (face === "Veil") {
    g.beginPath();
    g.moveTo(0, -20);
    g.lineTo(16, -12);
    g.quadraticCurveTo(16, 10, 0, 20);
    g.quadraticCurveTo(-16, 10, -16, -12);
    g.closePath();
    g.globalAlpha = 0.3;
    g.fill();
    g.globalAlpha = 1;
    g.stroke();
    g.beginPath();
    g.moveTo(0, -12);
    g.lineTo(0, 12);
    g.stroke();
  } else {
    // Wick: a candle.
    g.beginPath();
    g.roundRect(-7, -4, 14, 22, 3);
    g.stroke();
    g.beginPath();
    g.moveTo(0, -4);
    g.lineTo(0, -9);
    g.stroke();
    g.shadowColor = color;
    g.shadowBlur = 10;
    g.beginPath();
    g.ellipse(0, -15, 4, 7 * flicker, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

function face(g: G, c: { face: string; suit: string; rank: number }, w: number, h: number, time: number, playable: boolean): void {
  const kind = KIND[c.suit] ?? KIND.strike!;
  const paper = g.createLinearGradient(0, -h / 2, 0, h / 2);
  paper.addColorStop(0, "#f3e6c4");
  paper.addColorStop(1, "#dcc79a");
  g.fillStyle = paper;
  g.beginPath();
  g.roundRect(-w / 2, -h / 2, w, h, 8);
  g.fill();
  // Gold rim, brighter when it can be played now.
  g.strokeStyle = playable ? "#e8b64c" : "#a8823a";
  g.lineWidth = playable ? 3 : 2;
  g.beginPath();
  g.roundRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 6, 6);
  g.stroke();
  // A wash of the kind's color behind the icon.
  const wash = g.createRadialGradient(0, -12, 2, 0, -12, 30);
  wash.addColorStop(0, `${kind.color}55`);
  wash.addColorStop(1, `${kind.color}00`);
  g.fillStyle = wash;
  g.beginPath();
  g.arc(0, -12, 30, 0, Math.PI * 2);
  g.fill();
  g.save();
  g.translate(0, -12);
  icon(g, c.face, kind.color, time);
  g.restore();
  // Name.
  g.fillStyle = "#2a1d3f";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = "700 13px Cinzel, serif";
  g.fillText(c.face.toUpperCase(), 0, h / 2 - 37, w - 12);
  g.fillStyle = "rgba(42, 29, 63, 0.35)";
  g.fillRect(-w / 2 + 16, h / 2 - 28, w - 32, 1);
  // Effect.
  g.font = "700 12px Cinzel, serif";
  g.fillStyle = kind.color === "#e8b64c" ? "#8a5a12" : kind.color === "#6fd3c7" ? "#1f6e66" : "#a8321f";
  g.fillText(kind.line(POWER[c.face] ?? 0), 0, h / 2 - 18);
  // Cost gem.
  g.fillStyle = "#2a1d3f";
  g.beginPath();
  g.arc(-w / 2 + 13, -h / 2 + 14, 10, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = "#e8b64c";
  g.lineWidth = 1.5;
  g.stroke();
  g.fillStyle = "#e8b64c";
  g.font = "700 13px Cinzel, serif";
  g.fillText(String(c.rank), -w / 2 + 13, -h / 2 + 15);
}

function back(g: G, w: number, h: number, time: number): void {
  g.fillStyle = "#3b2a55";
  g.beginPath();
  g.roundRect(-w / 2, -h / 2, w, h, 8);
  g.fill();
  g.strokeStyle = "#e8b64c";
  g.lineWidth = 1.5;
  g.beginPath();
  g.roundRect(-w / 2 + 5, -h / 2 + 5, w - 10, h - 10, 5);
  g.stroke();
  // A small moth sigil.
  g.fillStyle = "rgba(232, 182, 76, 0.8)";
  for (const side of [-1, 1]) {
    g.beginPath();
    g.ellipse(side * 10, -4, 10, 14, side * 0.5, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = "#2a1d3f";
  g.beginPath();
  g.ellipse(0, 0, 3, 13, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = `rgba(185, 163, 227, ${0.15 + 0.05 * Math.sin(time * 2)})`;
  g.beginPath();
  g.arc(0, -2, 26, 0, Math.PI * 2);
  g.fill();
}

export default {
  click({ self, world }) {
    if (world.deck("hand").has(self)) world.deck("altar").put(self);
  },

  draw({ g, self, world, time, local }: DrawContext) {
    const c = self.card!;
    const over = world.pointer.over?.id === self.id;
    const dragging = over && world.pointer.down && (Math.abs(self.x - (local.tx as number)) > 1 || Math.abs(self.y - (local.ty as number)) > 1 || local.dragging === true);
    // Glide toward where the card is; follow the pointer exactly while dragged.
    if (local.x === undefined || dragging) {
      local.x = self.x;
      local.y = self.y;
    } else {
      local.x = (local.x as number) + (self.x - (local.x as number)) * 0.28;
      local.y = (local.y as number) + (self.y - (local.y as number)) * 0.28;
    }
    local.dragging = dragging;
    const vx = self.x - ((local.tx as number) ?? self.x);
    local.tx = self.x;
    local.ty = self.y;
    local.tilt = ((local.tilt as number) ?? 0) * 0.8 + (dragging ? Math.max(-0.25, Math.min(0.25, vx * 0.02)) : 0) * 0.2;

    // Flip: squash to nothing and back when it turns over.
    if (local.up === undefined) local.up = c.up;
    if (local.up !== c.up) {
      local.up = c.up;
      local.flipAt = time;
    }
    const p = local.flipAt === undefined ? 1 : Math.min(1, (time - (local.flipAt as number)) / 0.22);
    const squash = Math.abs(Math.cos(p * Math.PI));
    const showUp = p < 0.5 ? !c.up : c.up;

    const inHand = world.deck("hand").has(self);
    const rules = world.get("rules")?.state as { energy?: number; phase?: string } | undefined;
    const playable = inHand && rules?.phase === "you" && c.rank <= (rules.energy ?? 0);
    const lift = dragging ? 16 : over && inHand ? 14 : 0;

    g.save();
    g.translate(local.x as number, (local.y as number) - lift);
    g.rotate(local.tilt as number);
    // Shadow on the felt.
    g.save();
    g.fillStyle = `rgba(0, 0, 0, ${lift > 0 ? 0.32 : 0.22})`;
    g.filter = "blur(4px)";
    g.beginPath();
    g.roundRect(-W / 2 + 3, -H / 2 + 4 + lift * 0.7, W, H, 8);
    g.fill();
    g.restore();
    g.scale(Math.max(0.04, squash), 1);
    if (playable) {
      // A halo behind a card you can afford now.
      g.save();
      g.shadowColor = "rgba(232, 182, 76, 0.9)";
      g.shadowBlur = 12 + Math.sin(time * 3) * 5;
      g.fillStyle = "#e8b64c";
      g.beginPath();
      g.roundRect(-W / 2, -H / 2, W, H, 8);
      g.fill();
      g.restore();
    }
    if (showUp) face(g, c, W, H, time, playable);
    else back(g, W, H, time);
    g.restore();
  },
} satisfies Script;
