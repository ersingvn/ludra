#!/usr/bin/env node
import { parseArgs } from "node:util";
import { add, blocks } from "./commands/blocks.ts";
import { check } from "./commands/check.ts";
import { components } from "./commands/components.ts";
import { dev } from "./commands/dev.ts";
import { feedback } from "./commands/feedback.ts";
import { replay } from "./commands/replay.ts";
import { diff } from "./commands/diff.ts";
import { build } from "./commands/build.ts";
import { fuzz } from "./commands/fuzz.ts";
import { inspect } from "./commands/inspect.ts";
import { create } from "./commands/new.ts";
import { play } from "./commands/play.ts";
import { test } from "./commands/test.ts";
import { review } from "./commands/review.ts";
import { solve } from "./commands/solve.ts";
import { studio } from "./commands/studio.ts";
import { paint } from "./format.ts";
import { HELP } from "./help.ts";
import { CliError } from "./project.ts";

// Ludra strips types from game scripts with Node's built-in stripTypeScriptTypes, which warns that it is
// experimental on every use. That warning is noise for game authors, so drop just that one.
const emitWarning = process.emitWarning.bind(process);
process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
  if (String(warning instanceof Error ? warning.message : warning).includes("stripTypeScriptTypes")) return;
  return (emitWarning as (...args: unknown[]) => void)(warning, ...rest);
}) as typeof process.emitWarning;


async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      scene: { type: "string" },
      inputs: { type: "string" },
      duration: { type: "string" },
      watch: { type: "string" },
      every: { type: "string" },
      ascii: { type: "boolean" },
      columns: { type: "string" },
      screenshot: { type: "string" },
      sheet: { type: "string" },
      camera: { type: "string" },
      debug: { type: "boolean" },
      out: { type: "string" },
      json: { type: "boolean" },
      template: { type: "string" },
      port: { type: "string" },
      at: { type: "string" },
      id: { type: "string" },
      force: { type: "boolean" },
      strict: { type: "boolean" },
      fast: { type: "boolean" },
      time: { type: "string" },
      budget: { type: "string" },
      "allow-deaths": { type: "boolean" },
      seed: { type: "string" },
      threshold: { type: "string" },
      goal: { type: "string" },
      sessions: { type: "string" },
      seconds: { type: "string" },
      "no-softlocks": { type: "boolean" },
      "no-record": { type: "boolean" },
      studio: { type: "boolean" },
      take: { type: "string" },
      test: { type: "boolean" },
      mark: { type: "string" },
      from: { type: "string" },
      carry: { type: "string" },
      events: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [command, target, extra] = positionals;

  if (values.help || !command || command === "help") {
    console.log(HELP);
    return 0;
  }
  switch (command) {
    case "new":
      return create(target, values);
    case "check":
      return check(target ?? ".", values);
    case "play":
      return play(target ?? ".", values);
    case "test":
      return test(target ?? ".", values);
    case "solve":
      return solve(target ?? ".", values);
    case "fuzz":
      return fuzz(target ?? ".", values);
    case "review":
      return review(target ?? ".", values);
    case "components":
      return components(target, values);
    case "dev":
      return dev(target ?? ".", values);
    case "studio":
      return studio(target ?? ".", values);
    case "replay":
      return replay(target ?? ".", values);
    case "feedback":
      return feedback(target ?? ".", values);
    case "inspect":
      return inspect(target, values);
    case "build":
      return build(target ?? ".", values);
    case "diff":
      return diff(target, extra, values);
    case "blocks":
      return blocks(values);
    case "add":
      return add(target, extra ?? ".", values);
    default:
      throw new CliError(`Unknown command "${command}".\n\n${HELP}`);
  }
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (err) {
  // parseArgs reports unknown flags with a code; show those like our own errors.
  const known = err instanceof CliError || (err as NodeJS.ErrnoException).code?.startsWith("ERR_PARSE_ARGS");
  console.error(known ? paint("red", (err as Error).message) : err);
  process.exitCode = 1;
}
