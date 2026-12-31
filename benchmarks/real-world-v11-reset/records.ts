import {
  existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync,
  renameSync, rmSync, writeFileSync,
} from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { sha256 } from "../live-runner";
import { acoRelease,candidateRelease } from "./aco";
import { bunVersion, codexVersion, effort, release, type Options } from "./config";
import { initialResult, type Result } from "./execution";
import { activeArm,plan, tasks, type Cohort, type Slot } from "./tasks";
import { validReset } from "./handoff";
import { Usage } from "./usage";
import { snapshot } from "./workspace";

export function json(path: string, value: unknown) {
  const temporary = path + "." + randomUUID() + ".tmp";
  writeFileSync(temporary, JSON.stringify(value, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  renameSync(temporary, path);
}
export const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
export function rootDirectory(output: string) {
  mkdirSync(output, { recursive: true, mode: 0o700 });
  const info = lstatSync(output);
  if (!info.isDirectory() || info.uid !== process.getuid?.() || info.mode & 0o077)
    throw Error("Output must be a private, owned directory");
  const root = realpathSync(output);
  const git = Bun.spawnSync(["git", "-C", root, "rev-parse", "--is-inside-work-tree"], {
    env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
    stdout: "ignore", stderr: "ignore",
  });
  if (git.exitCode === 0) throw Error("Benchmark outputs must be outside Git worktrees");
  return root;
}

type LockOwner = { pid: number; host: string };
export function lock(root: string, recover: boolean) {
  const path = join(root, ".lock");
  const owner = join(path, "owner.json");
  try { mkdirSync(path, { mode: 0o700 }); }
  catch (error: any) {
    if (error.code !== "EEXIST" || !recover || !existsSync(owner)) throw Error("Output directory is locked");
    const recovery = join(root, ".lock-recovery");
    mkdirSync(recovery, { mode: 0o700 });
    try {
      const previous: LockOwner = read(owner);
      if (previous.host !== hostname() || !Number.isSafeInteger(previous.pid) || previous.pid < 2)
        throw Error("Lock owner cannot be verified locally");
      try { process.kill(previous.pid, 0); throw Error("Lock owner is still running"); }
      catch (failure: any) { if (failure.code !== "ESRCH") throw failure; }
      const stale = join(root, ".lock-stale-" + randomUUID());
      renameSync(path, stale);
      try { mkdirSync(path, { mode: 0o700 }); }
      finally { rmSync(stale, { recursive: true, force: true }); }
    } finally { rmSync(recovery, { recursive: true, force: true }); }
  }
  json(owner, { pid: process.pid, host: hostname() });
  return () => rmSync(path, { recursive: true, force: true });
}

export function manifest(config: Options, imageID: string, versions: string) {
  const code: Record<string, string> = {};
  const base = import.meta.dir;
  for (const directory of ["", "fixtures"]) {
    for (const file of readdirSync(join(base, directory)).sort()) {
      if (!/\.(ts|json)$/.test(file)) continue;
      const label = join(directory, file);
      code[label] = sha256(readFileSync(join(base, label)));
    }
  }
  for (const file of ["metrics.ts", "live-runner.ts"]) code["shared/" + file] = sha256(readFileSync(join(base, "..", file)));
  const { model, image, pricing, runMs, gradeMs, maxTokens, maxTools, authMode } = config;
  if (pricing && pricing.model !== model) throw Error("Pricing model differs from benchmark model");
  const upstream = [...new Set(tasks.map(task => task.source))].map(name => {
    const { source, commit, tree, version, license, runtimeDependencies } = snapshot(name);
    return { name, source, commit, tree, version, license, runtimeDependencies };
  });
  const metadata = { schema: 1, release, model, effort, bunVersion, codexVersion, imageID, versions,
    host: { platform: process.platform, arch: process.arch }, primary: "three-arm-adaptive-v1.1-phase-reset-exploratory", execution: "native-controller-docker-external-worker-http-mcp",
    config: { model, image, pricing, runMs, gradeMs, maxTokens, maxTools, authMode },
    sources: code, upstream, aco: acoRelease().digest,candidate: candidateRelease().digest,historicalBaseline:sha256(readFileSync(join(base,"../../v1.1/frozen-baseline.json"))) };
  return { ...metadata, fingerprint: sha256(JSON.stringify(metadata)) };
}
export type Manifest = ReturnType<typeof manifest>;

export function register(root: string, next: Manifest) {
  const path = join(root, "manifest.json");
  if (!existsSync(path)) json(path, next);
  else if (JSON.stringify(read(path)) !== JSON.stringify(next))
    throw Error("Incompatible experiment fingerprint. Use a separate output directory.");
}

type Running = { name: string; inferenceStarted: boolean };
export const evidencePath = (root: string, slot: Slot, attempt: number) =>
  join(root, "runs", slot.id, String(attempt), "codex.sanitized.jsonl");

export function verifiesMeasurement(result: Result, evidence: string) {
  const records = evidence.trim().split("\n").map(line => JSON.parse(line));
  const started = records[0];
  if (!result.inferenceStarted || !result.isolation?.effectiveSettings || !result.trace ||
      started?.event !== "attempt" || started.scope !== "live" || started.slot !== result.slot.id ||
      started.fingerprint !== result.fingerprint || started.attempt !== result.attempt) return false;
  const task=tasks.find(t=>t.id===result.slot.task);
  if(!task)return false;
  const resets=result.slot.arm==="C"&&task.compactBefore!==undefined;
  if(resets?result.contextReset!==true||!validReset(records,task.compactBefore!,task.stages.length)||result.trace.observedCompactions!==0:records.some(r=>r.event==="contextReset"))return false;
  const observed = new Usage();
  const convert = (v: any) => ({ inputTokens: v?.input, cachedInputTokens: v?.cached, outputTokens: v?.output, totalTokens: v?.total });
  for (const row of records) {
    if (!row || typeof row.event !== "string" || ["malformed", "unattributed", "rpcError", "error"].includes(row.event)) return false;
    if(row.event==="contextReset"&&!observed.beginSegment())return false;
    if (row.event === "thread/tokenUsage/updated") {
      const last = row.last === null && Number.isSafeInteger(row.contextEstimateTokens) && row.contextEstimateTokens > 0
        ? { inputTokens: 0, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 0,
            reasoningOutputTokens: 0, totalTokens: row.contextEstimateTokens }
        : convert(row.last);
      observed.accept(row.turn, { total: convert(row.total), last });
    }
    if (row.event === "turn/completed") {
      if (row.status !== "completed" || typeof row.turn !== "string" || !row.turn) return false;
      observed.complete(row.turn);
    }
  }
  const reading = observed.result(task.stages.length + (!resets&&task.compactBefore !== undefined ? 1 : 0));
  const tools = new Set(records.filter(row => row.event === "item/completed" && row.kind === "mcpToolCall" && row.ok).map(row => row.tool));
  const isolation = records.find(row => row.event === "isolation");
  const commands = records.filter(row => row.event === "item/completed" && row.kind === "commandExecution" &&
    row.status === "completed" && row.exitCode === 0).length;
  const boundStages = records.filter(row => row.event === "workerBinding" && row.verified === true).map(row => row.stage);
  return isolation?.externalWorker === true && isolation.localCommandBlocked === true &&
    isolation.privateReadDenied === true && isolation.externalNetworkDenied === true &&
    commands > 0 && commands === result.trace.successfulCommands &&
    JSON.stringify(boundStages) === JSON.stringify(task.stages.map((_, i) => i)) &&
    reading.valid && JSON.stringify(reading) === JSON.stringify(result.tokens) &&
    (activeArm(task,result.slot.arm)==="A"?tools.size===0 && isolation.mcpTools?.length===0:
      result.slot.arm==="B"?["remember","checkpoint","retrieve"].every(tool=>tools.has(tool)):
      JSON.stringify(isolation.mcpTools)===JSON.stringify(["memory"])&&[...tools].every(t=>t==="memory"));
}

export function attempts(root: string, slot: Slot, fingerprint: string) {
  const slotRoot = join(root, "runs", slot.id);
  if (!existsSync(slotRoot)) return [];
  return readdirSync(slotRoot).filter(name => /^[1-9]\d*$/.test(name)).map(Number).sort((a, b) => a - b).map(attempt => {
    const directory = join(slotRoot, String(attempt));
    const outcome = join(directory, "result.json");
    const pending = join(directory, "running.json");
    const evidence = evidencePath(root, slot, attempt);
    if (existsSync(outcome)) {
      const result: Result = read(outcome);
      const bytes = existsSync(evidence) ? readFileSync(evidence, "utf8") : null;
      if (result.fingerprint !== fingerprint || JSON.stringify(result.slot) !== JSON.stringify(slot) ||
          result.attempt !== attempt || !["completed", "failed", "incomplete", "quota"].includes(result.status) ||
          bytes === null || result.evidenceHash !== sha256(bytes) || (result.measured && !verifiesMeasurement(result, bytes)))
        throw Error("Retained result or evidence failed verification");
      return { directory, result, pending: null };
    }
    const running: Running | null = existsSync(pending) ? read(pending) : null;
    const result = initialResult(slot, fingerprint, attempt);
    result.reason = "interrupted"; // A pending attempt was recovered, not freshly started.
    result.inferenceStarted = running?.inferenceStarted === true;
    return { directory, result, pending: running };
  });
}

export function newAttempt(root: string, slot: Slot, fingerprint: string, attempt: number, name: string) {
  const slotRoot = join(root, "runs", slot.id);
  mkdirSync(slotRoot, { recursive: true, mode: 0o700 });
  const directory = join(slotRoot, String(attempt));
  mkdirSync(directory, { mode: 0o700 });
  const pending = join(directory, "running.json");
  const start = (inferenceStarted: boolean) => json(pending, { name, inferenceStarted });
  start(false);
  return { directory, result: initialResult(slot, fingerprint, attempt),
    markInference: () => start(true) };
}
export function finalize(directory: string, result: Result) {
  const evidence = join(directory, "codex.sanitized.jsonl");
  if (!existsSync(evidence)) writeFileSync(evidence, "", { flag: "wx", mode: 0o600 });
  result.evidenceHash = sha256(readFileSync(evidence));
  json(join(directory, "result.json"), result);
}

export function loadCohort(root: string, cohort: Cohort, fingerprint: string) {
  return plan(cohort).map(slot => ({ slot, attempts: attempts(root, slot, fingerprint).map(entry => entry.result) }));
}
export type CohortResults = ReturnType<typeof loadCohort>;
