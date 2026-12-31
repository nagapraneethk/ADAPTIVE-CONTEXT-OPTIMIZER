// Supplemental analysis. Deliberately does not modify the execution fingerprint or retained receipts.
import { readFileSync } from "node:fs";
import type { Result } from "../execution";
import { Usage } from "../usage";
import { tasks } from "../tasks";
import { attempts, evidencePath, verifiesMeasurement, type Manifest } from "../records";
import { plan, type Cohort } from "../tasks";
import { sha256 } from "../../live-runner";
import { cost } from "../pricing";
import { describe } from "../../metrics";

export type Coverage = "full" | "unmetered-compaction" | "invalid";
const convert = (v: any) => ({ inputTokens: v?.input, cachedInputTokens: v?.cached, outputTokens: v?.output, totalTokens: v?.total });

export function qualify(run: Result, evidence: string): Coverage {
  if (run.status !== "completed" || !run.success || !run.inferenceStarted || !run.grade?.passed ||
    !run.fixtureHash || !run.trace || run.trace.providerErrors || run.trace.unexpected || run.trace.unfinishedTools ||
    !run.isolation?.externalWorker || !run.isolation.localCommandBlocked ||
    !run.isolation.privateReadDenied || !run.isolation.externalNetworkDenied ||
    !Number.isFinite(run.wallMs) || run.wallMs! <= 0 ||
    sha256(evidence) !== run.evidenceHash) return "invalid";
  if (run.measured) return verifiesMeasurement(run, evidence) ? "full" : "invalid";
  const task = tasks.find(t => t.id === run.slot.task);
  if (!task || task.compactBefore === undefined || run.reason !== "usage-incomplete" ||
    run.recovery !== true || run.trace.observedCompactions !== 1 || run.tokens.malformed ||
    run.tokens.missingTurns !== 1 || run.tokens.valid || !run.tokens.observed || !run.trace.successfulCommands) return "invalid";
  try {
    const rows = evidence.trim().split("\n").map(line => JSON.parse(line));
    const header = rows[0];
    if (header?.event !== "attempt" || header.scope !== "live" || header.fingerprint !== run.fingerprint ||
      header.slot !== run.slot.id || header.attempt !== run.attempt) return "invalid";
    if (rows.some(r => !r || typeof r.event !== "string" || ["malformed", "unattributed", "rpcError", "error"].includes(r.event))) return "invalid";
    const expected = task.stages.flatMap((_, stage) => [
      ...(stage === task.compactBefore ? [{ action: "compact", stage }] : []), { action: "turn", stage }
    ]);
    const schedule = rows.filter(r => r.event === "schedule");
    if (JSON.stringify(schedule.map(r => ({ action: r.action, stage: r.stage }))) !== JSON.stringify(expected)) return "invalid";
    const starts = rows.filter(r => r.event === "turn/started");
    const ends = rows.filter(r => r.event === "turn/completed");
    if (starts.length !== expected.length || ends.length !== expected.length ||
      new Set(starts.map(r => r.turn)).size !== starts.length ||
      starts.some((r,i) => typeof r.turn !== "string" || !r.turn || ends[i].turn !== r.turn || ends[i].status !== "completed")) return "invalid";
    const compact = starts[expected.findIndex(r => r.action === "compact")].turn;
    for (let i = 0; i < schedule.length; i++)
      if (!(rows.indexOf(schedule[i]) < rows.indexOf(starts[i]) && rows.indexOf(starts[i]) < rows.indexOf(ends[i]) &&
        (i + 1 === schedule.length || rows.indexOf(ends[i]) < rows.indexOf(schedule[i+1])))) return "invalid";
    const compactStarts = rows.filter(r => r.event === "item/started" && r.kind === "contextCompaction");
    const compactEnds = rows.filter(r => r.event === "item/completed" && r.kind === "contextCompaction");
    if (compactStarts.length !== 1 || compactEnds.length !== 1 || compactStarts[0].turn !== compact ||
      compactEnds[0].turn !== compact || compactStarts[0].item !== compactEnds[0].item ||
      rows.indexOf(compactStarts[0]) >= rows.indexOf(compactEnds[0]) ||
      rows.indexOf(compactStarts[0]) < rows.indexOf(starts[expected.findIndex(r=>r.action==="compact")]) ||
      rows.indexOf(compactEnds[0]) > rows.indexOf(ends[expected.findIndex(r=>r.action==="compact")])) return "invalid";
    const usage = new Usage();
    let compactEstimate = false;
    for (const row of rows) {
      if (row.event === "thread/tokenUsage/updated") {
        if (!starts.some(r => r.turn === row.turn)) return "invalid";
        const estimate = row.last === null && Number.isSafeInteger(row.contextEstimateTokens) && row.contextEstimateTokens > 0;
        if (row.turn === compact && estimate) compactEstimate = true;
        const last = estimate ? { inputTokens: 0, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 0,
          reasoningOutputTokens: 0, totalTokens: row.contextEstimateTokens } : convert(row.last);
        usage.accept(row.turn, { total: convert(row.total), last });
      }
      if (row.event === "turn/completed") usage.complete(row.turn);
    }
    const replay = usage.result(expected.length);
    if (!compactEstimate || usage.missing.size !== 1 || !usage.missing.has(compact) || usage.malformed ||
      JSON.stringify(replay) !== JSON.stringify(run.tokens)) return "invalid";
    const isolation = rows.find(r => r.event === "isolation");
    const bound = rows.filter(r => r.event === "workerBinding" && r.verified === true).map(r => r.stage);
    const commands = rows.filter(r => r.event === "item/completed" && r.kind === "commandExecution" && r.status === "completed" && r.exitCode === 0).length;
    const tools = new Set(rows.filter(r => r.event === "item/completed" && r.kind === "mcpToolCall" && r.ok).map(r => r.tool));
    if (!isolation?.externalWorker || !isolation.localCommandBlocked || !isolation.privateReadDenied || !isolation.externalNetworkDenied ||
      commands !== run.trace.successfulCommands || JSON.stringify(bound) !== JSON.stringify(task.stages.map((_,i)=>i)) ||
      !rows.some(r => r.event === "continuity" && r.recovered === true) ||
      (run.slot.arm === "A" ? tools.size !== 0 : !["remember","checkpoint","retrieve"].every(t=>tools.has(t)))) return "invalid";
    return "unmetered-compaction";
  } catch { return "invalid"; }
}

export function analyze(root: string, cohort: Cohort, manifest: Manifest) {
  const rows = plan(cohort).map(slot => {
    const history = attempts(root, slot, manifest.fingerprint);
    const latest = history.at(-1);
    const coverage: Coverage = latest && latest.result.status !== "incomplete"
      ? qualify(latest.result, readFileSync(evidencePath(root, slot, latest.result.attempt), "utf8")) : "invalid";
    return { slot, attempts: history.map(h=>h.result), coverage };
  });
  const pairs = rows.filter(r=>r.slot.arm==="A").flatMap(a=>{
    const b=rows.find(r=>r.slot.arm==="B" && r.slot.task===a.slot.task && r.slot.pair===a.slot.pair);
    const ar=a.attempts.at(-1),br=b?.attempts.at(-1);
    if (!b || !ar || !br || a.coverage==="invalid" || b.coverage==="invalid" || ar.fixtureHash!==br.fixtureHash) return [];
    const kind = a.coverage === b.coverage ? a.coverage : "mixed";
    const metrics = (r:Result) => {
      const t=r.tokens.observed!;
      const c=cost(t,manifest.config.pricing);
      return { input:t.input,cached:t.cached,uncached:t.input-t.cached,output:t.output,total:t.total,cost:c.observed,normalized:c.normalized,wallMs:r.wallMs! };
    };
    return [{task:a.slot.task,pair:a.slot.pair,kind,a:metrics(ar),b:metrics(br)}];
  });
  return { cohort, planned:rows.length, qualified:rows.filter(r=>r.coverage!=="invalid").length,
    full:rows.filter(r=>r.coverage==="full").length, unmeteredCompaction:rows.filter(r=>r.coverage==="unmetered-compaction").length,
    passed:rows.every(r=>r.coverage!=="invalid") && pairs.length===rows.length/2, rows,pairs };
}
type Pair = ReturnType<typeof analyze>["pairs"][number];
export function comparison(pairs: Pair[], fields: (keyof Pair["a"])[]) {
  return Object.fromEntries(fields.map(field=>{
    const a=pairs.flatMap(p=>p.a[field]===null?[]:[p.a[field]!]);
    const b=pairs.flatMap(p=>p.b[field]===null?[]:[p.b[field]!]);
    const change=pairs.flatMap(p=>p.a[field]!==null && p.a[field]!>0 && p.b[field]!==null?[100*(p.b[field]!/p.a[field]!-1)]:[]);
    return [field,{a:describe(a),b:describe(b),pairedPercent:describe(change)}];
  }));
}
