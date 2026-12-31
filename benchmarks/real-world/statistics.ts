import { describe } from "../metrics";
import type { Pricing } from "./config";
import type { Result } from "./execution";
import { cost } from "./pricing";
import type { CohortResults } from "./records";
import { tasks } from "./tasks";

export function metrics(run: Result, pricing: Pricing | null) {
  const usage = run.measured && run.tokens.valid ? run.tokens.observed : null;
  const price = usage ? cost(usage, pricing) : { normalized: null, observed: null };
  return {
    inputTokens: usage?.input ?? null, cachedInputTokens: usage?.cached ?? null,
    uncachedInputTokens: usage ? usage.input - usage.cached : null, outputTokens: usage?.output ?? null,
    totalTokens: usage?.total ?? null, cacheHitFraction: usage && usage.input ? usage.cached / usage.input : null,
    observedApiEquivalent: price.observed, cacheNormalizedApiEquivalent: price.normalized,
    wallMs: run.wallMs, codexMs: run.codexMs, gradeMs: run.gradeMs,
    calls: run.trace?.toolCalls ?? null, toolFailures: run.trace?.toolFailures ?? null,
    repeatedCommands: run.trace?.repeatedCommands ?? null, repeatedFileReads: run.trace?.repeatedFileReads ?? null,
    compactions: run.trace?.observedCompactions ?? null, contextRecovered: run.recovery === null ? null : Number(run.recovery),
    acoCalls: run.trace?.acoCalls ?? null, acoFailures: run.trace?.acoFailures ?? null,
    captureMs: run.trace?.captureMs ?? null, retrievalMs: run.trace?.retrievalMs ?? null,
    totalPacketBytes: run.trace?.packetBytes.length ? run.trace.packetBytes.reduce((a, b) => a + b, 0) : null,
  };
}
type Metric = keyof ReturnType<typeof metrics>;
const samples = (runs: Result[], pricing: Pricing | null, field: Metric) =>
  runs.flatMap(run => { const value = metrics(run, pricing)[field]; return value === null ? [] : [{ slot: run.slot.id, value }]; });

function distribution(rows: { slot: string; value: number }[]) {
  const stats = describe(rows.map(row => row.value));
  const outliers = rows.length >= 3 && stats?.median
    ? rows.filter(row => Math.abs(row.value - stats.median) / stats.median > .2) : [];
  return { n: rows.length, ...stats, outliers };
}

export function statistics(cohort: CohortResults, pricing: Pricing | null) {
  const fields = Object.keys(metrics({ measured: false, trace: null, recovery: null,
    wallMs: null, codexMs: null, gradeMs: null } as Result, null)) as Metric[];
  const result = ["all", ...tasks.map(task => task.id)].map(label => {
    const selected = cohort.filter(row => label === "all" || row.slot.task === label);
    const runs = selected.flatMap(row => row.attempts.slice(-1));
    const groups = (["A", "B"] as const).map(arm => {
      const planned = selected.filter(row => row.slot.arm === arm).length;
      const group = runs.filter(run => run.slot.arm === arm);
      const history = selected.flatMap(row => row.attempts).filter(run => run.slot.arm === arm);
      const started = history.filter(run => run.inferenceStarted);
      const successes = started.filter(run => run.success).length;
      const finalStarted = group.filter(run => run.inferenceStarted);
      const finalSuccesses = finalStarted.filter(run => run.success).length;
      const spent = started;
      const costs = spent.map(run => metrics(run, pricing).observedApiEquivalent);
      return { arm, planned, attempted: group.length, attempts: history.length, started: started.length, successes,
        finalStarted: finalStarted.length, finalSuccesses,
        retries: history.length - group.length,
        failedAttempts: started.filter(run => !run.success).length,
        measured: started.filter(run => run.measured).length,
        correctnessFailed: started.filter(run => run.status === "failed").length,
        incomplete: started.filter(run => !["completed", "failed"].includes(run.status)).length,
        successRate: started.length ? successes / started.length : null,
        failureRate: started.length ? (started.length - successes) / started.length : null,
        retryRate: history.length ? (history.length - group.length) / history.length : null,
        costPerSuccessfulTask: finalSuccesses && costs.length && costs.every(value => value !== null)
          ? costs.reduce<number>((sum, value) => sum + (value ?? 0), 0) / finalSuccesses : null,
        distributions: Object.fromEntries(fields.map(field => [field, distribution(samples(finalStarted, pricing, field))])),
      };
    });
    const pairs = runs.filter(run => run.slot.arm === "A").flatMap(a => {
      const b = runs.find(candidate => candidate.slot.arm === "B" && candidate.slot.task === a.slot.task && candidate.slot.pair === a.slot.pair);
      if (!a.measured || !b?.measured || !a.fixtureHash || a.fixtureHash !== b.fixtureHash) return [];
      const before = metrics(a, pricing);
      const after = metrics(b, pricing);
      const percent = Object.fromEntries(fields.map(field => [field,
        before[field] !== null && before[field]! > 0 && after[field] !== null ? 100 * (after[field]! / before[field]! - 1) : null]));
      return [{ task: a.slot.task, pair: a.slot.pair, a: a.slot.id, b: b.slot.id, bothSuccessful: a.success && b.success, percent,
        cacheHitPercentagePoints: before.cacheHitFraction !== null && after.cacheHitFraction !== null
          ? 100 * (after.cacheHitFraction - before.cacheHitFraction) : null }];
    });
    const differencesFor = (matched: typeof pairs) => Object.fromEntries(fields.map(field => [field, describe(matched.flatMap(pair =>
      pair.percent[field] === null ? [] : [pair.percent[field]]))]));
    const successfulPairs = pairs.filter(pair => pair.bothSuccessful);
    const differences = differencesFor(pairs);
    return { label, groups, pairs, successfulPairs, successfulDifferences: differencesFor(successfulPairs), differences,
      successfulCacheHitPercentagePoints: describe(successfulPairs.flatMap(pair => pair.cacheHitPercentagePoints === null ? [] : [pair.cacheHitPercentagePoints])), cacheHitPercentagePoints: describe(pairs.flatMap(pair =>
      pair.cacheHitPercentagePoints === null ? [] : [pair.cacheHitPercentagePoints])) };
  });
  return result;
}
