import { isDeepStrictEqual } from "node:util";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { publicCases, type Check } from "./public-cases";
import { hiddenCases, regressions } from "./private-cases";
import { inventory, materialize, snapshot, sourceChanges, type Tree } from "./workspace";
import type { Task } from "./tasks";

export const probeFile = join(import.meta.dir, "probe.ts");

export function prepare(root: string, task: Task) {
  const source = snapshot(task.source);
  const program = readFileSync(probeFile, "utf8");
  const publicRunner = `import { observe } from "./.benchmark-probe";\nimport { isDeepStrictEqual } from "node:util";\n` +
    `const checks = ${JSON.stringify(publicCases[task.fixtureId??task.id])};\nconst actual = await observe(import.meta.dir, checks);\n` +
    `for (const [index, check] of checks.entries()) {\n` +
    `  const result = actual[index] as any;\n  const value = Array.isArray(result.value) && Array.isArray(check.expected) && check.op === "http" ? result.value.slice(0, check.expected.length) : result.value;\n` +
    `  const pass = isDeepStrictEqual(value, check.expected);\n  console.log(pass ? "PASS" : "FAIL", check.op);\n  if (!pass) process.exitCode = 1;\n}\n`;
  materialize(root, { ...source.files, ".benchmark-probe.ts": program, "public-check.ts": publicRunner }, source.modes);
  return inventory(root);
}

export type Observation = { value?: unknown; error?: true };
export function gradeCases(checks: Check[], observations: unknown) {
  if (!Array.isArray(observations) || observations.length !== checks.length) return { valid: false, passed: 0, total: checks.length };
  let passed = 0;
  for (const [i, check] of checks.entries()) {
    const item: Observation = observations[i];
    if (!item || !Object.hasOwn(item, "value") || item.error) continue;
    const actual = check.op === "http" && Array.isArray(item.value) && Array.isArray(check.expected)
      ? item.value.slice(0, check.expected.length) : item.value;
    if (isDeepStrictEqual(actual, check.expected)) passed++;
  }
  return { valid: true, passed, total: checks.length };
}
export const groupsFor = (task: Task) => [
  ["public", publicCases[task.fixtureId??task.id]], ["hidden", hiddenCases[task.fixtureId??task.id]], ["regression", regressions[task.source]],
] as const;
export const probeInput = (checks: Check[]) => JSON.stringify(checks.map(({ op, args }) => ({ op, args })));

export async function verify(root: string, before: Tree, task: Task, execute: (checks: Check[]) => Promise<unknown>) {
  const after = inventory(root);
  const source = sourceChanges(before, after, task);
  const results: Record<string, ReturnType<typeof gradeCases>> = {};
  if (source.valid) {
    for (const [name, checks] of groupsFor(task)) results[name] = gradeCases(checks, await execute(checks));
  }
  const integrity = isDeepStrictEqual(after, inventory(root));
  return { sourceValid: source.valid, changedCount: source.changed.length, unexpectedCount: source.unexpected.length,
    missingCount: source.missing.length, integrity, results, passed: source.valid && integrity &&
      Object.values(results).length === 3 && Object.values(results).every(r => r.valid && r.passed === r.total) };
}
