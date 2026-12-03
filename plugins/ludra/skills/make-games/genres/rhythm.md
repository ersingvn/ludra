# Rhythm games

Start from the nearest template (a `platformer` for a rhythm platformer, `breakout` for an abstract lane game) and add a beat. Run `npx @ludra/cli components beat`, and read the music section of `reference/looks.md`: the game writes its own music, on the same clock as the chart.

## The parts

- **`beat`** (one per scene, on any entity): a clock in beats. `bpm` 0 takes the scene music's tempo, so chart and music share one clock. `offset` is the count-in.
- **The chart**: `"notes": [{ "beat": 4, "lane": "left" }, ...]` or, easier to write, `"chart": { "left": "x-x- x---", "right": "--x- --x-" }` with `steps` per beat (2 = eighths) from beat `start`. A lane is the action that plays it.
- **Judging**: a press within `good` seconds of a note judges it good, within `perfect` perfect; a note left past `good` is a miss. Each fires `note` (`lane`, `judge`, `offset`). `clear` (0..1): at the chart's end, hitting that share wins, less is game over.
- **Scripts** read `world.beat`: `bpm`, `beat` (with its fraction), `index`, `phase` (0..1 through the beat), `onBeat`, `notes` (the tally) and `upcoming` (up to 32 notes still to play, soonest first, each `{ lane, beat, time }` with `time` in seconds). Draw notes falling toward the hit line from `upcoming`, and pulse the world with `phase`.
- The `beat` event fires on every beat, for effects that pulse with the music.

## Variants

- **Lane game**: four lanes (`left`, `down`, `up`, `right`), notes falling, a hit line, combos.
- **Rhythm platformer or shooter**: the world moves on the beat (`onBeat` in scripts), and actions on the beat do more.
- **Tap game**: the pointer instead of keys: a script reads `world.pointer.pressed` and judges against `world.beat.upcoming` itself.

## What makes it good

- **Music first.** Write a track worth listening to, then chart what a player would want to tap: the kick, the snare, the melody's accents.
- **Fair timing.** Charts on the beat grid (`review` flags notes between sixteenths and a bpm that isn't the music's), windows wide enough for a person (perfect 0.05 s, good 0.1 s).
- **Feedback on every note.** A flash, a sound, the judgement written big, and a combo counter. Misses visible but gentle.

## Proof

- `npx @ludra/cli solve` plays a chart note by note and prints the route as a test; `fuzz` plays random presses against it.
- A press is timed at the start of its frame: `wait:2s, left:2f` presses at exactly 2.000 s. Compute the inputs from the chart (beat × 60 / bpm + offset).
- Tests: `"notes.perfect >= 30"`, `"notes.miss == 0"`, `"notes.maxCombo == 32"`, `"won == true"`.
- `review` flags a chart no test plays (`R_CHART_UNTESTED`) and one off the beat (`R_CHART_OFF_BEAT`).
