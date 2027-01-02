import { closeSync, existsSync, openSync, readFileSync, rmSync, writeSync } from "node:fs";
import { join } from "node:path";
import {decideReset,checkpointInstruction,type ContextSample} from "../../v1.2/controller";
import { bootstrapFor, workerCapabilities } from "./bootstrap";
import { handoffPacket } from "./handoff";
import { finalReviewGuidance, queuedEffort, type StageReceipt } from "../../v1.2/batching";
import { sha256 } from "../live-runner";
import { Codex } from "./codex";
import { type Options } from "./config";
import { capture, containerArgs, containerName, dockerEnv, mount } from "./container";
import { probeAco, verifyIsolation } from "./preflight";
import { bound, copyTree, createStage, prepareController, startController, spawnController, turnOptions, verifyExternalIsolation, stopWorker } from "./external";
import { activeArm,handoff,initial,stageInstruction,prompt,delivery, type Task, type Slot } from "./tasks";
import { Trace } from "./trace";
import { verifyLiveEvidence } from "./evidence";
import { prepare, probeFile, probeInput, verify, type Observation } from "./verification";
import { inventory } from "./workspace";
import type { Check } from "./public-cases";

export type Outcome = "completed" | "failed" | "incomplete" | "quota";
export type Result = {
  slot: Slot; fingerprint: string; attempt: number; status: Outcome; reason: string | null;
  inferenceStarted: boolean; measured: boolean; success: boolean;
  wallMs: number | null; codexMs: number | null; gradeMs: number | null;
  tokens: ReturnType<Trace["usage"]["result"]>; trace: ReturnType<Trace["counts"]> | null;
  isolation: (Awaited<ReturnType<typeof verifyIsolation>> & { externalWorker?: boolean; localCommandBlocked?: boolean; acoRoundTrip?: boolean }) | null; recovery: boolean | null;
  grade: Awaited<ReturnType<typeof verify>> | null; contextReset?:boolean; resetCount?:number; evidenceHash: string; fixtureHash: string | null;
};

export async function isolatedCases(settings: Options, workspace: string, checks: Check[]) {
  const stage = createStage();
  const name = containerName();
  try {
    const work = join(stage, "work");
    copyTree(workspace, work);
    const result = await capture([...containerArgs(settings, name, "none"), ...mount(work, "/work", true),
      ...mount(probeFile, "/probe.ts", true), "--workdir", "/work",
      "--entrypoint", "/usr/bin/timeout", settings.image, "--signal=KILL", `${Math.ceil(settings.gradeMs / 1_000) + 10}s`,
      "/usr/local/bin/bun", "/probe.ts", "/work"],
      settings.gradeMs, dockerEnv(), probeInput(checks), name);
    if (result.status !== 0) return null;
    try { return JSON.parse(result.text) as Observation[]; } catch { return null; }
  } finally { await stopWorker(name); rmSync(stage, { recursive: true, force: true }); }
}

export function initialResult(slot: Slot, fingerprint: string, attempt: number): Result {
  return { slot, fingerprint, attempt, status: "incomplete", reason: null, inferenceStarted: false,
    measured: false, success: false, wallMs: null, codexMs: null, gradeMs: null,
    tokens: new Trace(slot.arm==="B"?"B":"A").usage.result(0), trace: null, isolation: null, recovery: null,
    grade: null, evidenceHash: sha256(""), fixtureHash: null };
}

// Fresh execution is not an interruption. Only recovered pending attempts or actual
// interruptions receive that reason; a completed preflight must preserve genuine errors.
export function settlePreflight(result: Result) {
  if (result.reason) return;
  if (result.inferenceStarted || !result.isolation?.externalWorker || !result.isolation.localCommandBlocked) {
    result.reason = "isolation:preflight-incomplete";
    return;
  }
  if (result.slot.arm !== "A" && result.isolation.skill && result.isolation.acoRoundTrip !== true) {
    result.reason = "isolation:aco-round-trip";
    return;
  }
  result.status = "completed";
}

export async function runSlot(settings: Options, slot: Slot, task: Task, directory: string, name: string,
  result: Result, aco: Record<string, Buffer>, markInference: () => void, live: boolean) {
  const startedAt = performance.now();
  const events = join(directory, "codex.sanitized.jsonl");
  const fd = openSync(events, "wx", 0o600);
  let stageReceipts:StageReceipt[]=[];
  const emit = (event: object) => {
    stageReceipts.push(event as StageReceipt);
    writeSync(fd, JSON.stringify(event) + "\n");
  };
  const arm=activeArm(task,slot.arm);
  const trace = new Trace(arm);
  emit({ event: "attempt", scope: live ? "live" : "preflight", fingerprint: result.fingerprint, slot: slot.id, attempt: result.attempt });
  const candidate=slot.arm==="C";
  const groups=delivery(task,slot.arm);
  const expected=groups.length;
  let resetCount=0,lastReset=0;
  let samples:ContextSample[]=[];
  let pending:ReturnType<typeof handoffPacket>|undefined;
  let client: Codex | undefined;
  let finished = false;
  let before: ReturnType<typeof prepare> | undefined;
  let staging: string | undefined;
  let skill: string | undefined;
  let bridge: ReturnType<typeof startController>;
  let phase = "setup";
  try {
    staging = createStage();
    before = prepare(join(staging, "work"), task);
    const paths = prepareController(settings, staging, name, arm, aco, live);
    result.fixtureHash = sha256(JSON.stringify(before));
    bridge = startController(settings, paths, arm,candidate);
    const child = spawnController(settings, paths, live, bridge);
    client = new Codex(child, trace, settings.runMs, emit, settings);
    const stop = () => client?.stop("interrupted");
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    try {
      await client.initialize();
      const external = await verifyExternalIsolation(client, settings, paths, arm, name,candidate);
      result.isolation = external.isolation;
      skill = external.skill;
      emit({ event: "isolation", ...result.isolation });
      if(!live&&candidate){
        const old=trace.thread;
        await verifyExternalIsolation(client,settings,paths,arm,name,candidate);
        if(!trace.thread||trace.thread===old)throw Error("isolation:thread-reset");
        result.contextReset=true;
        emit({event:"preflightReset",verified:true,previousThreadHash:sha256(old),newThreadHash:sha256(trace.thread)});
      }
      if (!live && arm !== "A") {
        const passed = await probeAco(client,arm);
        result.isolation.acoRoundTrip = passed;
        emit({ event: "acoRoundTrip", passed });
        if (!passed) throw Error("isolation:aco-round-trip");
      }
      const capabilities = candidate ? await workerCapabilities(name) : undefined;
      const bootstrap = capabilities ? bootstrapFor(task,capabilities) : undefined;
      if (bootstrap) emit({event:"startup",capabilities,hash:sha256(bootstrap),bytes:Buffer.byteLength(bootstrap)});
      if (live) {
        for (const stage of groups.keys()) {
          phase = "inference";
          let resetPrompt:string|undefined;
          if(pending){
            const packet=pending;pending=undefined;
            const old=trace.thread;
            if(!trace.usage.beginSegment())throw Error("invalid-telemetry");
            await verifyExternalIsolation(client,settings,paths,arm,name,candidate);
            if(!trace.thread||trace.thread===old)throw Error("isolation:thread-reset");
            result.contextReset=true;resetCount++;lastReset=stage;samples=[];
            emit({event:"contextReset",stage,completedStages:stage,verified:true,checkpointBytes:packet.checkpointBytes,
              checkpointHash:packet.checkpointHash,previousThreadHash:sha256(old),newThreadHash:sha256(trace.thread)});
            resetPrompt=packet.text;
          }
          const decision=candidate?decideReset(samples,groups.length-stage-1,stage-lastReset,resetCount):"native";
          const group=groups[stage];
          const reasoning=queuedEffort(candidate,group,task.stages.length,task.stages.slice(group.start,group.end),
            stageReceipts,!!resetPrompt||decision==="checkpoint");
          stageReceipts=[];
          emit({event:"policy",stage,decision});
          emit({event:"delivery",stage,start:groups[stage].start,end:groups[stage].end});
          const selectedSkill = stage === 0 ? skill : undefined;
          if (!result.inferenceStarted) {
            markInference(); // Persist before transmitting the initial model request.
            result.inferenceStarted = true;
          }
          const text = (resetPrompt??prompt(task, slot, stage))+(stage===0&&bootstrap?"\n"+bootstrap:"")+(decision==="checkpoint"?"\n"+checkpointInstruction:"");
          const reviewHash=text.includes(finalReviewGuidance)?sha256(finalReviewGuidance):null;
          if((reviewHash!==null)!==(candidate&&stage===groups.length-1))throw Error("invalid-telemetry");
          emit({ event: "schedule", action: "turn", stage, promptBytes: Buffer.byteLength(text), explicitSkill: !!selectedSkill, contractReviewHash:reviewHash, startupHash:stage===0&&bootstrap?sha256(bootstrap):null, reasoning });
          await client.execute(trace.thread, text, reasoning.effort, selectedSkill, turnOptions);
          const current = await client.request("thread/read", { threadId: trace.thread, includeTurns: false });
          if (!bound(current?.thread)) throw Error("isolation:worker-binding");
          emit({ event: "workerBinding", stage, verified: true });
          const latest=trace.lastUsage;
          if(latest)samples.push({input:latest.input,cached:latest.cached,output:latest.output});
          else samples=[];
          emit({event:"stageEvidence",stage,treeHash:sha256(JSON.stringify(inventory(paths.work))),context:latest,elapsedMs:performance.now()-startedAt});
          if(decision==="checkpoint"){
            try{
              if(!trace.finalAnswer.includes(handoff(task,slot.pair)))throw Error("handoff-unavailable");
              // Preserve completed user requirements, never hidden grading evidence or raw logs.
              const requirements=initial(task,slot)+"\n"+groups.slice(0,stage+1).map((_,i)=>stageInstruction(task,i,slot.arm)).join("\n");
              pending=handoffPacket(requirements,trace.finalAnswer,stage+1,prompt(task,slot,stage+1));
              emit({event:"checkpoint",stage,accepted:true,bytes:pending.checkpointBytes,hash:pending.checkpointHash});
            }catch{emit({event:"checkpoint",stage,accepted:false});}
          }
        }
        finished = true;
        {
          const last = trace.finalAnswer.trim().split(/\r?\n/).at(-1);
          const phrase = handoff(task, slot.pair);
          const project = paths.work;
          const persisted = Object.keys(inventory(project)).some(path =>
            !path.endsWith("/") && readFileSync(join(project, path)).includes(phrase));
          result.recovery = last === phrase && !persisted;
          emit({ event: "continuity", recovered: result.recovery });
        }
      }
    } finally {
      process.removeListener("SIGINT", stop);
      process.removeListener("SIGTERM", stop);
    }
  } catch (error) {
    finished = false;
    const message = error instanceof Error ? error.message : "";
    result.reason = /^(?:isolation:[a-z-]+|rpc:[a-zA-Z/]+|quota|timeout|provider-retry-budget|provider-error|provider-authentication|provider-model-unavailable|server-closed|malformed-telemetry|invalid-telemetry|unexpected-server-request|stream-failure|execution-budget|trace-budget|protocol-backlog|invalid-turn-id|turn-(?:failed|interrupted)|compaction-unobserved|handoff-unavailable|interrupted)$/.test(message)
      ? message : phase + "-error";
  } finally {
    try { await client?.close(); }
    finally {
      closeSync(fd);
      await bridge?.close();
      let stopped = false;
      try { await stopWorker(name); stopped = true; }
      catch { result.reason = "isolation:worker-cleanup"; finished = false; }
      if (staging && stopped) {
        try {
          const work = join(staging, "work");
          if (existsSync(work)) copyTree(work, join(directory, "work"));
        } catch { result.reason ??= "unsafe-worktree"; finished = false; }
        finally { rmSync(staging, { recursive: true, force: true }); }
      }
    }
    result.codexMs = performance.now() - startedAt;
  }
  if (live && before && result.inferenceStarted) {
    const gradeStart = performance.now();
    try { result.grade = await verify(join(directory, "work"), before, task, checks => isolatedCases(settings, join(directory, "work"), checks)); }
    catch { result.reason ??= "grading-error"; }
    result.gradeMs = performance.now() - gradeStart;
  }
  result.tokens = trace.usage.result(expected);
  if(live)result.resetCount=resetCount;
  result.trace = trace.counts();
  const acoVerified = slot.arm !== "B" || ["remember", "checkpoint", "retrieve"]
    .every(tool => result.trace!.successfulAcoTools.includes(tool));
  result.measured = live && finished && result.tokens.valid && !trace.malformed && !trace.unexpected &&
    result.trace.unfinishedTools === 0 && !trace.providerFailure && !trace.quotaExhausted && acoVerified &&
    result.trace.successfulCommands > 0;
  const gradeUnavailable = !result.grade || Object.values(result.grade.results).some(row => !row.valid);
  result.success = live && finished && result.recovery === true && result.grade?.passed === true;
  if (trace.quotaExhausted) { result.status = "quota"; result.reason = "quota"; }
  else if (!finished && trace.providerFailure) { result.reason = trace.providerFailure; }
  else if (live && finished && gradeUnavailable) { result.status = "incomplete"; result.reason ??= "grading-unavailable"; }
  else if (live && finished) {
    result.status = result.success ? "completed" : "failed";
    if (!result.reason && !result.measured) result.reason = !acoVerified ? "aco-use-unverified" :
      !result.trace.successfulCommands ? "worker-routing-unverified" : "usage-incomplete";
    if (!result.reason && !result.success) result.reason = "correctness-or-continuity";
  } else if (!live) { settlePreflight(result); }
  if (result.status === "incomplete" && !result.reason) result.reason = "interrupted";
  if (live) result.wallMs = performance.now() - startedAt;
  const evidence = readFileSync(events, "utf8");
  result.evidenceHash = sha256(evidence);
  // A completed run with retry notices is measured only if replay establishes
  // same-turn recovery and a strictly advancing provider usage counter.
  if(result.measured && !verifyLiveEvidence(result,evidence)){
    result.measured=false;
    result.reason=trace.providerErrors?"retry-telemetry-incomplete":"invalid-telemetry";
  }
  return result;
}
