import type { DrawContext, Script, ScriptWorld } from "@ludra/core";

const FONT = "Fredoka, 'Trebuchet MS', sans-serif";

/** Text with a soft glow behind it. */
function glowText(g: DrawContext["g"], text: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = "center"): void {
  g.font = `600 ${size}px ${FONT}`;
  g.textAlign = align;
  g.shadowColor = color;
  g.shadowBlur = size * 0.45;
  g.fillStyle = "#f1faee";
  g.fillText(text, x, y);
  g.shadowBlur = 0;
}

/** Berths still empty (by cell: a pushed crate is in its new cell at once, before its glide ends). */
function emptyBerths(world: DrawContext["world"]): number {
  const grid = world.grid!;
  const player = world.player();
  return world.all("gridTarget").filter((t) => {
    const cell = grid.cellOf(t)!;
    return !grid.at(cell.col, cell.row).some((e) => e.id !== player?.id);
  }).length;
}

/**
 * Everything has (nearly) come to rest: each grid mover is in the middle of its cell, or one glide
 * step from it. The grid wins by itself on the frame the last glide ends, before scripts run, so
 * this script must act one frame earlier; it finishes those last steps itself (world.grid.place).
 */
function settle(world: ScriptWorld): boolean {
  const grid = world.grid!;
  const movers = world.all("gridMove").map((e) => ({ e, cell: grid.cellOf(e)! }));
  const near = movers.every(({ e, cell }) => {
    const c = grid.center(cell.col, cell.row);
    return Math.abs(e.x - c.x) + Math.abs(e.y - c.y) <= grid.cell / 3;
  });
  if (near) for (const { e, cell } of movers) grid.place(e, cell.col, cell.row);
  return near;
}

/**
 * The level's rules and its whole interface.
 *
 * A grid puzzle is won by the grid itself once the last crate has glided onto its berth, and
 * "grid": { "next": ... } would move on by itself. This game also keeps a tally of moves across
 * levels, so on a level with params.next this script wins first: once the last crate has landed and
 * come to rest it adds the moves to flags.moves (carried to the next scene) and moves on with world.goto.
 *
 * params: level (number), title, idea (one line: what this level teaches), par (the solver's
 * shortest solution), next (the next scene, or "" on the last level).
 */
export default {
  update({ self, world, params }) {
    const left = emptyBerths(world);
    self.state.left = left;
    // Win once the last berth is full and everything has come to rest: the simulation stops at a
    // win, so a crate still gliding would freeze halfway. (An undo in between takes it back.)
    if (self.state.cleared && left === 0 && settle(world)) {
      world.flags.moves = Number(world.flags.moves ?? 0) + world.grid!.moves;
      world.win();
      world.goto(String(params.next));
    } else self.state.cleared = !!params.next && left === 0;
  },

  drawUI({ g, self, world, view, time, recent, params }) {
    const grid = world.grid!;
    const moves = grid.moves;
    const par = Number(params.par);
    const berths = world.all("gridTarget");
    const full = berths.length - Number(self.state.left ?? berths.length);

    // Top bar: where you are, the berths, the moves.
    const bar = g.createLinearGradient(0, 0, 0, 64);
    bar.addColorStop(0, "rgba(13, 27, 42, 0.85)");
    bar.addColorStop(1, "rgba(13, 27, 42, 0)");
    g.fillStyle = bar;
    g.fillRect(0, 0, view.width, 64);

    g.font = `500 13px ${FONT}`;
    g.textAlign = "left";
    g.fillStyle = "#a9d6e5";
    g.fillText(`BERTH ${params.level} OF 3`, 28, 24);
    glowText(g, String(params.title), 28, 48, 24, "#7cf2c4", "left");

    // Berth lamps: one per target, lit when it holds something.
    for (let i = 0; i < berths.length; i++) {
      const x = view.width / 2 - (berths.length - 1) * 16 + i * 32;
      const lit = i < full;
      g.beginPath();
      g.arc(x, 34, 9, 0, Math.PI * 2);
      g.fillStyle = lit ? "#ffb703" : "rgba(169, 214, 229, 0.18)";
      g.shadowColor = "#ffb703";
      g.shadowBlur = lit ? 16 : 0;
      g.fill();
      g.shadowBlur = 0;
      g.strokeStyle = lit ? "#fff3c4" : "rgba(169, 214, 229, 0.5)";
      g.lineWidth = 2;
      g.stroke();
    }

    // Moves, with a little bounce on each one, and par beside it.
    const lastMove = recent("move", 0.2).at(-1);
    const bounce = lastMove ? 1 + 0.25 * (1 - (time - lastMove.time) / 0.2) : 1;
    g.save();
    g.translate(view.width - 110, 44);
    g.scale(bounce, bounce);
    glowText(g, String(moves), 0, 0, 30, moves > par ? "#b28dff" : "#ffb703", "right");
    g.restore();
    g.font = `500 13px ${FONT}`;
    g.textAlign = "left";
    g.fillStyle = "#a9d6e5";
    g.fillText("MOVES", view.width - 102, 30);
    g.fillText(`PAR ${par}`, view.width - 102, 48);

    // A crate landing home: "snug!" rises from the berth.
    for (const home of recent("berthed", 0.9)) {
      const k = (time - home.time) / 0.9;
      g.globalAlpha = 1 - k;
      glowText(g, "snug!", home.x, home.y - 30 - k * 30, 18, "#ffb703");
    }
    g.globalAlpha = 1;

    // Undo rewinds: a cool sweep across the screen.
    const undo = recent("undo", 0.35).at(-1);
    if (undo) {
      const k = (time - undo.time) / 0.35;
      g.fillStyle = `rgba(124, 242, 196, ${0.12 * (1 - k)})`;
      g.fillRect(0, 0, view.width, view.height);
      glowText(g, "↶", view.width / 2, view.height / 2 + 20, 64 + k * 30, "#7cf2c4");
    }

    // Controls, small at the bottom edge.
    g.font = `500 13px ${FONT}`;
    g.textAlign = "center";
    g.fillStyle = "rgba(241, 250, 238, 0.55)";
    g.fillText(view.touch ? "swipe to move  ·  undo button takes a move back" : "arrows move  ·  X undo  ·  R restart  ·  M sound", view.width / 2, view.height - 14);

    // Title card: the level's one idea, fading as play starts.
    if (time < 3.2 && !world.won) {
      g.globalAlpha = Math.min(1, (3.2 - time) / 1.2);
      g.fillStyle = "rgba(13, 27, 42, 0.55)";
      g.fillRect(0, view.height / 2 - 70, view.width, 120);
      glowText(g, String(params.title), view.width / 2, view.height / 2 - 12, 48, "#7cf2c4");
      g.font = `500 18px ${FONT}`;
      g.fillStyle = "#f1faee";
      g.fillText(String(params.idea), view.width / 2, view.height / 2 + 26);
      g.globalAlpha = 1;
    }

    if (world.won) {
      const win = recent("win", 1e9).at(-1);
      const since = win ? time - win.time : 0;
      g.fillStyle = `rgba(13, 27, 42, ${Math.min(0.55, since)})`;
      g.fillRect(0, 0, view.width, view.height);
      g.globalAlpha = Math.min(1, since * 2);
      const last = !params.next;
      const total = Number(world.flags.moves ?? 0) + (last ? moves : 0);
      glowText(g, last ? "THE HARBOUR IS READY FOR WINTER" : "ALL BERTHS FULL", view.width / 2, view.height / 2 - 10, last ? 40 : 46, "#ffb703");
      g.font = `500 19px ${FONT}`;
      g.fillStyle = "#f1faee";
      const verdict = moves <= par ? "right on par" : `${moves - par} over par`;
      g.fillText(last ? `${total} moves in all  ·  this berth ${moves} (${verdict})` : `${moves} moves, ${verdict}`, view.width / 2, view.height / 2 + 28);
      g.font = `500 14px ${FONT}`;
      g.fillStyle = "rgba(169, 214, 229, 0.8)";
      g.fillText(last ? "Press R to stack them all again" : "On to the next berth…", view.width / 2, view.height / 2 + 62);
      g.globalAlpha = 1;
    }
  },
} satisfies Script;
