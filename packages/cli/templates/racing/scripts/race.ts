import type { Script } from "@ludra/core";

/**
 * The circuit and the race interface. The track's gameplay lives in the "track" component; this
 * script only paints: the grass, the road with its kerbs, corner boards, tyre walls, the grandstand
 * and the trees, skid marks under every car, the next gate, and the whole HUD (drawUI).
 *
 * It reads the circuit's shape, width and gates from its own track (self.track), so the track
 * component is the only place to change them.
 */

const TITLE = "'Racing Sans One', 'Chakra Petch', system-ui, sans-serif";
const TEXT = "'Chakra Petch', system-ui, sans-serif";
const GOLD = "#ffd166";
const CREAM = "#fff7e6";

type Point = [number, number];
type Car = { id: string; x: number; y: number; vx: number; vy: number; rotation: number; exists: boolean };

interface Geometry {
  pts: Point[];
  /** Unit direction of the road at each point, and its turn there (degrees, + = right). */
  dir: Point[];
  turn: number[];
  length: number;
  trees: { x: number; y: number; r: number; shade: number }[];
  box: { minX: number; minY: number; maxX: number; maxY: number };
}

/** A repeatable 0..1 value for a pair of numbers: scenery stays put from frame to frame. */
function hash(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function distanceToRoad(pts: Point[], x: number, y: number): number {
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i]!;
    const [bx, by] = pts[(i + 1) % pts.length]!;
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + dx * t - x, ay + dy * t - y));
  }
  return best;
}

type Track = { readonly points: readonly (readonly number[])[]; readonly width: number; readonly every: number };

function geometry(local: Record<string, unknown>, track: Track, worldW: number, worldH: number): Geometry {
  if (local.geo) return local.geo as Geometry;
  const pts = track.points.map((p) => [p[0]!, p[1]!] as Point);
  const n = pts.length;
  const width = track.width;
  const dir: Point[] = [];
  const turn: number[] = [];
  let length = 0;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = pts[(i - 1 + n) % n]!;
    const [bx, by] = pts[i]!;
    const [cx, cy] = pts[(i + 1) % n]!;
    const d = Math.hypot(cx - ax, cy - ay) || 1;
    dir.push([(cx - ax) / d, (cy - ay) / d]);
    let t = Math.atan2(cy - by, cx - bx) - Math.atan2(by - ay, bx - ax);
    while (t > Math.PI) t -= Math.PI * 2;
    while (t < -Math.PI) t += Math.PI * 2;
    turn.push((t * 180) / Math.PI);
    length += Math.hypot(cx - bx, cy - by);
  }
  // Trees on a jittered grid, kept well clear of the road and the grandstand.
  const trees: Geometry["trees"] = [];
  for (let gx = 60; gx < worldW - 40; gx += 105) {
    for (let gy = 60; gy < worldH - 40; gy += 105) {
      const x = gx + (hash(gx, gy) - 0.5) * 80;
      const y = gy + (hash(gy, gx) - 0.5) * 80;
      if (hash(x, y) < 0.35) continue;
      if (y < 190 && x > 1050 && x < 2350) continue;
      if (distanceToRoad(pts, x, y) < width / 2 + 110) continue;
      trees.push({ x, y, r: 26 + hash(y, x) * 22, shade: hash(x + 1, y) });
    }
  }
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const geo: Geometry = { pts, dir, turn, length, trees, box: { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) } };
  local.geo = geo;
  return geo;
}

function roadPath(g: CanvasRenderingContext2D, pts: Point[]): void {
  g.beginPath();
  g.moveTo(pts[0]![0], pts[0]![1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i]![0], pts[i]![1]);
  g.closePath();
}

function ordinal(n: number): string {
  return n === 1 ? "ST" : n === 2 ? "ND" : n === 3 ? "RD" : "TH";
}

function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, "0")}`;
}

/** Text with a dark drop shadow, readable on grass and asphalt alike. */
function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, font = TITLE): void {
  g.font = `${size}px ${font}`;
  g.fillStyle = "rgba(10, 8, 20, 0.55)";
  g.fillText(text, x + size * 0.06, y + size * 0.08);
  g.fillStyle = color;
  g.fillText(text, x, y);
}

function panel(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  g.fillStyle = "rgba(18, 14, 32, 0.62)";
  g.beginPath();
  g.roundRect(x, y, w, h, 10);
  g.fill();
  g.strokeStyle = "rgba(255, 209, 102, 0.35)";
  g.lineWidth = 1.5;
  g.stroke();
}

export default {
  /** Remembers when the lights go out, so the HUD can time the running lap. */
  update({ self, world }) {
    if (self.state.start === undefined && world.race) self.state.start = Math.round((world.time + world.race.countdown) * 100) / 100;
  },

  draw({ g, self, params, world, local, time, view, recent, burst }) {
    const track = self.track!;
    const geo = geometry(local, track, world.width, world.height);
    const { pts, dir, turn } = geo;
    const n = pts.length;
    const width = track.width;
    const half = width / 2;
    const left = view.cameraX - 200;
    const top = view.cameraY - 200;
    const right = view.cameraX + view.width / view.zoom + 200;
    const bottom = view.cameraY + view.height / view.zoom + 200;
    const seen = (x: number, y: number) => x > left && x < right && y > top && y < bottom;

    // Mowed grass: wide diagonal bands of two greens.
    g.fillStyle = "#3f7a3a";
    g.fillRect(0, 0, world.width, world.height);
    g.fillStyle = "#468642";
    g.save();
    g.rotate(-0.5);
    for (let i = -20; i < 40; i += 2) g.fillRect(i * 110, -2000, 110, 6000);
    g.restore();

    // Run-off, white edge lines, asphalt, and a lighter racing line worn into it.
    g.lineJoin = "round";
    g.lineCap = "round";
    roadPath(g, pts);
    g.strokeStyle = "#c9b37e";
    g.lineWidth = width + 70;
    g.stroke();
    g.strokeStyle = "#f4efe4";
    g.lineWidth = width + 12;
    g.stroke();
    g.strokeStyle = "#3b3a46";
    g.lineWidth = width;
    g.stroke();
    g.strokeStyle = "rgba(255, 255, 255, 0.04)";
    g.lineWidth = width * 0.35;
    g.stroke();

    // Kerbs: red and white strips along both edges wherever the road bends.
    g.lineCap = "butt";
    for (const side of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        if (Math.max(Math.abs(turn[i]!), Math.abs(turn[j]!)) < 8) continue;
        const [x1, y1] = pts[i]!;
        if (!seen(x1, y1)) continue;
        const [x2, y2] = pts[j]!;
        const [d1x, d1y] = dir[i]!;
        const [d2x, d2y] = dir[j]!;
        const off = half - 4;
        g.beginPath();
        g.moveTo(x1 - d1y * side * off, y1 + d1x * side * off);
        g.lineTo(x2 - d2y * side * off, y2 + d2x * side * off);
        g.lineWidth = 12;
        g.strokeStyle = "#fff7e6";
        g.setLineDash([]);
        g.stroke();
        g.strokeStyle = "#e63946";
        g.setLineDash([16, 16]);
        g.lineDashOffset = 0;
        g.stroke();
      }
    }
    g.setLineDash([]);
    g.lineCap = "round";
    for (let i = 0; i < n; i++) {
      if (Math.abs(turn[i]!) < 9) continue;
      const [x, y] = pts[i]!;
      if (!seen(x, y)) continue;
      const [dx, dy] = dir[i]!;
      // A chevron board on the outside of the sharper bends, pointing the way.
      if (Math.abs(turn[i]!) > 16 && i % 2 === 0) {
        const out = turn[i]! > 0 ? -1 : 1;
        const bx = x + -dy * out * (half + 60);
        const by = y + dx * out * (half + 60);
        g.save();
        g.translate(bx, by);
        g.rotate(Math.atan2(dy, dx));
        g.fillStyle = "#1d1d2b";
        g.fillRect(-16, -12, 32, 24);
        g.strokeStyle = GOLD;
        g.lineWidth = 4;
        const s = turn[i]! > 0 ? 1 : -1;
        for (const o of [-6, 4]) {
          g.beginPath();
          g.moveTo(o - 4, -8 * s);
          g.lineTo(o + 4, 0);
          g.lineTo(o - 4, 8 * s);
          g.stroke();
        }
        g.restore();
        // Tyre wall behind the board.
        for (let k = -3; k <= 3; k++) {
          const tx = x + dx * k * 22 + -dy * out * (half + 92);
          const ty = y + dy * k * 22 + dx * out * (half + 92);
          g.fillStyle = "#16161c";
          g.beginPath();
          g.arc(tx, ty, 10, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = k % 2 === 0 ? "#e63946" : "#f4efe4";
          g.beginPath();
          g.arc(tx, ty, 4, 0, Math.PI * 2);
          g.fill();
        }
      }
    }

    // Start and finish: a chequered band across the road at point 0, and the grid boxes.
    {
      const [x, y] = pts[0]!;
      const [dx, dy] = dir[0]!;
      g.save();
      g.translate(x, y);
      g.rotate(Math.atan2(dy, dx));
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < Math.ceil(width / 14); c++) {
          g.fillStyle = (r + c) % 2 === 0 ? "#f4efe4" : "#16161c";
          g.fillRect(-14 + r * 14, -half + c * 14, 14, Math.min(14, width - c * 14));
        }
      }
      g.strokeStyle = "rgba(244, 239, 228, 0.7)";
      g.lineWidth = 3;
      for (let slot = 0; slot < 4; slot++) {
        const gx = -63 - slot * 60;
        const gy = slot % 2 === 0 ? -34 : 34;
        g.beginPath();
        g.moveTo(gx + 26, gy - 22);
        g.lineTo(gx - 26, gy - 22);
        g.lineTo(gx - 26, gy + 22);
        g.lineTo(gx + 26, gy + 22);
        g.stroke();
      }
      g.restore();
    }

    // The grandstand over the start straight, its crowd waving.
    if (seen(1700, 100)) {
      g.fillStyle = "#2a2440";
      g.fillRect(1120, 40, 1180, 118);
      g.fillStyle = "#e63946";
      g.fillRect(1120, 40, 1180, 16);
      for (let x = 1132; x < 2290; x += 11) {
        for (let y = 70; y < 150; y += 12) {
          const h = hash(x, y);
          const wave = Math.sin(time * 6 + x * 0.05) > 0.7 ? -3 : 0;
          g.fillStyle = h < 0.3 ? "#ffd166" : h < 0.55 ? "#4cc9f0" : h < 0.75 ? "#fff7e6" : "#ff8fab";
          g.fillRect(x, y + wave, 6, 6);
        }
      }
    }

    // Skid marks under every car: the rear tyres leave rubber while the car slides sideways.
    const marks = (local.marks ??= []) as number[][];
    const rear = (local.rear ??= {}) as Record<string, number[] | undefined>;
    const dust = (local.dust ??= {}) as Record<string, number>;
    for (const car of world.all("vehicle") as Car[]) {
      if (!car.exists) continue;
      const a = (car.rotation * Math.PI) / 180;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const speed = Math.hypot(car.vx, car.vy);
      const sideways = Math.abs(-car.vx * s + car.vy * c);
      const wheels = [-1, 1].flatMap((side) => [car.x - c * 14 - s * 9 * side, car.y - s * 14 + c * 9 * side]);
      const before = rear[car.id];
      if (sideways > 70 && speed > 150 && before) {
        marks.push([before[0]!, before[1]!, wheels[0]!, wheels[1]!, time], [before[2]!, before[3]!, wheels[2]!, wheels[3]!, time]);
        if (marks.length > 1400) marks.splice(0, marks.length - 1400);
      }
      rear[car.id] = wheels;
      // Kicked-up dirt off the road.
      if (speed > 120 && distanceToRoad(pts, car.x, car.y) > half + 10) {
        dust[car.id] = (dust[car.id] ?? 0) + 1;
        if (dust[car.id]! % 4 === 0) burst(car.x - c * 18, car.y - s * 18, { count: 3, color: "#b08a5a", speed: 60, life: 0.5, size: 4, gravity: 0 });
      }
    }
    g.lineCap = "round";
    g.lineWidth = 4;
    for (const [x1, y1, x2, y2, at] of marks) {
      if (!seen(x1!, y1!)) continue;
      g.strokeStyle = `rgba(16, 14, 20, ${Math.max(0.12, 0.42 - (time - at!) * 0.01)})`;
      g.beginPath();
      g.moveTo(x1!, y1!);
      g.lineTo(x2!, y2!);
      g.stroke();
    }

    // The player's next gate: a pulsing band of light across the road.
    const player = params.player as string;
    const every = track.every;
    for (const gate of recent("gate", 1)) if (gate.entity === player) local.next = ((gate.data as { gate: number }).gate + every) % n;
    const next = (local.next as number | undefined) ?? every;
    if (!world.won && !world.lost) {
      const [x, y] = pts[next]!;
      const [dx, dy] = dir[next]!;
      const pulse = 0.35 + 0.25 * Math.sin(time * 6);
      g.save();
      g.translate(x, y);
      g.rotate(Math.atan2(dy, dx));
      g.globalCompositeOperation = "lighter";
      const band = g.createLinearGradient(-30, 0, 30, 0);
      band.addColorStop(0, "rgba(255, 209, 102, 0)");
      band.addColorStop(0.5, `rgba(255, 209, 102, ${pulse})`);
      band.addColorStop(1, "rgba(255, 209, 102, 0)");
      g.fillStyle = band;
      g.fillRect(-30, -half, 60, width);
      g.restore();
    }

    // Trees last, so their canopies hang over the run-off.
    for (const t of geo.trees) {
      if (!seen(t.x, t.y)) continue;
      g.fillStyle = "rgba(10, 30, 15, 0.35)";
      g.beginPath();
      g.ellipse(t.x + t.r * 0.35, t.y + t.r * 0.45, t.r, t.r * 0.85, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = t.shade < 0.5 ? "#2d5e33" : "#356b2c";
      g.beginPath();
      g.arc(t.x, t.y, t.r, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = t.shade < 0.5 ? "#4b8f45" : "#5aa043";
      g.beginPath();
      g.arc(t.x - t.r * 0.25, t.y - t.r * 0.3, t.r * 0.6, 0, Math.PI * 2);
      g.fill();
    }
  },

  drawUI({ g, self, params, world, view, time, recent }) {
    const race = world.race;
    if (!race) return;
    const id = params.player as string;
    const names = params.names as Record<string, string>;
    const colors = params.colors as Record<string, string>;
    const me = race.racers.find((r) => r.id === id);
    const car = world.get(id) as Car | undefined;
    const W = view.width;
    const H = view.height;
    const startAt = (self.state.start as number | undefined) ?? 0;
    const speed = car ? Math.hypot(car.vx, car.vy) : 0;
    const maxSpeed = params.maxSpeed as number;
    const boosts = recent("boost", 1e9).filter((b) => b.entity === id);
    const boosting = boosts.some((b) => time - b.time < ((b.data as { kind: string }).kind === "boost" ? 1.2 : 0.5));

    // Speed lines from the edges at top speed or on a boost.
    const rush = Math.max(boosting ? 1 : 0, (speed / maxSpeed - 0.85) / 0.15);
    if (rush > 0) {
      g.save();
      g.globalCompositeOperation = "lighter";
      g.strokeStyle = boosting ? "rgba(120, 230, 255, 0.5)" : "rgba(255, 247, 230, 0.35)";
      g.lineWidth = 2;
      for (let i = 0; i < 26; i++) {
        const a = hash(i, Math.floor(time * 20)) * Math.PI * 2;
        const r0 = Math.max(W, H) * (0.42 + hash(Math.floor(time * 20), i) * 0.2);
        g.globalAlpha = Math.min(1, rush);
        g.beginPath();
        g.moveTo(W / 2 + Math.cos(a) * r0, H / 2 + Math.sin(a) * r0 * 0.7);
        g.lineTo(W / 2 + Math.cos(a) * (r0 + 160), H / 2 + Math.sin(a) * (r0 + 160) * 0.7);
        g.stroke();
      }
      g.restore();
    }
    const kick = recent("boost", 0.5).find((b) => b.entity === id);
    if (kick) {
      const k = 1 - (time - kick.time) / 0.5;
      const edge = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.7);
      edge.addColorStop(0, "rgba(76, 201, 240, 0)");
      edge.addColorStop(1, `rgba(${(kick.data as { kind: string }).kind === "drift" ? "255, 140, 40" : "76, 201, 240"}, ${0.45 * k})`);
      g.fillStyle = edge;
      g.fillRect(0, 0, W, H);
    }

    // Position and lap, top left.
    g.textAlign = "left";
    panel(g, 20, 18, 190, 104);
    if (me) {
      label(g, String(me.place), 34, 84, 64, me.place === 1 ? GOLD : CREAM);
      const big = g.measureText(String(me.place)).width;
      label(g, ordinal(me.place), 34 + big + 6, 52, 22, me.place === 1 ? GOLD : CREAM);
      label(g, `OF ${race.racers.length}`, 34 + big + 8, 84, 15, "rgba(255, 247, 230, 0.6)", TEXT);
      g.textAlign = "right";
      label(g, "LAP", 196, 46, 14, "rgba(255, 247, 230, 0.6)", TEXT);
      label(g, `${Math.min(race.laps, me.lap + 1)}/${race.laps}`, 196, 82, 32, CREAM);
      g.textAlign = "left";
      g.font = `600 12px ${TEXT}`;
      g.fillStyle = "rgba(255, 247, 230, 0.75)";
      g.fillText("POSITION", 34, 108);
    }

    // Lap times, top right: each finished lap, the running one and the best.
    if (me) {
      const rows = me.laps.length + (me.finished ? 1 : 2);
      panel(g, W - 210, 18, 190, 28 + rows * 22);
      g.textAlign = "left";
      let y = 44;
      const lapStart = startAt + me.laps.reduce((a, b) => a + b, 0);
      me.laps.forEach((t, i) => {
        const best = t === me.best;
        label(g, `L${i + 1}`, W - 196, y, 15, "rgba(255, 247, 230, 0.6)", TEXT);
        g.textAlign = "right";
        label(g, clock(t), W - 34, y, 18, best ? GOLD : CREAM, TEXT);
        g.textAlign = "left";
        y += 22;
      });
      if (!me.finished) {
        label(g, `L${me.laps.length + 1}`, W - 196, y, 15, "rgba(255, 247, 230, 0.6)", TEXT);
        g.textAlign = "right";
        label(g, clock(Math.max(0, time - lapStart)), W - 34, y, 18, "#9be7ff", TEXT);
        g.textAlign = "left";
        y += 22;
      }
      label(g, "BEST", W - 196, y, 15, GOLD, TEXT);
      g.textAlign = "right";
      label(g, me.best > 0 ? clock(me.best) : "--:--.--", W - 34, y, 18, GOLD, TEXT);
    }

    // Minimap, bottom left, every car as a dot in its color.
    const pts = self.track!.points.map((p) => [p[0]!, p[1]!] as Point);
    {
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const box = { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
      const mw = 190;
      const scale = mw / (box.maxX - box.minX);
      const mh = (box.maxY - box.minY) * scale;
      const ox = 30;
      const oy = H - 30 - mh;
      panel(g, ox - 14, oy - 14, mw + 28, mh + 28);
      const at = (x: number, y: number): Point => [ox + Math.max(-8, Math.min(mw + 8, (x - box.minX) * scale)), oy + Math.max(-8, Math.min(mh + 8, (y - box.minY) * scale))];
      g.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(...at(x, y)) : g.lineTo(...at(x, y))));
      g.closePath();
      g.strokeStyle = "rgba(255, 247, 230, 0.8)";
      g.lineWidth = 4;
      g.lineJoin = "round";
      g.stroke();
      const [sx, sy] = at(pts[0]![0], pts[0]![1]);
      g.fillStyle = "#16161c";
      g.fillRect(sx - 2, sy - 6, 4, 12);
      for (const r of [...race.racers].reverse()) {
        const c = world.get(r.id) as Car | undefined;
        if (!c) continue;
        const [x, y] = at(c.x, c.y);
        g.fillStyle = colors[r.id] ?? CREAM;
        g.strokeStyle = "#16161c";
        g.lineWidth = 2;
        g.beginPath();
        g.arc(x, y, r.id === id ? 6 : 4.5, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }
    }

    // Speedometer and boosts, bottom right.
    {
      const cx = W - 92;
      const cy = H - 70;
      const share = Math.min(1.5, speed / maxSpeed);
      g.lineCap = "round";
      g.lineWidth = 10;
      g.strokeStyle = "rgba(18, 14, 32, 0.62)";
      g.beginPath();
      g.arc(cx, cy, 58, Math.PI * 0.8, Math.PI * 2.2);
      g.stroke();
      g.strokeStyle = boosting ? "#4cc9f0" : share > 0.9 ? "#ff8c42" : GOLD;
      g.beginPath();
      g.arc(cx, cy, 58, Math.PI * 0.8, Math.PI * (0.8 + 1.4 * Math.min(1, share / 1.2)));
      g.stroke();
      g.textAlign = "center";
      label(g, String(Math.round(speed * 0.6)), cx, cy + 10, 34, CREAM);
      g.font = `600 11px ${TEXT}`;
      g.fillStyle = "rgba(255, 247, 230, 0.7)";
      g.fillText("KM/H", cx, cy + 28);
      const total = params.boosts as number;
      const left = Math.max(0, total - boosts.filter((b) => (b.data as { kind: string }).kind === "boost").length);
      for (let i = 0; i < total; i++) {
        const x = cx - (total - 1) * 11 + i * 22;
        g.fillStyle = i < left ? "#4cc9f0" : "rgba(76, 201, 240, 0.18)";
        g.beginPath();
        g.moveTo(x - 6, cy + 52);
        g.lineTo(x + 6, cy + 44);
        g.lineTo(x + 2, cy + 44);
        g.lineTo(x + 6, cy + 36);
        g.lineTo(x - 6, cy + 46);
        g.lineTo(x - 2, cy + 46);
        g.closePath();
        g.fill();
      }
    }

    // Start lights, then GO.
    g.textAlign = "center";
    if (race.countdown > 0) {
      const lit = Math.max(0, Math.min(3, 3 - Math.floor(race.countdown)));
      panel(g, W / 2 - 96, 26, 192, 64);
      for (let i = 0; i < 3; i++) {
        const on = i < lit;
        g.fillStyle = on ? "#ff3b3b" : "#3a1a22";
        g.shadowColor = "#ff3b3b";
        g.shadowBlur = on ? 18 : 0;
        g.beginPath();
        g.arc(W / 2 - 56 + i * 56, 58, 20, 0, Math.PI * 2);
        g.fill();
      }
      g.shadowBlur = 0;
      const touch = view.touch;
      g.font = `600 14px ${TEXT}`;
      g.fillStyle = "rgba(255, 247, 230, 0.85)";
      g.fillText(touch ? "HOLD ▲ GAS   ·   STEER ◄ ►   ·   A DRIFT   ·   B BOOST" : "▲ GAS   ·   ◄ ► STEER   ·   ACTION DRIFT   ·   JUMP BOOST", W / 2, H - 40);
    } else if (time - startAt < 1.1 && time >= startAt) {
      const k = (time - startAt) / 1.1;
      g.globalAlpha = 1 - k;
      label(g, "GO!", W / 2, H / 2 - 40, 96 + k * 60, "#7cf29c");
      g.globalAlpha = 1;
    }

    // A banner for each lap the player finishes.
    const lap = recent("lap", 2.4).filter((l) => l.entity === id).at(-1);
    if (lap && !me?.finished) {
      const d = lap.data as { lap: number; lapTime: number; best: boolean };
      const k = (time - lap.time) / 2.4;
      const slide = Math.min(1, k * 8) * Math.min(1, (1 - k) * 6);
      g.globalAlpha = slide;
      const final = d.lap === race.laps - 1;
      label(g, final ? "FINAL LAP" : `LAP ${d.lap + 1}`, W / 2, 170, 56, final ? "#ff8c42" : CREAM);
      label(g, `${clock(d.lapTime)}${d.best && d.lap > 1 ? "   NEW BEST" : ""}`, W / 2, 206, 24, d.best && d.lap > 1 ? GOLD : CREAM, TEXT);
      g.globalAlpha = 1;
    }

    // The flag: results, best place first.
    if (me?.finished || world.won || world.lost) {
      const finish = recent("finish", 1e9);
      const mine = finish.find((f) => f.entity === id);
      const since = mine ? time - mine.time : 0;
      g.fillStyle = `rgba(14, 10, 26, ${Math.min(0.6, since * 1.2)})`;
      g.fillRect(0, 0, W, H);
      g.globalAlpha = Math.min(1, since * 2);
      const place = me?.place ?? race.racers.length;
      const head = world.won ? "VICTORY" : `${place}${ordinal(place)} PLACE`;
      panel(g, W / 2 - 200, H / 2 - 76, 400, 216);
      label(g, head, W / 2, H / 2 - 100, 72, world.won ? GOLD : CREAM);
      const times = new Map(finish.map((f) => [f.entity, (f.data as { raceTime: number }).raceTime]));
      race.racers.forEach((r, i) => {
        const y = H / 2 - 50 + i * 32;
        g.textAlign = "left";
        g.fillStyle = colors[r.id] ?? CREAM;
        g.fillRect(W / 2 - 170, y - 16, 8, 20);
        label(g, `${r.place}  ${names[r.id] ?? r.id}`, W / 2 - 150, y, 22, r.id === id ? GOLD : CREAM, TEXT);
        g.textAlign = "right";
        const t = times.get(r.id);
        label(g, t !== undefined ? clock(t) : `LAP ${Math.min(race.laps, r.lap + 1)}/${race.laps}`, W / 2 + 170, y, 22, r.id === id ? GOLD : CREAM, TEXT);
      });
      g.textAlign = "center";
      g.font = `600 13px ${TEXT}`;
      g.fillStyle = "rgba(255, 247, 230, 0.7)";
      if (me && me.best > 0) g.fillText(`BEST LAP ${clock(me.best)}`, W / 2, H / 2 + 96);
      g.fillText(world.won ? "PRESS R TO RACE AGAIN" : "WIN IT FROM THE FRONT  ·  PRESS R TO RACE AGAIN", W / 2, H / 2 + 124);
      g.globalAlpha = 1;
    }
  },
} satisfies Script;

