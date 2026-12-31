// Supplemental analysis. Deliberately does not modify the execution fingerprint or retained receipts.
import type { Result } from "./execution";
import { outputTokenLimit } from "./output-budget";
import { Usage } from "./usage";
import { activeArm,tasks } from "./tasks";
import { verifiesMeasurement } from "./records";
import { sha256 } from "../live-runner";

export type Coverage = "full" | "unmetered-compaction" | "invalid";
const convert = (v: any) => ({ inputTokens: v?.input, cachedInputTokens: v?.cached, outputTokens: v?.output, totalTokens: v?.total });

export function qualify(run: Result, evidence: string): Coverage {
  if (run.status !== "completed" || !run.success || !run.inferenceStarted || !run.grade?.passed ||
    !run.fixtureHash || !run.trace || run.trace.providerErrors || run.trace.unexpected || run.trace.unfinishedTools ||
    (run.slot.arm==="C"&&run.isolation?.outputTokenLimit!==outputTokenLimit) ||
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
    if ((run.slot.arm==="C"&&isolation?.outputTokenLimit!==outputTokenLimit)||!isolation?.externalWorker || !isolation.localCommandBlocked || !isolation.privateReadDenied || !isolation.externalNetworkDenied ||
      commands !== run.trace.successfulCommands || JSON.stringify(bound) !== JSON.stringify(task.stages.map((_,i)=>i)) ||
      !rows.some(r => r.event === "continuity" && r.recovered === true) ||
      (activeArm(task,run.slot.arm)==="A"?tools.size!==0 || isolation.mcpTools?.length!==0:run.slot.arm==="B"?!["remember","checkpoint","retrieve"].every(t=>tools.has(t)):JSON.stringify(isolation.mcpTools)!==JSON.stringify(["memory"])||[...tools].some(t=>t!=="memory"))) return "invalid";
    return "unmetered-compaction";
  } catch { return "invalid"; }
}

