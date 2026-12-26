import { readFileSync } from "node:fs";
import { benchmark, strategies } from "../benchmark";

const path = new URL("./baselines/0.1.0.json", import.meta.url);
const baseline = JSON.parse(readFileSync(path, "utf8"));
const failures: string[] = [];
const results = strategies.map(strategy => {
  const before = baseline.strategies.find((entry: any) => entry.strategy === strategy)?.simulation;
  const after = benchmark(strategy, baseline.fixture.pricing).report.simulation;
  if (!before) throw new Error(`Missing baseline strategy: ${strategy}`);
  if (before.taskCompleted && !after.taskCompleted) failures.push(`${strategy}: lost task completion`);
  if (before.retainedAt100 && !after.retainedAt100) failures.push(`${strategy}: lost critical evidence`);
  for (const metric of ["inputTokens", "outputTokens", "peakTokens", "toolCalls", "duplicateOperations", "estimatedCostUSD"] as const) {
    if (after[metric] > before[metric]) failures.push(`${strategy}: ${metric} regressed (${before[metric]} -> ${after[metric]})`);
  }
  return { strategy, before, after };
});
const passed = failures.length === 0;
console.log(JSON.stringify({ baseline: baseline.fixture, passed, failures, results }, null, 2));
if (!passed) process.exitCode = 1;
