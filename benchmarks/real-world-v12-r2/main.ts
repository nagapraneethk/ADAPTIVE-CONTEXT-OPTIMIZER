// Fresh, interleaved A/C/D runs. Original v1.0.0 benchmark and its evidence are never modified.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname,join } from "node:path";
import { acoRelease,candidateRelease } from "./aco";
import { bunVersion,checkAuth,codexVersion,options,type Options } from "./config";
import { containerName,inspect } from "./container";
import { initialResult,isolatedCases,runSlot } from "./execution";
import { attempts,evidencePath,finalize,json,lock,manifest,newAttempt,rootDirectory,register,read,type Manifest } from "./records";
import {evidenceMetrics} from "./evidence";
import {gate} from "./gate";
import {decideReset,type ContextSample} from "../../v1.2/controller";
import { qualify } from "./qualify";
import { activeArm,plan,tasks,type Cohort,type Slot } from "./tasks";
import {createStage,stopWorker } from "./external";
import { gradeCases,groupsFor,prepare,verify,referenceFailures } from "./verification";
import { cost } from "./pricing";
import { describe } from "../metrics";
import {reference} from "./reference";
const bundleFor=(s:Slot)=>s.arm==="C"?candidateRelease().files:acoRelease().files;
const taskFor=(s:Slot)=>tasks.find(t=>t.id===s.task)!;
const isCohort=(s:string):s is Cohort=>["pilot","extended","full","long"].includes(s);
export function summary(root:string,m:Manifest,cohort:Cohort){
  const rows=plan(cohort).map(slot=>{
    const history=attempts(root,slot,m.fingerprint),last=history.at(-1)?.result;
    const coverage=last&&last.status==="completed"?qualify(last,readFileSync(evidencePath(root,slot,last.attempt),"utf8")):"invalid";
    return {slot,coverage,attempts:history.map(a=>a.result),evidence:coverage!=="invalid"&&last?evidenceMetrics(readFileSync(evidencePath(root,slot,last.attempt),"utf8")):null};
  });
  const groups=rows.filter(r=>r.slot.arm==="A").flatMap(a=>{
    const c=rows.find(r=>r.slot.arm==="C"&&r.slot.task===a.slot.task&&r.slot.pair===a.slot.pair);
    const d=rows.find(r=>r.slot.arm==="D"&&r.slot.task===a.slot.task&&r.slot.pair===a.slot.pair);
    if(!c||!d||[a,c,d].some(r=>r.coverage==="invalid"))return [];
    const [ar,cr,dr]=[a,c,d].map(r=>r.attempts.at(-1)!);
    if(ar.fixtureHash!==cr.fixtureHash||ar.fixtureHash!==dr.fixtureHash)return [];
    const kind=[a,c,d].every(r=>r.coverage==="full")?"full":[a,c,d].every(r=>r.coverage==="unmetered-compaction")?"partial":"mixed";
    const metrics=(r:typeof ar,e:NonNullable<typeof a.evidence>)=>({input:r.tokens.observed!.input,cached:r.tokens.observed!.cached,output:r.tokens.observed!.output,total:r.tokens.observed!.total,
      uncached:r.tokens.observed!.input-r.tokens.observed!.cached,cost:cost(r.tokens.observed!,m.config.pricing).observed,
      normalized:cost(r.tokens.observed!,m.config.pricing).normalized,wallMs:r.wallMs!,toolCalls:r.trace!.toolCalls,acoCalls:r.trace!.acoCalls,acoFailures:r.trace!.acoFailures,codingOperations:e.codingOperations,commands:e.commands,editOperations:e.editOperations,observedCommandOutputBytes:e.observedCommandOutputBytes,maxObservedContext:e.maxObservedContext,resetCount:e.resetCount,deliveryTurns:e.deliveryTurns,lowEffortTurns:e.lowEffortTurns,
      providerRetries:e.providerRetries,retryAffectedTurns:e.retryAffectedTurns,retryAffectedWallMs:e.retryAffectedWallMs,
      retryAffectedTotal:e.retryAffectedTokens.total,retryAffectedCost:cost(e.retryAffectedTokens,m.config.pricing).observed,
      retryAffectedNormalized:cost(e.retryAffectedTokens,m.config.pricing).normalized});
    return [{task:a.slot.task,pair:a.slot.pair,kind,coverage:{A:a.coverage,C:c.coverage,D:d.coverage},
      matchedStageStatesCD:c.evidence!.trees.filter((h,i)=>h===d.evidence!.trees[i]).length,
      A:metrics(ar,a.evidence!),C:metrics(cr,c.evidence!),D:metrics(dr,d.evidence!)}];
  });
  const stats=(matches:typeof groups,keys:(keyof typeof groups[number]["A"])[])=>Object.fromEntries(keys.map(k=>{
    const pct=(base:"A"|"D")=>describe(matches.flatMap(g=>g[base][k]!==null&&g[base][k]!>0&&g.C[k]!==null?[100*(g.C[k]!/g[base][k]!-1)]:[]));
    return [k,{A:describe(matches.flatMap(g=>g.A[k]===null?[]:[g.A[k]!])),C:describe(matches.flatMap(g=>g.C[k]===null?[]:[g.C[k]!])),D:describe(matches.flatMap(g=>g.D[k]===null?[]:[g.D[k]!])),vsA:pct("A"),vsD:pct("D")}];
  }));
  const full=groups.filter(g=>g.kind==="full"),partial=groups.filter(g=>g.kind==="partial"),mixed=groups.filter(g=>g.kind==="mixed");
  const keys=["input","cached","uncached","output","total","cost","normalized"] as const;
  const measured=stats(full,[...keys]),subtotals=stats(partial,[...keys]),mixedSubtotals=stats(mixed,[...keys]),performance=stats(groups,["wallMs","toolCalls","codingOperations","commands","editOperations","acoCalls","acoFailures","observedCommandOutputBytes","maxObservedContext","resetCount","deliveryTurns","lowEffortTurns","providerRetries","retryAffectedTurns","retryAffectedWallMs","retryAffectedTotal"]);
  const passed=rows.every(r=>r.coverage!=="invalid")&&groups.length===rows.length/3;
  const decision=gate(groups,rows,passed,cohort);
  return {schema:"aco-v12-r2-compact-workflow-v1",cohort,manifest:m,planned:rows.length,qualified:rows.filter(r=>r.coverage!=="invalid").length,
    attempts:rows.flatMap(r=>r.attempts).length,passed,exploratoryGate:decision.passed,releaseEligible:decision.releaseEligible,gate:decision,fullTriples:full.length,partialTriples:partial.length,mixedTriples:mixed.length,
    stats:{fullyMetered:measured,compactionSubtotals:subtotals,mixedCoverageObservedSubtotals:mixedSubtotals,allPerformance:performance},groups,rows,
    caveats:["API-equivalent estimates under the recorded rate card, not a subscription bill. Compaction coverage is conservatively excluded from fully metered comparisons. Recovered provider notices require same-turn completion and a later advancing usage counter; failed-request billing beyond observed counters cannot be verified. All elapsed time and observed tokens are retained. The gate additionally subtracts entire retry-affected baseline stages from baseline tokens, estimated costs and wall time as a conservative sensitivity check; candidate measurements are never reduced. A candidate with recovered retries remains observable but cannot pass the improvement gate because failed-request spend is unverifiable.",
    "A delivers each requirement separately. ACO v1.0.0 is historical evidence only and is not rerun. C/D receive identical coalesced groups of at most four queued requirements. D is the native batched control. C additionally uses a bounded verified startup environment and public source-path inventory, a 1024 native tool-result token limit, optional exact 2400-byte bounded reads, compact validation, adaptive resets, and a final contract-derived review within its existing last turn; review actions count toward measured usage and elapsed time. C uses low reasoning effort only on routine intermediate batches following clean tool receipts, medium on risky or uncertain transitions and all boundary turns. A/D retain medium throughout. This is an orchestration policy comparison, not a fixed-effort context-only ablation.",
    "R2 is a separate prompt-only experimental revision: compact workflow guidance and non-speculative editing; frozen v1.2 evidence is not pooled. No performance improvement is assumed.",
    "Scope is a prequeued backlog, not interactive requests separated by user approvals. C must also beat the batching-matched native control D. Workspace matches are diagnostics, not equal live histories. No synthetic tool-count padding.",
    "The download public contract explicitly covers representation metadata on 304 for GET and HEAD. Two new public cases, with distinct inputs, apply to every arm. Original held-out and regression cases remain unchanged; previous failed cohorts are retained and not pooled with this revision.",
    "100–200 operations means actual completed native commandExecution or fileChange items in normal Codex, not stages or MCP calls. Candidate may complete with fewer. No release claim from pilot or short tasks."]};

}
function terminalSummary(out:ReturnType<typeof summary>){
 return {...out,manifest:undefined,stats:undefined,rows:undefined,slots:out.rows.map(r=>{
   const last=r.attempts.at(-1);
   return {id:r.slot.id,coverage:r.coverage,status:last?.status??"not-started",reason:last?.reason??null,
     success:last?.success??false,attempts:r.attempts.length,codingOperations:r.evidence?.codingOperations??null,tokens:last?.tokens.observed??null,
     wallMs:last?.wallMs??null,providerRetries:last?.trace?.providerErrors??null};
 })};
}
async function preflight(s:Options,root:string,m:Manifest){
  // Real HTTP grader smoke on two reference implementations, separate from model workspaces.
  let referencesPassed=true;
  for(const task of tasks){
    const scratch=createStage(),work=join(scratch,"work");
    try{
      const before=prepare(work,task);
      for(const [file,code] of Object.entries(reference[task.id])){
        const target=join(work,file);mkdirSync(dirname(target),{recursive:true});writeFileSync(target,code,{flag:"wx"});
      }
      const failures:unknown[]=[];
      const grade=await verify(work,before,task,async checks=>{
        const observations=await isolatedCases(s,work,checks);
        const group=groupsFor(task).find(([,cases])=>cases===checks)?.[0];
        for(const failure of referenceFailures(checks,observations))failures.push({group,...failure});
        return observations;
      });
      console.log(JSON.stringify({preflight:"real-http-reference",task:task.id,grade,failures}));
      if(!grade.passed)referencesPassed=false;
    }finally{rmSync(scratch,{recursive:true,force:true});}
  }

  if(!referencesPassed)throw Error("Real HTTP grader preflight failed");
  const slots=plan("pilot");
  for(const slot of slots){
    const task=taskFor(slot),name=containerName(),dir=join(root,"preflight",name);
    mkdirSync(dir,{recursive:true,mode:0o700});
    const r=initialResult(slot,m.fingerprint,1);
    await runSlot(s,slot,task,dir,name,r,bundleFor(slot),()=>{},false);
    const regression=groupsFor(task)[2][1];
    const grader=gradeCases(regression,await isolatedCases(s,join(dir,"work"),regression).catch(()=>null));
    finalize(dir,r);
    console.log(JSON.stringify({arm:slot.arm,active:activeArm(task,slot.arm),status:r.status,reason:r.reason,isolation:r.isolation,contextReset:r.contextReset,grader}));
    if(r.status!=="completed"||(slot.arm==="C"&&r.contextReset!==true)||!grader.valid||grader.passed!==grader.total)throw Error("Preflight failed");
  }
}
async function main(){
  const [command,cohortArg,...flags]=Bun.argv.slice(2);
  if(Bun.version!==bunVersion)throw Error("Use Bun "+bunVersion);
  if(command==="plan"&&isCohort(cohortArg)){console.log(JSON.stringify(plan(cohortArg),null,2));return;}
  if(!["preflight","run","report"].includes(command)||!isCohort(cohortArg)||flags.some(f=>!["--approve-live","--retry-incomplete","--recover"].includes(f)))throw Error("Usage: main.ts preflight|run|report pilot|extended|full|long [--approve-live] [--retry-incomplete] [--recover]");
  if(command==="run"&&!flags.includes("--approve-live"))throw Error("Live inference requires --approve-live");
  const s=options(),root=rootDirectory(s.output);
  if(s.model!=="gpt-6.2-sol")throw Error("Use GPT-6.2 Sol for comparison with the frozen baseline");
  if(command==="report"){
    const m:Manifest=read(join(root,"manifest.json"));
    if(JSON.stringify(manifest({...s,...m.config},m.imageID,m.versions))!==JSON.stringify(m))throw Error("Fingerprint mismatch");
    const out=summary(root,m,cohortArg);json(join(root,"report-"+cohortArg+".json"),out);console.log(JSON.stringify(terminalSummary(out),null,2));return;
  }
  if(Bun.spawnSync(["codex","--version"]).stdout.toString().trim()!=="codex-cli "+codexVersion)throw Error("Pinned controller required");
  const rt=await inspect(s);
  if(rt.versions!==`codex-cli ${codexVersion}\n${bunVersion}`)throw Error("Pinned Docker runtime required");
  const m=manifest(s,rt.imageID,rt.versions);
  const unlock=lock(root,flags.includes("--recover"));
  let interrupted=false;const stop=()=>{interrupted=true};process.on("SIGINT",stop);process.on("SIGTERM",stop);
  try{
    register(root,m);
    await preflight(s,root,m);
    if(command==="preflight")return;
    checkAuth(s);
    if(!s.pricing)throw Error("A dated rate card matching the selected model is required for cost comparison");
    if(cohortArg!=="pilot"){
      const prerequisite=cohortArg==="extended"?"pilot":"extended";
      const previous=summary(root,m,prerequisite);
      if(!previous.exploratoryGate)throw Error("Previous "+prerequisite+" cohort did not meet the long-task improvement gate");
    }
    const slots=plan(cohortArg);
    for(const [i,slot] of slots.entries()){
      if(interrupted)throw Error("Interrupted");
      const history=attempts(root,slot,m.fingerprint),prior=history.at(-1);
      if(prior){
        if(existsSync(join(prior.directory,"result.json"))&&prior.result.status==="completed"&&qualify(prior.result,readFileSync(evidencePath(root,slot,prior.result.attempt),"utf8"))!=="invalid")continue;
        if(!existsSync(join(prior.directory,"result.json"))){
          if(!flags.includes("--recover"))throw Error("Pending attempt; use --recover");
          if(prior.pending)await stopWorker(prior.pending.name);finalize(prior.directory,prior.result);
        }
        if(!flags.includes("--retry-incomplete")||prior.result.status==="failed")throw Error("Inspect unqualified slot "+slot.id);
      }
      const name=containerName(),{directory,result,markInference}=newAttempt(root,slot,m.fingerprint,(prior?.result.attempt??0)+1,name);
      try{await runSlot(s,slot,taskFor(slot),directory,name,result,bundleFor(slot),markInference,true)}finally{finalize(directory,result)}
      const coverage=qualify(result,readFileSync(evidencePath(root,slot,result.attempt),"utf8"));
      console.error(`${i+1}/${slots.length} ${slot.id} ${result.status} ${coverage} ${result.reason??""}`);
      if(coverage==="invalid")throw Error("Unqualified slot: stopped before additional inference");
    }
    const out=summary(root,m,cohortArg);json(join(root,"report-"+cohortArg+".json"),out);console.log(JSON.stringify(terminalSummary(out),null,2));
    if(!out.exploratoryGate)throw Error("Long-task gate not met; inspect report before any further inference or publication");
  }finally{process.removeListener("SIGINT",stop);process.removeListener("SIGTERM",stop);unlock()}
}
if(import.meta.main)try{await main()}catch(e){console.error(e instanceof Error?e.message:"Benchmark failed");process.exitCode=1}
