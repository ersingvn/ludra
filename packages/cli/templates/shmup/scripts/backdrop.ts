import type { Script } from "@ludra/core";

/** A stable pseudo-random number per index, so stars and floes don't jump between frames. */
function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * The sky the ship flies through: a deep night gradient, aurora curtains rippling across it,
 * stars in three layers and dim ice floes on the sea far below, all scrolling down so the ship
 * flies north. Kept dark and cool, so magenta bullets always read on it. Presentation only.
 */
export default {
  draw({ g, world, time }) {
    const w = world.width;
    const h = world.height;

    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#070b1f");
    sky.addColorStop(0.55, "#0b1636");
    sky.addColorStop(1, "#13254f");
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);

    // The sea below: ice floes drifting past, barely lighter than the water.
    for (let i = 0; i < 14; i++) {
      const size = 30 + hash(i * 5) * 70;
      const y = ((hash(i * 7 + 2) * (h + 200) + time * 38) % (h + 200)) - 100;
      const x = hash(i * 11 + 3) * w;
      g.fillStyle = "rgba(159, 247, 255, 0.05)";
      g.beginPath();
      g.ellipse(x, y, size, size * 0.45, hash(i) * 3, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "rgba(159, 247, 255, 0.08)";
      g.lineWidth = 1;
      g.stroke();
    }

    // Stars in three layers, the nearest the fastest.
    for (let i = 0; i < 120; i++) {
      const layer = i % 3;
      const speed = 10 + layer * 22;
      const y = (hash(i * 3 + 1) * h + time * speed) % h;
      g.globalAlpha = (0.3 + layer * 0.25) * (0.6 + 0.4 * Math.sin(time * 2 + i));
      g.fillStyle = i % 7 === 0 ? "#9ff7ff" : "#fff4d6";
      g.fillRect(hash(i * 2 + 9) * w, y, 1 + (layer === 2 ? 1 : 0), 1 + (layer === 2 ? 1 : 0));
    }
    g.globalAlpha = 1;

    // The aurora: curtains of light that ripple and slowly drift, green fading into violet.
    g.globalCompositeOperation = "lighter";
    const curtains = [
      { base: 150, amp: 40, freq: 0.012, speed: 0.4, color: "60, 240, 180", alpha: 0.18 },
      { base: 230, amp: 55, freq: 0.009, speed: -0.3, color: "138, 125, 255", alpha: 0.14 },
      { base: 90, amp: 30, freq: 0.016, speed: 0.55, color: "60, 240, 180", alpha: 0.1 },
    ];
    for (const c of curtains) {
      for (let x = 0; x <= w; x += 6) {
        const y = c.base + Math.sin(x * c.freq + time * c.speed) * c.amp + Math.sin(x * c.freq * 2.7 - time * c.speed * 1.6) * c.amp * 0.3;
        const height = 120 + Math.sin(x * 0.02 + time) * 40;
        const ray = g.createLinearGradient(0, y - height, 0, y + 10);
        ray.addColorStop(0, `rgba(${c.color}, 0)`);
        ray.addColorStop(0.8, `rgba(${c.color}, ${c.alpha})`);
        ray.addColorStop(1, `rgba(${c.color}, 0)`);
        g.fillStyle = ray;
        g.fillRect(x, y - height, 6, height + 10);
      }
    }
    g.globalCompositeOperation = "source-over";
  },
} satisfies Script;
