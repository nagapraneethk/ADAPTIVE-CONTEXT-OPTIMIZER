import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, lstatSync, renameSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { repo } from "./config";
import { sha256 } from "../live-runner";
import { evidencePath, json, loadCohort, type Manifest } from "./records";
import { statistics } from "./statistics";
import type { Cohort } from "./tasks";

const fmt = (value: number | null | undefined, places = 2) => typeof value === "number" ? value.toFixed(places) : "unavailable";
export const title = "Real-world benchmark: Codex vs Codex + ACO v1.0.0";

export function report(root: string, cohort: Cohort, manifest: Manifest, readme = false) {
  const rows = loadCohort(root, cohort, manifest.fingerprint);
  const stats = statistics(rows, manifest.config.pricing);
  const [overall] = stats;
  const directory = join(root, "reports", cohort);
  mkdirSync(join(directory, "evidence"), { recursive: true, mode: 0o700 });
  copyFileSync(join(import.meta.dir, "METHOD.md"), join(directory, "METHOD.md"));
  const all = rows.flatMap(row => row.attempts);
  const evidence = (id: string, attempt: number) => `evidence/${id}.${attempt}.jsonl`;
  for (const row of all) {
    const raw = evidencePath(root, row.slot, row.attempt);
    if (existsSync(raw)) copyFileSync(raw, join(directory, evidence(row.slot.id, row.attempt)));
  }
  const measuredLivePairs = overall.pairs.length;
  const successfulLivePairs = overall.successfulPairs.length;
  const readmeEligible = cohort === "full" && rows.length === 80 && successfulLivePairs === 40 &&
    rows.every(row => { const run = row.attempts.at(-1); return run?.measured && run.success && run.status === "completed"; });
  const summary = { ...manifest, cohort, measuredLivePairs, successfulLivePairs, readmeEligible, rows, statistics: stats };
  json(join(directory, "summary.json"), summary);
  const paired = overall.successfulDifferences;
  const lines = [
    `## ${title}`, "",
    `Cohort: **${cohort}**. Planned runs: **${rows.length}**. Recorded attempts: **${all.length}**. Verified matched pairs: **${measuredLivePairs}**. Both arms successful: **${successfulLivePairs}**.`,
    "",
    `Native Codex ${manifest.codexVersion}, ${manifest.model} at ${manifest.effort} effort, and Bun ${manifest.bunVersion}. Both arms use identical network-free Docker external workers with a native host controller (not the default local Codex sandbox). The treatment uses the released skill and four default MCP tools via a private loopback transport. [Methodology](METHOD.md) · [Machine-readable summary](summary.json).`,
    "",
  ];
  if (successfulLivePairs) {
    lines.push("### Quality-matched performance (both arms passed)", "");
    lines.push("| Metric | A median | B median | Paired median B vs A |",
      "|---|---:|---:|---:|");
    const pairIDs = new Set(overall.successfulPairs.flatMap(pair => [pair.a, pair.b]));
    const [matched] = statistics(rows.map(row => ({ ...row, attempts: pairIDs.has(row.slot.id) ? row.attempts : [] })),
      manifest.config.pricing);
    const [a, b] = matched.groups;
    for (const [field, label, places] of [
      ["inputTokens", "Input tokens", 0], ["cachedInputTokens", "Cached input tokens", 0],
      ["uncachedInputTokens", "Uncached input tokens", 0], ["outputTokens", "Output tokens", 0],
      ["totalTokens", "Total tokens", 0], ["wallMs", "End-to-end wall time (ms)", 0], ["codexMs", "Codex session (ms)", 0],
      ["observedApiEquivalent", "Observed API-equivalent cost (USD)", 6],
      ["cacheNormalizedApiEquivalent", "Cache-normalized API-equivalent cost (USD)", 6],
    ] as const) {
      // Use the same paired cohort in each comparison column.
      const diff = paired[field]?.median;
      lines.push(`| ${label} | ${fmt(a.distributions[field].median, places)} | ${fmt(b.distributions[field].median, places)} | ${diff == null ? "unavailable" : fmt(diff) + "%"} |`);
    }
    lines.push("", `Paired cache-hit change (median): ${fmt(overall.successfulCacheHitPercentagePoints?.median)} percentage points.`, "");
  } else lines.push("Quality-matched live measurements are unavailable.", "");
  lines.push("### All measured pairs (including correctness failures)", "",
    "| Metric | Paired median B vs A |", "|---|---:|",
    ...(["totalTokens", "wallMs", "observedApiEquivalent", "cacheNormalizedApiEquivalent"] as const).map(field =>
      `| ${field} | ${overall.differences[field]?.median == null ? "unavailable" : fmt(overall.differences[field]?.median) + "%"} |`), "",
    "### Attempt outcomes (including retries)", "",
    "| Arm | Recorded attempts | Inference started | Passed | Nonpassing | Correctness failed | Incomplete | Retries (including setup) | Nonpassing rate | Retry rate | Final passed slots |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ...overall.groups.map(g => `| ${g.arm} | ${g.attempts} | ${g.started} | ${g.successes} | ${g.failedAttempts} | ${g.correctnessFailed} | ${g.incomplete} | ${g.retries} | ${g.failureRate == null ? "unavailable" : fmt(100 * g.failureRate) + "%"} | ${g.retryRate == null ? "unavailable" : fmt(100 * g.retryRate) + "%"} | ${g.finalSuccesses}/${g.planned} |`), "");
  lines.push(
    "| Task | A successes / started | B successes / started | Both-success pairs / verified pairs | Total tokens (both passed) | Wall time (both passed) | API-equivalent cost (both passed) |",
    "|---|---:|---:|---:|---:|---:|---:|",
    ...stats.filter(row => row.groups[0].planned > 0).map(row => {
      const [a, b] = row.groups;
      const change = (delta: number | null | undefined) => delta == null ? "unavailable" : fmt(delta) + "%";
      return `| ${row.label} | ${a.successes}/${a.started} | ${b.successes}/${b.started} | ${row.successfulPairs.length}/${row.pairs.length} | ${change(row.successfulDifferences.totalTokens?.median)} | ${change(row.successfulDifferences.wallMs?.median)} | ${change(row.successfulDifferences.observedApiEquivalent?.median)} |`;
    }), "",
    `Cost per successful task (USD API-equivalent): A ${fmt(overall.groups[0].costPerSuccessfulTask, 6)}, B ${fmt(overall.groups[1].costPerSuccessfulTask, 6)}.`,
    manifest.config.pricing ? `Pricing: ${manifest.config.pricing.model}, USD, effective ${manifest.config.pricing.effectiveDate}. [Rate source](${manifest.config.pricing.source}).`
      : "Pricing unavailable. Supply a dated rate card for the pinned model to calculate API-equivalent costs.",
    "API-equivalent costs are estimates from token usage. Subscription charges are outside this measurement.", "",
    "### Run evidence", "",
    "| Slot | Attempt | Execution | Measured | Correctness | Evidence |",
    "|---|---:|---|---|---|---|",
    ...rows.flatMap(row => row.attempts.length
      ? row.attempts.map(run => `| ${run.slot.id} | ${run.attempt} | ${run.status}${run.reason ? " (" + run.reason + ")" : ""} | ${run.measured ? "yes" : "unavailable"} | ${run.success ? "pass" : run.status === "failed" ? "fail" : "unavailable"} | ${existsSync(evidencePath(root, run.slot, run.attempt)) ? "[sanitized JSONL](" + evidence(run.slot.id, run.attempt) + ")" : "unavailable"} |`)
      : [`| ${row.slot.id} | · | unstarted | unavailable | unavailable | unavailable |`]), "",
    "The JSON summary includes means, medians, p95, ranges, cache use, per-pair differences, outlier flags, and failures. These are descriptive within-cohort observations on small HTTP utility repositories and commissioned tasks. Provider cache state, order effects, missing telemetry, and the small samples limit causal and general performance claims.",
    "",
  );
  writeFileSync(join(directory, "comparison.md"), lines.join("\n"), { mode: 0o600 });
  if (readme) {
    if (!readmeEligible) throw Error("README measurements require the full 80-run cohort and 40 verified live pairs with both arms successful");
    writeFileSync(join(directory, "README-section.md"), lines.map(line =>
      line.replace("(METHOD.md)", "(benchmarks/real-world/METHOD.md)")
        .replace(/\((summary\.json|evidence\/[^)]+)\)/g, "(benchmarks/real-world/results/" + cohort + "/$1)")).join("\n"), { mode: 0o600 });
  }
  return summary;
}


// Publish only the verified, sanitized full-cohort report; private state is never copied.
export function publishReadme(root: string, summary: ReturnType<typeof report>, checkout = repo) {
  if (!summary.readmeEligible || summary.cohort !== "full" || summary.successfulLivePairs !== 40)
    throw Error("Cannot publish incomplete benchmark results");
  const source = join(root, "reports/full");
  const target = join(checkout, "benchmarks/real-world/results/full");
  const paths = ["summary.json", "comparison.md", "METHOD.md", ...summary.rows.flatMap(row =>
    row.attempts.map(run => "evidence/" + run.slot.id + "." + run.attempt + ".jsonl"))];
  const readme = join(checkout, "README.md");
  const current = readFileSync(readme, "utf8");
  const heading = "## " + title;
  if (current.split(heading).length !== 2) throw Error("README benchmark heading is missing or ambiguous");
  const start = current.indexOf(heading);
  const end = current.indexOf("\n## ", start + heading.length);
  const section = readFileSync(join(source, "README-section.md"), "utf8");
  const compact = section.split("### Run evidence")[0].trimEnd() +
    "\n\n[Full comparison and per-attempt evidence](benchmarks/real-world/results/full/comparison.md). " +
    "These are descriptive observations from eight pinned, small repository workloads using the external Docker worker methodology. " +
    "They are not guaranteed savings for other projects.\n\n";
  // Refuse conflicting existing evidence, unsafe sources, or unverified JSONL before changing README.
  for (const path of paths) {
    const from = join(source, path);
    const info = lstatSync(from);
    if (!info.isFile() || info.nlink !== 1) throw Error("Unsafe publication source");
    if (path.startsWith("evidence/")) {
      const run = summary.rows.flatMap(row => row.attempts).find(run => path === "evidence/" + run.slot.id + "." + run.attempt + ".jsonl");
      if (!run || sha256(readFileSync(from)) !== run.evidenceHash) throw Error("Publication evidence hash mismatch");
    }
    const to = join(target, path);
    if (existsSync(to) && (!lstatSync(to).isFile() || !readFileSync(from).equals(readFileSync(to))))
      throw Error("Existing publication evidence differs");
  }
  mkdirSync(join(target, "evidence"), { recursive: true });
  for (const path of paths) if (!existsSync(join(target, path))) copyFileSync(join(source, path), join(target, path));
  const temporary = readme + "." + randomUUID() + ".tmp";
  writeFileSync(temporary, current.slice(0, start) + compact + (end < 0 ? "" : current.slice(end + 1)), { flag: "wx", mode: 0o644 });
  renameSync(temporary, readme);
}
