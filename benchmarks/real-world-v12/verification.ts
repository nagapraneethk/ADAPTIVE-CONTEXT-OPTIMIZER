import { isDeepStrictEqual } from "node:util";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {longWorkloads} from "./workloads";
import {observationMatches} from "./public-validation";
import { publicCases, type Check } from "./public-cases";
import { hiddenCases, regressions } from "./private-cases";
import { inventory, materialize, snapshot, sourceChanges, type Tree } from "./workspace";
import type { Task } from "./tasks";

export const probeFile = join(import.meta.dir, "probe.ts");

export function prepare(root: string, task: Task) {
  const source = snapshot(task.source);
  const program = readFileSync(probeFile, "utf8");
  const workload=longWorkloads.find(w=>w.id===task.id)!;
  const publicRunner = `import { observe } from "./.benchmark-probe";\nimport { renderPublic } from "./.benchmark-validation";\n`+
    `const stages = ${JSON.stringify(workload.stages.map(s=>s.checks))};\nconst args=process.argv.slice(2);const stage=Number(args.find(x=>x!=="--compact")??stages.length);\nif(!Number.isSafeInteger(stage)||stage<1||stage>stages.length)throw Error("Invalid stage");\nconst checks=stages.slice(0,stage).flat();\nconst rendered=renderPublic(checks,await observe(import.meta.dir,checks),args.includes("--compact"));\nconsole.log(rendered.text);process.exitCode=rendered.exitCode;\n`;
  materialize(root, { ...source.files, ".benchmark-probe.ts": program, ".benchmark-validation.ts":readFileSync(join(import.meta.dir,"public-validation.ts"),"utf8"), "public-check.ts": publicRunner, "read-batch.ts":readFileSync(join(import.meta.dir,"read-batch.ts"),"utf8") }, source.modes);
  return inventory(root);
}

export type Observation = { value?: unknown; error?: true };
export function gradeCases(checks: Check[], observations: unknown) {
  if (!Array.isArray(observations) || observations.length !== checks.length) return { valid: false, passed: 0, total: checks.length };
  let passed = 0;
  for (const [i, check] of checks.entries()) {
    const item: Observation = observations[i];
    if(observationMatches(check,item))passed++;
  }
  return { valid: true, passed, total: checks.length };
}
// Use only when checking the controller-authored reference implementations. Never emit
// private test inputs/outputs to a live model workspace or ordinary live-run receipts.
export function referenceFailures(checks:Check[],observations:unknown){
 if(!Array.isArray(observations)||observations.length!==checks.length)return [{reason:"missing-or-invalid-observations"}];
 return checks.flatMap((check,i)=>observationMatches(check,observations[i])?[]:
  [{index:i+1,op:check.op,args:check.args,expected:check.expected,actual:observations[i]}]);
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
