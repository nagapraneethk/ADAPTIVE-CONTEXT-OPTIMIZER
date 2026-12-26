export type Rates = { input: number; cached: number; output: number };
export type Measurement = {
  strategy: string; elapsedMs: number; measured: boolean; complete: boolean; passed: boolean;
  inputTokens: number; cachedTokens: number; outputTokens: number;
};
export function ratesFromEnvironment(env = process.env): Rates | null {
  const names = ["ACO_INPUT_USD_PER_MTOK", "ACO_CACHED_USD_PER_MTOK", "ACO_OUTPUT_USD_PER_MTOK"] as const;
  const raw = names.map(name => env[name]);
  if (raw.every(value => value === undefined)) return null;
  if (raw.some(value => value === undefined || !value.trim())) throw new Error("Provide all three pricing rates");
  const [input, cached, output] = raw.map(Number);
  if (![input, cached, output].every(value => Number.isFinite(value) && value >= 0)) throw new Error("Invalid pricing rates");
  return { input, cached, output };
}
export function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
export function describe(values: number[]) {
  return values.length ? {
    mean: values.reduce((a, b) => a + b, 0) / values.length,
    median: median(values), min: Math.min(...values), max: Math.max(...values),
    p95: [...values].sort((a, b) => a - b)[Math.ceil(values.length * .95) - 1],
  } : null;
}
export function summarize(runs: Measurement[], rates: Rates | null) {
  return [...new Set(runs.map(run => run.strategy))].map(strategy => {
    const group = runs.filter(run => run.strategy === strategy);
    const valid = group.filter(run => run.measured && run.complete && Number.isFinite(run.elapsedMs) && run.elapsedMs >= 0 &&
      [run.inputTokens, run.cachedTokens, run.outputTokens].every(n => Number.isSafeInteger(n) && n >= 0) &&
      run.cachedTokens <= run.inputTokens);
    const count = (field: (run: Measurement) => number) => describe(valid.map(field));
    const center = median(valid.map(run => run.inputTokens));
    // Flag, never discard. A 20% deviation is a diagnostic threshold, not a statistical test.
    const unusual = center && valid.length >= 3 ? valid.flatMap(run =>
      Math.abs(run.inputTokens - center) / center > .2 ? [group.indexOf(run) + 1] : []) : [];
    return {
      strategy, attempted: group.length, measuredComplete: valid.length,
      passed: valid.filter(run => run.passed).length,
      input: count(run => run.inputTokens), cached: count(run => run.cachedTokens),
      uncached: count(run => run.inputTokens - run.cachedTokens), output: count(run => run.outputTokens),
      total: count(run => run.inputTokens + run.outputTokens), elapsedMs: count(run => run.elapsedMs),
      cacheFraction: describe(valid.filter(run => run.inputTokens > 0).map(run => run.cachedTokens / run.inputTokens)),
      estimatedCostUSD: rates ? count(run => ((run.inputTokens - run.cachedTokens) * rates.input + run.cachedTokens * rates.cached + run.outputTokens * rates.output) / 1e6) : null,
      unusualInputRuns: unusual,
    };
  });
}

// Correctness and performance are separate. A finite small sample is descriptive, not proof of equivalence.
export function compare(runs: Measurement[], baseline: string, candidate: string, rates: Rates | null) {
  const summaries = summarize(runs, rates);
  const before = summaries.find(s => s.strategy === baseline);
  const after = summaries.find(s => s.strategy === candidate);
  if (!before || !after || Math.min(before.attempted, after.attempted) < 3 ||
      before.attempted !== after.attempted || before.passed !== before.attempted || after.passed !== after.attempted)
    return { baseline, candidate, evaluated: false, reason: "requires at least three complete successful runs per strategy with equal counts", nonRegression: null };
  const fields = ["input", "uncached", "total", "elapsedMs", ...(rates ? ["estimatedCostUSD"] : [])] as const;
  const metrics = fields.map(field => {
    const a = before[field]?.median ?? 0, b = after[field]?.median ?? 0;
    // Latency is noisier than usage. Tolerances are explicit release-policy guardrails, not statistical claims.
    const tolerance = field === "elapsedMs" ? .20 : .05;
    return { field, before: a, after: b, changePercent: a > 0 ? (b / a - 1) * 100 : null,
      tolerancePercent: tolerance * 100, passed: b <= a * (1 + tolerance) };
  });
  return { baseline, candidate, evaluated: true, metrics, nonRegression: metrics.every(m => m.passed) };
}
