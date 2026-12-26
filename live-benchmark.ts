import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { finalPrompt, verifyAnswer, type Strategy } from "./benchmark";
import { infer, publicRun, sha256 } from "./benchmarks/live-runner";
import { verifyBaseline, verifyV02 } from "./benchmarks/baseline-source";
import { ratesFromEnvironment, summarize, compare } from "./benchmarks/metrics";

const [model, control = "selective", rawRepeats = "1", baselineRoot] = process.argv.slice(2);
const repeats = Number(rawRepeats);
if (!model || !/^[\w.-]+$/.test(model) || !["selective", "retrieval", "version", "version-v02"].includes(control)
    || !Number.isInteger(repeats) || repeats < 1 || repeats > 10 || (["version", "version-v02"].includes(control)) !== !!baselineRoot) {
  console.error("Usage: bun live-benchmark.ts <pinned-model> [selective|retrieval] [1-10 repeats]\n       bun live-benchmark.ts <pinned-model> version <repeats> <verified-v0.1.0-source>\n       bun live-benchmark.ts <pinned-model> version-v02 <repeats> <verified-v0.2.0-source>");
  process.exit(2);
}
const rates = ratesFromEnvironment();
const baseline = baselineRoot ? (control === "version-v02" ? verifyV02(baselineRoot) : verifyBaseline(baselineRoot)) : null;
const previous = baseline ? await import(join(baseline, "benchmark.ts")) : null;
const previousLabel = control === "version-v02" ? "v0.2.0" : "v0.1.0";
const labels = previous ? [previousLabel, "candidate"] : [control, "hybrid"];
const provenance = {
  benchmark: sha256(readFileSync(join(import.meta.dir, "benchmark.ts"))),
  runner: sha256(readFileSync(join(import.meta.dir, "benchmarks/live-runner.ts"))),
  candidate: sha256(readFileSync(join(import.meta.dir, "store.ts"))),
  baseline: baseline ? sha256(readFileSync(join(baseline, "store.ts"))) : null,
};
// Build both prompts once, so changing UUIDs from replay cannot perturb repeated prompt bytes.
const prompts = new Map(labels.map(label => [label, label === previousLabel ? previous.finalPrompt("hybrid")
  : finalPrompt((label === "candidate" ? "hybrid" : label) as Strategy)]));
const cwd = mkdtempSync(join(tmpdir(), "adaptive-context-live-"));
try {
  const runs = [];
  for (let index = 0; index < repeats; index++) {
    const order = index % 2 ? [...labels].reverse() : labels;
    for (const strategy of order) {
      const result = await infer(model, prompts.get(strategy)!, cwd);
      runs.push({ strategy, pair: index + 1, ...publicRun(result),
        passed: result.exitCode === 0 && !result.timedOut && result.complete && result.tools === 0 && verifyAnswer(result.answer) });
    }
    if (runs.some(result => !result.measured)) break;
  }
  const passed = runs.length === repeats * 2 && runs.every(run => run.passed);
  const comparison = compare(runs, labels[0], labels[1], rates);
  console.log(JSON.stringify({ model, scope: "final inference after 100 synthetic operations",
    configuration: "read-only; no user config, memories, subagents or web search; low effort",
    provenance, rates, runs, summary: summarize(runs, rates), comparison, passed }, null, 2));
  if (!passed || comparison.nonRegression === false) process.exitCode = 1;
} finally { rmSync(cwd, { recursive: true, force: true }); }
