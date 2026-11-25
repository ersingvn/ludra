import type { Script } from "@ludra/core";

/**
 * Paints a car (facing right, like every vehicle: transform.rotation is its heading) in its
 * params.color with a params.trim stripe and params.number, with boost flames, brake lights and,
 * for the player, a drift ring that fills toward the mini-turbo. The player's car also makes the
 * engine sound: a tone that rises with speed through the gears, tyre squeal while sliding, and
 * the race's own sounds (countdown, laps, boosts).
 */

const MINI_TURBO_AFTER = 0.8;

type Local = Record<string, unknown>;

function sliding(self: { vx: number; vy: number; rotation: number }): { speed: number; sideways: number } {
  const a = (self.rotation * Math.PI) / 180;
  return { speed: Math.hypot(self.vx, self.vy), sideways: Math.abs(-self.vx * Math.sin(a) + self.vy * Math.cos(a)) };
}

function noiseBuffer(audio: AudioContext): AudioBuffer {
  const buffer = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 7;
  for (let i = 0; i < data.length; i++) {
    seed = (seed * 16807) % 2147483647;
    data[i] = (seed / 2147483647) * 2 - 1;
  }
  return buffer;
}

export default {
  draw({ g, self, params, world, local, time, recent }) {
    const color = params.color as string;
    const trim = params.trim as string;
    const isPlayer = !self.has("driver");
    const { speed, sideways } = sliding(self);

    // Steering and braking aren't readable from a script: infer them from how the car moves.
    const turnRate = ((self.rotation - ((local.lastRot as number) ?? self.rotation) + 540) % 360) - 180;
    local.lastRot = self.rotation;
    local.wheel = ((local.wheel as number) ?? 0) * 0.7 + Math.max(-1, Math.min(1, turnRate / 3)) * 0.3;
    const braking = speed < ((local.lastSpeed as number) ?? 0) - 6;
    local.lastSpeed = speed;

    // Drift time for the ring (the engine's own timer isn't exposed to scripts).
    const drifting = sideways > 90 && speed > 140;
    local.drift = drifting ? ((local.drift as number) ?? 0) + 1 / 60 : 0;

    const boost = recent("boost", 1.2).filter((b) => b.entity === self.id).at(-1);
    const boostKind = (boost?.data as { kind?: string } | undefined)?.kind;
    const boosting = boost !== undefined && time - boost.time < (boostKind === "boost" ? 1.2 : 0.5);

    g.save();
    g.translate(self.x, self.y);

    if (isPlayer && (local.drift as number) > 0.1 && !world.won && !world.lost) {
      const share = Math.min(1, (local.drift as number) / MINI_TURBO_AFTER);
      const ready = share >= 1;
      g.lineWidth = 4;
      g.strokeStyle = "rgba(255, 255, 255, 0.18)";
      g.beginPath();
      g.arc(0, 0, 38, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = ready ? "#ff8c42" : "#fff7e6";
      g.shadowColor = "#ff8c42";
      g.shadowBlur = ready ? 14 + 6 * Math.sin(time * 30) : 0;
      g.beginPath();
      g.arc(0, 0, 38, -Math.PI / 2, -Math.PI / 2 + share * Math.PI * 2);
      g.stroke();
      g.shadowBlur = 0;
    }

    g.rotate((self.rotation * Math.PI) / 180);

    // Shadow, then flames under the body.
    g.fillStyle = "rgba(10, 10, 20, 0.35)";
    g.beginPath();
    g.roundRect(-20, -9, 46, 24, 8);
    g.fill();
    if (boosting) {
      const flick = 0.75 + 0.25 * Math.sin(time * 60 + self.x);
      const len = (boostKind === "boost" ? 34 : 22) * flick;
      for (const y of [-6, 6]) {
        const flame = g.createLinearGradient(-22, 0, -22 - len, 0);
        flame.addColorStop(0, "#fff7e6");
        flame.addColorStop(0.3, boostKind === "boost" ? "#4cc9f0" : "#ff8c42");
        flame.addColorStop(1, "rgba(255, 80, 40, 0)");
        g.fillStyle = flame;
        g.beginPath();
        g.moveTo(-21, y - 4);
        g.lineTo(-22 - len, y);
        g.lineTo(-21, y + 4);
        g.fill();
      }
    }

    // Wheels: the front pair turns with the steering.
    g.fillStyle = "#16161c";
    for (const [x, y, steer] of [[-12, -12, 0], [-12, 12, 0], [12, -12, 1], [12, 12, 1]] as const) {
      g.save();
      g.translate(x, y);
      g.rotate(steer ? (local.wheel as number) * 0.5 : 0);
      g.fillRect(-6, -3.5, 12, 7);
      g.restore();
    }

    // Body: a wedge with a rounded nose, light from the top left.
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(-21, -10);
    g.lineTo(12, -11);
    g.quadraticCurveTo(24, -9, 24, 0);
    g.quadraticCurveTo(24, 9, 12, 11);
    g.lineTo(-21, 10);
    g.closePath();
    g.fill();
    g.fillStyle = "rgba(255, 255, 255, 0.22)";
    g.fillRect(-19, -9, 30, 4);
    g.fillStyle = "rgba(0, 0, 0, 0.18)";
    g.fillRect(-19, 6, 30, 3);
    // Racing stripe, spoiler, cockpit, number.
    g.fillStyle = trim;
    g.fillRect(-21, -2.5, 45, 5);
    g.fillRect(-24, -11, 5, 22);
    g.fillStyle = "#1b2a3a";
    g.beginPath();
    g.roundRect(-6, -7, 12, 14, 4);
    g.fill();
    g.fillStyle = "rgba(160, 220, 255, 0.55)";
    g.fillRect(2, -5.5, 3, 11);
    g.fillStyle = "#fff7e6";
    g.beginPath();
    g.arc(14, 0, 5.5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#16161c";
    g.font = "bold 8px 'Chakra Petch', sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.save();
    g.translate(14, 0);
    g.rotate(Math.PI / 2);
    g.fillText(String(params.number), 0, 0.5);
    g.restore();
    g.textBaseline = "alphabetic";
    // Headlights, and brake lights when it slows.
    g.fillStyle = "#fffbe0";
    g.fillRect(21, -7, 3, 3);
    g.fillRect(21, 4, 3, 3);
    g.fillStyle = braking ? "#ff2a2a" : "#7a1d1d";
    if (braking) {
      g.shadowColor = "#ff2a2a";
      g.shadowBlur = 10;
    }
    g.fillRect(-22, -8, 2, 4);
    g.fillRect(-22, 4, 2, 4);
    g.shadowBlur = 0;
    g.restore();

    // The player above the others: a small marker so the car is found at a glance.
    if (isPlayer && !world.won && !world.lost) {
      g.fillStyle = "#ffd166";
      g.beginPath();
      g.moveTo(self.x - 6, self.y - 34);
      g.lineTo(self.x + 6, self.y - 34);
      g.lineTo(self.x, self.y - 26);
      g.fill();
    }
  },

  sound({ audio, out, self, world, local, events, play }) {
    if (self.has("driver")) return;
    const l = local as Local;
    const now = audio.currentTime;
    if (!l.engine) {
      const low = audio.createOscillator();
      low.type = "sawtooth";
      const sub = audio.createOscillator();
      sub.type = "square";
      const filter = audio.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.value = 4;
      const gain = audio.createGain();
      gain.gain.value = 0;
      low.connect(filter);
      sub.connect(filter);
      filter.connect(gain).connect(out);
      low.start();
      sub.start();
      const hiss = audio.createBufferSource();
      hiss.buffer = noiseBuffer(audio);
      hiss.loop = true;
      const band = audio.createBiquadFilter();
      band.type = "bandpass";
      band.frequency.value = 2200;
      band.Q.value = 3;
      const squeal = audio.createGain();
      squeal.gain.value = 0;
      hiss.connect(band).connect(squeal).connect(out);
      hiss.start();
      l.engine = { low, sub, filter, gain, squeal };
    }
    const e = l.engine as { low: OscillatorNode; sub: OscillatorNode; filter: BiquadFilterNode; gain: GainNode; squeal: GainNode };
    const { speed, sideways } = sliding(self);

    // Five gears: the tone climbs through each and drops back when it shifts.
    const gears = [0, 110, 200, 280, 360, 9999];
    let gear = 0;
    while (speed > gears[gear + 1]!) gear++;
    const rev = (speed - gears[gear]!) / (gears[gear + 1]! - gears[gear]!);
    const pitch = 48 + Math.min(1, rev) * 70 + gear * 10;
    const done = world.won || world.lost;
    e.low.frequency.setTargetAtTime(pitch, now, 0.04);
    e.sub.frequency.setTargetAtTime(pitch / 2, now, 0.04);
    e.filter.frequency.setTargetAtTime(300 + speed * 4, now, 0.05);
    e.gain.gain.setTargetAtTime(done ? 0.02 : 0.045 + Math.min(1, speed / 440) * 0.04, now, 0.08);
    e.squeal.gain.setTargetAtTime(sideways > 90 && speed > 140 ? Math.min(0.05, sideways / 4000) : 0, now, 0.05);

    // The countdown beeps, then GO.
    const race = world.race;
    if (race) {
      const shown = Math.ceil(race.countdown);
      if (l.count !== undefined && shown !== l.count) play(shown === 0 ? "go" : "beep");
      l.count = shown;
    }
    for (const ev of events) {
      if (ev.entity !== self.id) continue;
      if (ev.name === "boost") play((ev.data as { kind: string }).kind === "boost" ? "boost" : "turbo");
      if (ev.name === "lap") {
        const d = ev.data as { lap: number; best: boolean };
        if (race && d.lap >= race.laps) continue;
        play(race && d.lap === race.laps - 1 ? "final-lap" : d.best && d.lap > 1 ? "best" : "lap");
      }
    }
  },
} satisfies Script;
