import type { DrawContext, Script, ScriptEntity, ScriptWorld } from "@ludra/core";

/**
 * The duel: you against the Moth. This entity is the Moth (it draws it) and the referee.
 *
 * - A card's `rank` is its cost in light, its `suit` what it does, and POWER how much.
 * - Cards reach the lantern (the "altar" pile) by a drop or a click. Each frame this script
 *   compares where every card is with where it was: a move from the hand to the lantern that
 *   the rules allow is played; anything else is put back where it came from ("refuse").
 * - The buttons ask for things through world.flags.ask ("deal", "end"); this script answers.
 * - After you end your turn the Moth waits a beat, then does what its intent said.
 */

/** What each card does, by face. Cost is the card's rank. */
const POWER: Record<string, number> = { Ember: 6, Flare: 13, Lantern: 22, Veil: 6, Wick: 2 };

/** The Moth's turns, in order, shown to the player a turn ahead. Then it starts again. */
const INTENTS: { attack: number; block: number }[] = [
  { attack: 7, block: 0 },
  { attack: 5, block: 6 },
  { attack: 10, block: 0 },
  { attack: 3, block: 10 },
  { attack: 14, block: 0 },
];

const HAND = 5;
const HAND_MAX = 6;
const ENERGY = 3;
/** Frames the Moth waits before it moves, so its turn reads as a turn. */
const FOE_TURN = 48;

interface State {
  hp: number;
  maxHp: number;
  block: number;
  foe: number;
  foeMax: number;
  foeBlock: number;
  energy: number;
  turn: number;
  phase: "you" | "foe";
  wait: number;
  intent: number;
  dealt: boolean;
  played: number;
  message: string;
  /** Where each card was at the end of the last frame: [pile, index]. */
  where: Record<string, [string, number]>;
}

const PILES = ["deck", "hand", "altar", "discard"];

function snapshot(world: ScriptWorld): Record<string, [string, number]> {
  const where: Record<string, [string, number]> = {};
  for (const name of PILES) world.deck(name).cards().forEach((c, i) => (where[c.id] = [name, i]));
  return where;
}

function draw(world: ScriptWorld, n: number): void {
  const deck = world.deck("deck");
  for (let i = 0; i < n && world.deck("hand").size < HAND_MAX; i++) {
    if (deck.size === 0) {
      const ashes = world.deck("discard").cards();
      if (ashes.length === 0) return;
      for (const c of ashes) deck.put(c);
      deck.shuffle();
      world.emit("reshuffle");
    }
    deck.draw("hand", 1);
  }
}

function play(card: ScriptEntity, s: State, world: ScriptWorld): string | undefined {
  if (s.phase !== "you") return "Wait: the Moth is moving";
  const cost = card.card!.rank;
  if (cost > s.energy) return `Not enough light (${card.card!.face} needs ${cost})`;
  s.energy -= cost;
  s.played++;
  const power = POWER[card.card!.face] ?? 0;
  if (card.card!.suit === "strike") {
    const soaked = Math.min(s.foeBlock, power);
    s.foeBlock -= soaked;
    s.foe = Math.max(0, s.foe - (power - soaked));
    world.emit("scorch", { amount: power - soaked, soaked });
  } else if (card.card!.suit === "ward") {
    s.block += power;
    world.emit("shield-up", { amount: power });
  } else {
    draw(world, power);
    world.emit("kindle", { amount: power });
  }
  return undefined;
}

function endTurn(s: State, world: ScriptWorld): void {
  for (const name of ["hand", "altar"]) for (const c of world.deck(name).cards()) world.deck("discard").put(c);
  s.phase = "foe";
  s.wait = FOE_TURN;
}

function mothActs(s: State, world: ScriptWorld): void {
  const intent = INTENTS[s.intent % INTENTS.length]!;
  s.foeBlock = intent.block;
  if (intent.block > 0) world.emit("cocoon", { amount: intent.block });
  const soaked = Math.min(s.block, intent.attack);
  s.hp = Math.max(0, s.hp - (intent.attack - soaked));
  world.emit("moth-bite", { amount: intent.attack - soaked, soaked });
  if (s.hp <= 0) {
    world.lose();
    return;
  }
  s.intent++;
  s.turn++;
  s.phase = "you";
  s.energy = ENERGY;
  s.block = 0;
  s.dealt = false;
  s.played = 0;
}

export default {
  start({ self, world }) {
    const s: State = {
      hp: 30,
      maxHp: 30,
      block: 0,
      foe: 56,
      foeMax: 56,
      foeBlock: 0,
      energy: ENERGY,
      turn: 1,
      phase: "you",
      wait: 0,
      intent: 0,
      dealt: false,
      played: 0,
      message: "",
      where: snapshot(world),
    };
    Object.assign(self.state, s);
  },

  update({ self, world }) {
    const s = self.state as unknown as State;

    // 1. The player's moves since last frame: play them, or put them back.
    for (const card of world.all("card")) {
      const was = s.where[card.id];
      const now = world.deck("deck").pileOf(card);
      if (!was || now === was[0]) continue;
      const refusal = was[0] !== "hand" || now !== "altar" ? "Only cards in your hand can be played" : play(card, s, world);
      if (refusal) {
        world.deck(was[0]).put(card, was[1]);
        s.message = refusal;
        world.emit("refuse", { card: card.id });
      }
    }
    if (s.foe <= 0) {
      world.win();
      return;
    }

    // 2. What the buttons asked for.
    const ask = world.flags.ask;
    world.flags.ask = "";
    if (ask === "deal" && s.phase === "you" && !s.dealt) {
      draw(world, HAND);
      s.dealt = true;
      s.message = "";
    }
    if (ask === "end" && s.phase === "you") {
      endTurn(s, world);
      s.message = "";
    }

    // 3. The Moth's turn, after a beat.
    if (s.phase === "foe") {
      s.wait--;
      if (s.wait <= 0) mothActs(s, world);
    }

    const deal = world.get("deal");
    const end = world.get("end-turn");
    if (deal?.ui) deal.ui.enabled = s.phase === "you" && !s.dealt;
    if (end?.ui) end.ui.enabled = s.phase === "you";
    s.where = snapshot(world);
  },

  /** The Moth: wings that beat, eyes that glow, its health and what it means to do next. */
  draw({ g, self, time, recent }: DrawContext) {
    const s = self.state as unknown as State;
    if (s.foe === undefined) return;
    const { x, y } = self;
    const hurt = recent("scorch", 0.4).length > 0;
    const lunge = recent("moth-bite", 0.35).length > 0 ? 18 : 0;
    const flap = Math.sin(time * 5.2) * 0.22 + 0.78;
    const bob = Math.sin(time * 1.7) * 5;
    g.save();
    g.translate(x, y + bob + lunge);

    // Its glow.
    const halo = g.createRadialGradient(0, 0, 4, 0, 0, 110);
    halo.addColorStop(0, "rgba(185, 163, 227, 0.32)");
    halo.addColorStop(1, "rgba(185, 163, 227, 0)");
    g.fillStyle = halo;
    g.fillRect(-120, -120, 240, 240);

    // Wings: two pairs, beating.
    for (const side of [-1, 1]) {
      g.save();
      g.scale(side * flap, 1);
      const wing = g.createLinearGradient(0, -40, 90, 30);
      wing.addColorStop(0, hurt ? "#f3e6c4" : "#b9a3e3");
      wing.addColorStop(1, "#3b2a55");
      g.fillStyle = wing;
      g.beginPath();
      g.moveTo(4, -6);
      g.bezierCurveTo(40, -62, 98, -58, 96, -16);
      g.bezierCurveTo(94, 6, 50, 6, 4, 4);
      g.fill();
      g.beginPath();
      g.moveTo(4, 4);
      g.bezierCurveTo(46, 10, 74, 38, 58, 58);
      g.bezierCurveTo(40, 72, 14, 40, 3, 14);
      g.fill();
      // Eye spots on the wings.
      g.fillStyle = "#2a1d3f";
      g.beginPath();
      g.arc(58, -22, 11, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#e8b64c";
      g.beginPath();
      g.arc(58, -22, 5, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "rgba(243, 230, 196, 0.35)";
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(8, -2);
      g.quadraticCurveTo(50, -30, 88, -22);
      g.stroke();
      g.restore();
    }
    // Body and head.
    g.fillStyle = "#2a1d3f";
    g.beginPath();
    g.ellipse(0, 10, 9, 30, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#3b2a55";
    g.beginPath();
    g.arc(0, -22, 11, 0, Math.PI * 2);
    g.fill();
    // Antennae.
    g.strokeStyle = "#b9a3e3";
    g.lineWidth = 2;
    for (const side of [-1, 1]) {
      g.beginPath();
      g.moveTo(side * 4, -30);
      g.quadraticCurveTo(side * 18, -52, side * 26, -50 + Math.sin(time * 3 + side) * 3);
      g.stroke();
    }
    // Eyes.
    g.shadowColor = "#e8b64c";
    g.shadowBlur = 12;
    g.fillStyle = "#e8b64c";
    for (const side of [-1, 1]) {
      g.beginPath();
      g.arc(side * 5, -23, 2.6, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();

    // Its health, under it.
    const w = 200;
    const bx = x - w / 2;
    const by = y + 74;
    g.save();
    g.fillStyle = "rgba(18, 13, 31, 0.75)";
    g.beginPath();
    g.roundRect(bx - 3, by - 3, w + 6, 16, 8);
    g.fill();
    g.fillStyle = "#e2553f";
    g.beginPath();
    g.roundRect(bx, by, (w * s.foe) / s.foeMax, 10, 5);
    g.fill();
    if (s.foeBlock > 0) {
      g.strokeStyle = "#6fd3c7";
      g.lineWidth = 2;
      g.beginPath();
      g.roundRect(bx - 4, by - 4, w + 8, 18, 9);
      g.stroke();
    }
    g.font = "700 15px Cinzel, serif";
    g.textAlign = "center";
    g.textBaseline = "top";
    g.fillStyle = "#f3e6c4";
    g.fillText(`The Moth  ${s.foe} / ${s.foeMax}${s.foeBlock > 0 ? `  · shield ${s.foeBlock}` : ""}`, x, by + 16);

    // Its intent: what it will do when you end your turn.
    const intent = INTENTS[s.intent % INTENTS.length]!;
    const ix = x + 150;
    const iy = y - 10;
    g.fillStyle = "rgba(18, 13, 31, 0.8)";
    g.strokeStyle = "rgba(232, 182, 76, 0.7)";
    g.lineWidth = 1.5;
    g.beginPath();
    g.roundRect(ix - 8, iy - 26, 112, intent.block > 0 ? 74 : 52, 10);
    g.fill();
    g.stroke();
    g.textAlign = "left";
    g.textBaseline = "middle";
    g.font = "700 13px Cinzel, serif";
    g.fillStyle = "#b9a3e3";
    g.fillText("NEXT", ix, iy - 14);
    g.font = "700 17px Cinzel, serif";
    g.fillStyle = "#e2553f";
    g.fillText(`Bite ${intent.attack}`, ix, iy + 6);
    if (intent.block > 0) {
      g.fillStyle = "#6fd3c7";
      g.fillText(`Shell ${intent.block}`, ix, iy + 28);
    }
    g.restore();
  },
} satisfies Script;
