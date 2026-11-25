import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { InputScript, parseAssertion, validateScene } from "@ludra/core";
import { referenceDocs } from "../src/docs.ts";

/** docs/: the generated reference is current, and every sample in the guides is checked or run. */

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const CLI = fileURLToPath(new URL("../src/index.ts", import.meta.url));
const workDir = mkdtempSync(join(tmpdir(), "ludra-docs-"));
after(() => rmSync(workDir, { recursive: true, force: true }));

function ludra(...args: string[]) {
  const result = spawnSync(process.execPath, ["--conditions=ludra-dev", "--no-warnings", CLI, ...args], { encoding: "utf8" });
  return { code: result.status, out: result.stdout + result.stderr };
}

interface Block {
  lang: string;
  /** A file path after the language ("```json scenes/main.scene.json"): the block is that file of the page's project. */
  file?: string;
  text: string;
}

function blocks(markdown: string): Block[] {
  const found: Block[] = [];
  for (const match of markdown.matchAll(/^```(\w+)(?: +(\S+))?\n([\s\S]*?)^```$/gm)) found.push({ lang: match[1]!, file: match[2], text: match[3]! });
  return found;
}

const GUIDES = join(ROOT, "docs", "guide");
const guides = readdirSync(GUIDES).filter((name) => name.endsWith(".md"));

describe("docs", () => {
  test("the generated reference is current (run `npm run docs` after changing the engine's tables)", () => {
    for (const [path, text] of Object.entries(referenceDocs())) {
      assert.equal(readFileSync(join(ROOT, path), "utf8"), text, `${path} is stale: run npm run docs`);
    }
  });

  test("every guide's JSON parses, its scenes check clean, and its inputs and assertions parse", () => {
    assert.ok(guides.length >= 3);
    for (const guide of guides) {
      const all = blocks(readFileSync(join(GUIDES, guide), "utf8"));
      const prefabs: Record<string, unknown> = {};
      for (const b of all) {
        const match = b.file && /^prefabs\/(.+)\.prefab\.json$/.exec(b.file);
        if (match) prefabs[match[1]!] = JSON.parse(b.text);
      }
      for (const b of all) {
        const where = `${guide}: ${b.file ?? b.text.slice(0, 50)}`;
        if (b.lang === "json") {
          const value = JSON.parse(b.text);
          if (Array.isArray(value.entities)) {
            const { diagnostics } = validateScene({ ...value, prefabs: { ...prefabs, ...value.prefabs } });
            const errors = diagnostics.filter((d) => d.severity === "error");
            assert.deepEqual(errors, [], where);
          }
          for (const t of value.tests ?? []) {
            if (t.inputs) InputScript.parse(t.inputs);
            for (const a of t.assert) parseAssertion(a);
          }
        }
        if (b.lang === "inputs") for (const line of b.text.trim().split("\n")) assert.doesNotThrow(() => InputScript.parse(line), `${guide}: ${line}`);
        if (b.lang === "assertions") for (const line of b.text.trim().split("\n")) assert.doesNotThrow(() => parseAssertion(line), `${guide}: ${line}`);
      }
    }
  });

  test("a guide with a ludra.json is a whole game: it checks clean and its tests pass", () => {
    let games = 0;
    for (const guide of guides) {
      const files = blocks(readFileSync(join(GUIDES, guide), "utf8")).filter((b) => b.file);
      if (!files.some((b) => b.file === "ludra.json")) continue;
      games++;
      const dir = join(workDir, guide.replace(/\.md$/, ""));
      for (const b of files) {
        mkdirSync(dirname(join(dir, b.file!)), { recursive: true });
        writeFileSync(join(dir, b.file!), b.text);
      }
      const check = ludra("check", dir);
      assert.equal(check.code, 0, `${guide}: ${check.out}`);
      assert.doesNotMatch(check.out, /warning/, `${guide}: ${check.out}`);
      const tests = ludra("test", dir);
      assert.equal(tests.code, 0, `${guide}: ${tests.out}`);
      assert.match(tests.out, / 0 failed/);
    }
    assert.ok(games >= 1);
  });
});
