import type { Script } from "@ludra/core";

/** A stable pseudo-random number per index, so stars and snow don't jump between frames. */
function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Each berth's own colors: the sky, the aurora, the floor. */
const THEMES: Record<string, { sky: [string, string]; aurora: [string, string]; floor: [string, string]; line: string }> = {
  dock: { sky: ["#0d1b2a", "#1b3a55"], aurora: ["#7cf2c4", "#468faf"], floor: ["#3b2a22", "#2a1d18"], line: "#5a3a2e" },
  bay: { sky: ["#071420", "#1b4965"], aurora: ["#a9d6e5", "#7cf2c4"], floor: ["#1f5878", "#163f58"], line: "#6fb3d2" },
  aurora: { sky: ["#0b0820", "#2a1d55"], aurora: ["#b28dff", "#7cf2c4"], floor: ["#2b2350", "#1d1740"], line: "#6e5aa8" },
};

/**
 * Everything behind the puzzle: the night sky, the aurora, the dark water and floating ice, the
 * floor of the berth (planks on the dock, sheet ice in the bay) and falling snow. Presentation only.
 *
 * params: theme ("dock", "bay" or "aurora"), and the level's rectangle x, y, width, height.
 */
export default {
  draw({ g, world, time, params }) {
    const theme = THEMES[String(params.theme)] ?? THEMES.dock!;
    const w = world.width;
    const h = world.height;

    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, theme.sky[0]);
    sky.addColorStop(1, theme.sky[1]);
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);

    for (let i = 0; i < 90; i++) {
      g.globalAlpha = 0.3 + 0.6 * Math.abs(Math.sin(time * (0.4 + hash(i) * 1.2) + i));
      g.fillStyle = "#f1faee";
      g.fillRect(hash(i * 2 + 1) * w, hash(i * 3 + 7) * h * 0.6, i % 11 === 0 ? 2 : 1, i % 11 === 0 ? 2 : 1);
    }
    g.globalAlpha = 1;

    // The aurora: soft ribbons that sway.
    g.save();
    g.globalCompositeOperation = "lighter";
    for (let band = 0; band < 3; band++) {
      const color = band === 1 ? theme.aurora[1] : theme.aurora[0];
      g.beginPath();
      for (let x = 0; x <= w; x += 16) {
        const y = 70 + band * 34 + Math.sin(x * 0.006 + time * 0.25 + band * 1.7) * 30 + Math.sin(x * 0.017 - time * 0.4) * 10;
        if (x === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.strokeStyle = color;
      g.globalAlpha = 0.1 + 0.05 * Math.sin(time * 0.7 + band);
      g.lineWidth = 46 - band * 10;
      g.shadowColor = color;
      g.shadowBlur = 40;
      g.stroke();
    }
    g.restore();

    // Dark water at the bottom, with drifting floes.
    const water = g.createLinearGradient(0, h * 0.62, 0, h);
    water.addColorStop(0, "rgba(13, 27, 42, 0.2)");
    water.addColorStop(1, "#0d1b2a");
    g.fillStyle = water;
    g.fillRect(0, h * 0.62, w, h * 0.38);
    for (let i = 0; i < 9; i++) {
      const fx = ((hash(i + 40) * w + time * (6 + hash(i) * 6)) % (w + 120)) - 60;
      const fy = h * 0.72 + hash(i + 3) * h * 0.25;
      g.fillStyle = "rgba(169, 214, 229, 0.25)";
      g.beginPath();
      g.ellipse(fx, fy, 22 + hash(i + 9) * 30, 5 + hash(i + 5) * 4, 0, 0, Math.PI * 2);
      g.fill();
    }

    // The berth's floor, under the walls and crates.
    const x = Number(params.x);
    const y = Number(params.y);
    const fw = Number(params.width);
    const fh = Number(params.height);
    g.shadowColor = "#000000";
    g.shadowBlur = 30;
    const floor = g.createLinearGradient(0, y, 0, y + fh);
    floor.addColorStop(0, theme.floor[0]);
    floor.addColorStop(1, theme.floor[1]);
    g.fillStyle = floor;
    g.fillRect(x, y, fw, fh);
    g.shadowBlur = 0;
    g.strokeStyle = theme.line;
    g.lineWidth = 1;
    g.globalAlpha = 0.5;
    if (params.theme === "dock") {
      // Planks, with staggered joints.
      for (let py = y; py < y + fh; py += 16) {
        g.beginPath();
        g.moveTo(x, py);
        g.lineTo(x + fw, py);
        g.stroke();
        for (let px = x + ((py / 16) % 2) * 40 + 20; px < x + fw; px += 80) {
          g.beginPath();
          g.moveTo(px, py);
          g.lineTo(px, py + 16);
          g.stroke();
        }
      }
    } else {
      // Sheet ice: long scratches and a sheen that drifts.
      for (let i = 0; i < 14; i++) {
        const sx = x + hash(i + 70) * fw;
        const sy = y + hash(i + 90) * fh;
        g.beginPath();
        g.moveTo(sx, sy);
        g.lineTo(sx + 20 + hash(i) * 40, sy + 6 - hash(i + 1) * 12);
        g.stroke();
      }
      const sheen = g.createLinearGradient(x, y, x + fw, y + fh);
      const s = (time * 0.08) % 1;
      sheen.addColorStop(Math.max(0, s - 0.1), "rgba(241, 250, 238, 0)");
      sheen.addColorStop(s, "rgba(241, 250, 238, 0.12)");
      sheen.addColorStop(Math.min(1, s + 0.1), "rgba(241, 250, 238, 0)");
      g.globalAlpha = 1;
      g.fillStyle = sheen;
      g.fillRect(x, y, fw, fh);
    }
    g.globalAlpha = 1;
  },

  drawUI({ g, view, time }) {
    // Snow drifts across everything, lightly.
    g.fillStyle = "#f1faee";
    for (let i = 0; i < 70; i++) {
      const speed = 18 + hash(i + 11) * 30;
      const sx = (hash(i) * view.width + Math.sin(time * 0.8 + i) * 14 + time * 8) % view.width;
      const sy = (hash(i + 31) * view.height + time * speed) % view.height;
      g.globalAlpha = 0.35 + hash(i + 2) * 0.45;
      g.beginPath();
      g.arc(sx, sy, 1 + hash(i + 5) * 1.6, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
  },
} satisfies Script;
