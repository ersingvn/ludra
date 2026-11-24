import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../src/index.ts", import.meta.url));
const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/pointer/${name}`, import.meta.url));

function ludra(...args: string[]) {
  const result = spawnSync(process.execPath, ["--conditions=ludra-dev", "--no-warnings", CLI, ...args], { encoding: "utf8" });
  return { code: result.status, out: result.stdout + result.stderr };
}

describe("pointer games", () => {
  test("a card game is played by clicks and drags in its tests", () => {
    const { code, out } = ludra("test", fixture("cards"));
    assert.equal(code, 0, out);
    assert.match(out, /5 passed, 0 failed/);
  });

  test("check knows the pointer components", () => {
    const { code, out } = ludra("check", fixture("cards"));
    assert.equal(code, 0, out);
    assert.match(out, /no problems/);
  });
});
