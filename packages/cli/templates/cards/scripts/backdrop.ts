import type { DrawContext, Script } from "@ludra/core";

/**
 * The room: midnight plum, an oval table of felt with a gold inlay, warm light from above and
 * dust motes drifting through it. Motes come from a hash, so they never jitter between frames.
 */

const hash = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

export default {
  draw({ g, time, params }: DrawContext) {
    const W = 960;
    const H = 540;
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#120d1f");
    sky.addColorStop(1, "#2a1d3f");
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);

    // The table.
    const felt = g.createRadialGradient(480, 300, 40, 480, 300, 520);
    felt.addColorStop(0, "#3b2a55");
    felt.addColorStop(1, "#2a1d3f");
    g.fillStyle = felt;
    g.beginPath();
    g.ellipse(480, 310, 470, 250, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "rgba(232, 182, 76, 0.45)";
    g.lineWidth = 2;
    g.beginPath();
    g.ellipse(480, 310, 452, 234, 0, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = "rgba(232, 182, 76, 0.18)";
    g.lineWidth = 1;
    g.beginPath();
    g.ellipse(480, 310, 440, 224, 0, 0, Math.PI * 2);
    g.stroke();
    // Corner flourishes of the inlay.
    for (const [x, y, r] of [[480, 78, 0], [480, 542, Math.PI]] as const) {
      g.save();
      g.translate(x, y);
      g.rotate(r);
      g.strokeStyle = "rgba(232, 182, 76, 0.4)";
      g.beginPath();
      g.moveTo(-60, 4);
      g.quadraticCurveTo(-30, -10, 0, 4);
      g.quadraticCurveTo(30, -10, 60, 4);
      g.stroke();
      g.restore();
    }

    // Light from the lantern above.
    const light = g.createRadialGradient(480, params.title ? 250 : 180, 20, 480, 250, 460);
    light.addColorStop(0, "rgba(232, 182, 76, 0.16)");
    light.addColorStop(1, "rgba(232, 182, 76, 0)");
    g.fillStyle = light;
    g.fillRect(0, 0, W, H);

    // Dust in the light.
    g.fillStyle = "#f3e6c4";
    for (let i = 0; i < 46; i++) {
      const x = (hash(i) * W + time * (6 + hash(i + 9) * 10)) % W;
      const y = (hash(i + 3) * H - time * (4 + hash(i + 5) * 8) + H * 4) % H;
      g.globalAlpha = 0.12 + 0.3 * hash(i + 7) * (0.6 + 0.4 * Math.sin(time * 1.3 + i));
      g.beginPath();
      g.arc(x, y, 0.8 + hash(i + 11) * 1.6, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
  },
} satisfies Script;
