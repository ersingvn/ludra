import type { DrawContext, Script } from "@ludra/core";

const FONT = "Audiowide, system-ui, sans-serif";
type G = DrawContext["g"];

/** Points per enemy, by the prefab in its id (waves name spawns "wave<n>-<prefab>..."). */
const POINTS: Record<string, number> = { dart: 10, swallow: 25, lantern: 60, carrier: 40, warden: 1000 };

function glowText(g: G, text: string, x: number, y: number, size: number, color: string): void {
  g.font = `${size}px ${FONT}`;
  g.shadowColor = color;
  g.shadowBlur = size * 0.5;
  g.fillStyle = color;
  g.fillText(text, x, y);
  g.shadowBlur = 0;
  g.fillStyle = "#fff4d6";
  g.globalAlpha *= 0.8;
  g.fillText(text, x, y);
  g.globalAlpha /= 0.8;
}

/** A small ship icon for health and lives. */
function shipIcon(g: G, x: number, y: number, s: number, color: string): void {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(x, y - 7 * s);
  g.lineTo(x + 6 * s, y + 5 * s);
  g.lineTo(x, y + 2 * s);
  g.lineTo(x - 6 * s, y + 5 * s);
  g.closePath();
  g.fill();
}

/**
 * The game's whole interface, and its explosions. draw: shockwaves, shards and score pops where
 * enemies die, a flash where the boss changes phase. drawUI: score, health and lives, the wave
 * banners, the boss's health bar, the title card, and the win and game-over screens.
 */
export default {
  draw({ g, time, recent, burst, local, shake }) {
    for (const dead of recent("dead", 0.9)) {
      const kind = Object.keys(POINTS).find((k) => dead.entity.includes(k));
      const big = kind === "warden" ? 3 : kind === "lantern" || kind === "carrier" ? 1.6 : 1;
      if (dead.time > ((local.lastDead as number) ?? -1)) {
        burst(dead.x, dead.y, { count: Math.round(18 * big), color: "#ff8a3d", speed: 200 * big, life: 0.6, size: 3, gravity: 0, spread: 360 });
        burst(dead.x, dead.y, { count: Math.round(8 * big), color: "#fff4d6", speed: 90 * big, life: 0.4, size: 2, gravity: 0, spread: 360 });
        if (big > 1) shake(big * 3);
        local.lastDead = dead.time;
      }
      const age = (time - dead.time) / 0.9;
      g.globalCompositeOperation = "lighter";
      g.globalAlpha = 1 - age;
      g.strokeStyle = "#ffd36e";
      g.lineWidth = 3 * (1 - age);
      g.beginPath();
      g.arc(dead.x, dead.y, (12 + age * 50) * big, 0, Math.PI * 2);
      g.stroke();
      g.globalCompositeOperation = "source-over";
      if (kind) {
        g.textAlign = "center";
        glowText(g, `+${POINTS[kind]}`, dead.x, dead.y - 8 - age * 30, kind === "warden" ? 22 : 12, "#ffd36e");
      }
      g.globalAlpha = 1;
    }
    for (const p of recent("phase", 1)) {
      if (p.time > ((local.lastPhase as number) ?? -1)) {
        local.lastPhase = p.time;
        shake(8);
      }
      const age = time - p.time;
      g.globalCompositeOperation = "lighter";
      g.globalAlpha = 1 - age;
      g.strokeStyle = "#ff3d7f";
      g.lineWidth = 6 * (1 - age);
      g.beginPath();
      g.arc(p.x, p.y, 20 + age * 260, 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 1;
      g.globalCompositeOperation = "source-over";
    }
  },

  drawUI({ g, world, view, time, recent, shake }) {
    const ship = world.get("ship");

    // A red pulse from the edges when the ship is struck.
    const struck = recent("hit", 0.5).filter((e) => e.entity === "ship").at(-1);
    if (struck) {
      const k = 1 - (time - struck.time) / 0.5;
      if (k > 0.9) shake(6);
      const edge = g.createRadialGradient(view.width / 2, view.height / 2, view.height * 0.25, view.width / 2, view.height / 2, view.height * 0.7);
      edge.addColorStop(0, "rgba(255, 61, 127, 0)");
      edge.addColorStop(1, `rgba(255, 61, 127, ${0.55 * k})`);
      g.fillStyle = edge;
      g.fillRect(0, 0, view.width, view.height);
    }

    // Score, top left.
    g.textAlign = "left";
    g.font = `10px ${FONT}`;
    g.fillStyle = "rgba(159, 247, 255, 0.7)";
    g.fillText("SCORE", 16, 24);
    glowText(g, String(world.score).padStart(6, "0"), 16, 46, 20, "#9ff7ff");

    // Health as gold ships, lives as small outlines, top right.
    const health = ship?.health ?? 0;
    for (let i = 0; i < (ship?.maxHealth ?? 3); i++) {
      g.shadowColor = "#ffd36e";
      g.shadowBlur = i < health ? 8 : 0;
      shipIcon(g, view.width - 22 - i * 22, 30, 1.3, i < health ? "#ffd36e" : "rgba(255, 211, 110, 0.18)");
    }
    g.shadowBlur = 0;
    for (let i = 0; i < (world.lives ?? 0); i++) shipIcon(g, view.width - 20 - i * 14, 52, 0.7, "rgba(255, 244, 214, 0.6)");

    // The boss's health bar.
    const boss = world.all("health").find((e) => e.id.includes("warden"));
    if (boss && boss.exists) {
      const share = (boss.health ?? 0) / (boss.maxHealth ?? 1);
      const width = view.width - 120;
      g.fillStyle = "rgba(255, 61, 127, 0.15)";
      g.fillRect(60, 70, width, 6);
      g.fillStyle = "#ff3d7f";
      g.shadowColor = "#ff3d7f";
      g.shadowBlur = 10;
      g.fillRect(60, 70, width * share, 6);
      g.shadowBlur = 0;
      g.fillStyle = "#fff4d6";
      for (const t of [1 / 3, 2 / 3]) g.fillRect(60 + width * t - 1, 68, 2, 10);
      g.textAlign = "center";
      g.font = `9px ${FONT}`;
      g.fillStyle = "rgba(255, 244, 214, 0.8)";
      g.fillText("AURORA WARDEN", view.width / 2, 92);
    }

    // Wave banners: the name sweeps in; the boss gets a warning.
    const wave = recent("wave", 2.6).at(-1);
    if (wave) {
      const age = time - wave.time;
      const { wave: n, name } = wave.data as { wave: number; name: string };
      const boss = name.toLowerCase().includes("warden");
      g.globalAlpha = Math.min(1, age * 4, (2.6 - age) * 2);
      g.textAlign = "center";
      g.fillStyle = boss ? "rgba(255, 61, 127, 0.18)" : "rgba(60, 240, 180, 0.12)";
      g.fillRect(0, view.height * 0.38, view.width, 70);
      g.font = `11px ${FONT}`;
      g.fillStyle = boss ? "#ff3d7f" : "#3cf0b4";
      g.fillText(boss ? (Math.floor(age * 4) % 2 ? "" : "!  WARNING  !") : `WAVE ${n}`, view.width / 2, view.height * 0.38 + 24);
      glowText(g, name.toUpperCase(), view.width / 2, view.height * 0.38 + 52, 24, boss ? "#ff3d7f" : "#3cf0b4");
      g.globalAlpha = 1;
    }

    // A wing pod or a heal: say so where the ship is.
    const power = recent("powerup", 1.2).at(-1);
    if (power && ship) {
      const age = time - power.time;
      g.globalAlpha = 1 - age / 1.2;
      g.textAlign = "center";
      const pods = (power.data as { pods: number }).pods;
      glowText(g, (ship.state.cores as number) > 2 ? "+1 HULL" : `WING ${pods}`, ship.x - view.cameraX, ship.y - view.cameraY - 34 - age * 20, 13, "#3cf0b4");
      g.globalAlpha = 1;
    }

    // The title card, fading as play starts.
    if (time < 3 && !world.won) {
      g.globalAlpha = Math.min(1, 3 - time);
      g.textAlign = "center";
      glowText(g, "AURORA LANCER", view.width / 2, view.height * 0.3, 32, "#ffd36e");
      g.font = `11px ${FONT}`;
      g.fillStyle = "#9ff7ff";
      g.fillText(view.touch ? "DRAG TO FLY  ·  HOLD TO FIRE" : "ARROWS FLY  ·  HOLD X TO FIRE", view.width / 2, view.height * 0.3 + 28);
      g.globalAlpha = 1;
    }
    g.textAlign = "center";
    g.font = `9px ${FONT}`;
    g.fillStyle = "rgba(255, 244, 214, 0.3)";
    g.fillText("M SOUND  ·  R RESTART", view.width / 2, view.height - 10);

    const ending = world.won ? recent("win", 1e9).at(-1) : world.lost ? recent("gameover", 1e9).at(-1) : undefined;
    if (world.won || world.lost) {
      const since = ending ? time - ending.time : 0;
      g.fillStyle = `rgba(7, 11, 31, ${Math.min(0.75, since)})`;
      g.fillRect(0, 0, view.width, view.height);
      g.globalAlpha = Math.min(1, since * 1.5);
      g.textAlign = "center";
      glowText(g, world.won ? "THE SKY IS YOURS" : "LANCER DOWN", view.width / 2, view.height / 2 - 20, 28, world.won ? "#3cf0b4" : "#ff3d7f");
      glowText(g, `SCORE ${world.score}`, view.width / 2, view.height / 2 + 18, 18, "#ffd36e");
      g.font = `11px ${FONT}`;
      g.fillStyle = "rgba(255, 244, 214, 0.65)";
      g.fillText(world.won ? `${(ending?.time ?? time).toFixed(1)}s  ·  PRESS R TO FLY AGAIN` : "PRESS R TO TRY AGAIN", view.width / 2, view.height / 2 + 48);
      g.globalAlpha = 1;
    }
  },
} satisfies Script;
