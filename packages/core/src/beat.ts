/**
 * The beat (v1.0 motion): a clock in beats from the music's tempo, and a chart of notes judged
 * perfect, good or miss as the player presses. It runs on the simulation's own clock (frame /
 * 60), which is also the clock the music is generated from, so the same presses judge the same
 * way on every machine and in every test. Everything lives on the conductor entity, so it is
 * saved with it.
 */
import { FIXED_DT } from "./time.ts";
import { ACTIONS, type Action } from "./types.ts";
import type { Entity } from "./world.ts";

export interface Beat {
  /** Beats per minute; 0 = the music's tempo (120 without music). */
  bpm: number;
  /** Seconds from the start of the scene to beat 0. */
  offset: number;
  notes: { beat: number; lane?: string }[];
  /** Lane (an action) → steps, e.g. { "left": "x-x- x---" }. */
  chart: Record<string, string>;
  /** Steps per beat in chart strings. */
  steps: number;
  /** The beat chart strings start at. */
  start: number;
  /** Half-widths of the hit windows, in seconds. */
  perfect: number;
  good: number;
  /** Share of notes to hit for a win when the chart ends; 0 = the chart's end decides nothing. */
  clear: number;
}

export type Judgement = "perfect" | "good" | "miss";

export interface Note {
  /** Its beat, its time in seconds, and its lane (the action that plays it). */
  beat: number;
  time: number;
  lane: Action;
  judged: "" | Judgement;
}

export interface Tally {
  perfect: number;
  good: number;
  miss: number;
  combo: number;
  maxCombo: number;
  hit: number;
  total: number;
}

export interface BeatState extends Beat {
  chartNotes: Note[];
  /** The last whole beat announced. */
  lastBeat: number;
  tally: Tally;
  /** The chart's end was judged (won or lost). */
  ended: boolean;
}

export const DEFAULT_BPM = 120;

/** The notes of a beat, from `notes` and `chart` strings, in time order. */
export function chartNotes(b: Pick<Beat, "notes" | "chart" | "steps" | "start" | "offset">, bpm: number): Note[] {
  const notes: Note[] = [];
  const at = (beat: number) => b.offset + (beat * 60) / bpm;
  for (const n of b.notes) notes.push({ beat: n.beat, time: at(n.beat), lane: (n.lane ?? "action") as Action, judged: "" });
  for (const [lane, steps] of Object.entries(b.chart)) {
    let step = 0;
    for (const ch of steps) {
      if (ch === " " || ch === "|") continue;
      if (ch === "x" || ch === "X") {
        const beat = b.start + step / Math.max(1, b.steps);
        notes.push({ beat, time: at(beat), lane: lane as Action, judged: "" });
      }
      step++;
    }
  }
  return notes.sort((p, q) => p.time - q.time || (p.lane < q.lane ? -1 : p.lane > q.lane ? 1 : 0));
}

export function newBeatState(b: Beat, musicTempo: number | undefined): BeatState {
  const bpm = b.bpm > 0 ? b.bpm : (musicTempo ?? DEFAULT_BPM);
  const chart = chartNotes(b, bpm);
  return { ...b, bpm, chartNotes: chart, lastBeat: -1, tally: { perfect: 0, good: 0, miss: 0, combo: 0, maxCombo: 0, hit: 0, total: chart.length }, ended: false };
}

export type BeatEvent =
  | { type: "beat"; entity: string; beat: number; x: number; y: number; z?: number }
  | { type: "note"; entity: string; lane: string; judge: Judgement; offset: number; note: number; x: number; y: number; z?: number };

/**
 * One frame of the beat: announce a new whole beat, judge this frame's presses against the
 * nearest unjudged note in their lane, and count notes nobody played in time as missed.
 * Returns "clear" or "fail" the frame the chart's end decides the scene.
 */
export function updateBeat(e: Entity, frame: number, pressed: ReadonlySet<Action>, emit: (event: BeatEvent) => void): "clear" | "fail" | undefined {
  const b = e.beat!;
  // The time the frame's input happened: the start of the step, so "wait:2s, action:2f" presses at 2.000 s.
  const t = (frame - 1) * FIXED_DT;
  const where = { x: e.transform.x, y: e.transform.y };
  const index = Math.floor(((t - b.offset) * b.bpm) / 60 + 1e-9);
  if (index > b.lastBeat && index >= 0) {
    b.lastBeat = index;
    emit({ type: "beat", entity: e.id, beat: index, ...where });
  }
  const tally = b.tally;
  const judge = (n: Note, i: number, j: Judgement, offset: number) => {
    n.judged = j;
    tally[j]++;
    if (j === "miss") tally.combo = 0;
    else {
      tally.hit++;
      tally.combo++;
      tally.maxCombo = Math.max(tally.maxCombo, tally.combo);
    }
    emit({ type: "note", entity: e.id, lane: n.lane, judge: j, offset: Math.round(offset * 1000) / 1000, note: i, ...where });
  };
  for (const lane of ACTIONS) {
    if (!pressed.has(lane)) continue;
    let best = -1;
    let gap = Infinity;
    b.chartNotes.forEach((n, i) => {
      if (n.judged !== "" || n.lane !== lane) return;
      const d = Math.abs(t - n.time);
      if (d <= b.good + 1e-9 && d < gap) {
        best = i;
        gap = d;
      }
    });
    if (best >= 0) judge(b.chartNotes[best]!, best, gap <= b.perfect + 1e-9 ? "perfect" : "good", t - b.chartNotes[best]!.time);
  }
  b.chartNotes.forEach((n, i) => {
    if (n.judged === "" && t - n.time > b.good + 1e-9) judge(n, i, "miss", t - n.time);
  });
  if (!b.ended && b.clear > 0 && b.chartNotes.length > 0 && b.chartNotes.every((n) => n.judged !== "")) {
    b.ended = true;
    return tally.hit / tally.total >= b.clear - 1e-9 ? "clear" : "fail";
  }
  return undefined;
}

/** world.beat as scripts and draw hooks see it. */
export interface BeatView {
  bpm: number;
  /** Beats since beat 0, with the fraction: 3.5 is halfway from beat 3 to 4. Negative before the offset. */
  beat: number;
  /** The whole beat. */
  index: number;
  /** 0..1 through the current beat: 0 on the beat. Draw pulses with it. */
  phase: number;
  /** True on the frame a new beat started. */
  onBeat: boolean;
  notes: Tally;
  /** The notes still to play, soonest first: lane, beat and time in seconds (draw them falling toward the line). */
  upcoming: { lane: string; beat: number; time: number }[];
}

export function beatView(entities: readonly Entity[], frame: number): BeatView | undefined {
  const b = entities.find((e) => e.beat)?.beat;
  if (!b) return undefined;
  const t = Math.max(0, frame - 1) * FIXED_DT;
  const beat = ((t - b.offset) * b.bpm) / 60;
  const index = Math.floor(beat + 1e-9);
  const prev = Math.floor(((Math.max(0, frame - 2) * FIXED_DT - b.offset) * b.bpm) / 60 + 1e-9);
  return {
    bpm: b.bpm,
    beat,
    index,
    phase: beat - index,
    onBeat: frame > 0 && (index !== prev || frame === 1) && index >= 0,
    notes: { ...b.tally },
    upcoming: b.chartNotes.filter((n) => n.judged === "").slice(0, 32).map((n) => ({ lane: n.lane, beat: n.beat, time: n.time })),
  };
}
