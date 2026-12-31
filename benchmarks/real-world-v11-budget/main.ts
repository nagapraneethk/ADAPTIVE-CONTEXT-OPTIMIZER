// Fresh, interleaved A/B/C runs. Original v1.0.0 benchmark and its evidence are never modified.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { acoRelease,candidateRelease } from "./aco";
import { bunVersion,checkAuth,codexVersion,options,type Options } from "./config";
import { containerName,inspect } from "./container";
import { initialResult,isolatedCases,runSlot } from "./execution";
import { attempts,evidencePath,finalize,json,lock,manifest,newAttempt,rootDirectory,register,read,type Manifest } from "./records";
import { qualify } from "./qualify";
import { activeArm,plan,tasks,type Cohort,type Slot } from "./tasks";
import { stopWorker } from "./external";
import { gradeCases,groupsFor } from "./verification";
import { cost } from "./pricing";
import { describe } from "../metrics";
const bundleFor=(s:Slot)=>s.arm==="C"?candidateRelease().files:acoRelease().files;
const taskFor=(s:Slot)=>tasks.find(t=>t.id===s.task)!;
const isCohort=(s:string):s is Cohort=>["pilot","extended","full","long"].includes(s);
export function summary(root:string,m:Manifest,cohort:Cohort){
  const rows=plan(cohort).map(slot=>{
    const history=attempts(root,slot,m.fingerprint),last=history.at(-1)?.result;
    const coverage=last&&last.status==="completed"?qualify(last,readFileSync(evidencePath(root,slot,last.attempt),"utf8")):"invalid";
    return {slot,coverage,attempts:history.map(a=>a.result)};
  });
  const groups=rows.filter(r=>r.slot.arm==="A").flatMap(a=>{
    const b=rows.find(r=>r.slot.arm==="B"&&r.slot.task===a.slot.task&&r.slot.pair===a.slot.pair);
    const c=rows.find(r=>r.slot.arm==="C"&&r.slot.task===a.slot.task&&r.slot.pair===a.slot.pair);
    if(!b||!c||[a,b,c].some(r=>r.coverage==="invalid"))return [];
    const [ar,br,cr]=[a,b,c].map(r=>r.attempts.at(-1)!);
    if(ar.fixtureHash!==br.fixtureHash||ar.fixtureHash!==cr.fixtureHash)return [];
    const kind=[a,b,c].every(r=>r.coverage==="full")?"full":[a,b,c].every(r=>r.coverage==="unmetered-compaction")?"partial":"mixed";
    const metrics=(r:typeof ar)=>({input:r.tokens.observed!.input,cached:r.tokens.observed!.cached,output:r.tokens.observed!.output,total:r.tokens.observed!.total,
      uncached:r.tokens.observed!.input-r.tokens.observed!.cached,cost:cost(r.tokens.observed!,m.config.pricing).observed,
      normalized:cost(r.tokens.observed!,m.config.pricing).normalized,wallMs:r.wallMs!,toolCalls:r.trace!.toolCalls,acoCalls:r.trace!.acoCalls,acoFailures:r.trace!.acoFailures});
    return [{task:a.slot.task,pair:a.slot.pair,kind,A:metrics(ar),B:metrics(br),C:metrics(cr)}];
  });
  const stats=(matches:typeof groups,keys:(keyof typeof groups[number]["A"])[])=>Object.fromEntries(keys.map(k=>{
    const pct=(base:"A"|"B")=>describe(matches.flatMap(g=>g[base][k]!==null&&g[base][k]!>0&&g.C[k]!==null?[100*(g.C[k]!/g[base][k]!-1)]:[]));
    return [k,{A:describe(matches.flatMap(g=>g.A[k]===null?[]:[g.A[k]!])),B:describe(matches.flatMap(g=>g.B[k]===null?[]:[g.B[k]!])),C:describe(matches.flatMap(g=>g.C[k]===null?[]:[g.C[k]!])),vsA:pct("A"),vsB:pct("B")}];
  }));
  const full=groups.filter(g=>g.kind==="full"),partial=groups.filter(g=>g.kind==="partial");
  const keys=["input","cached","uncached","output","total","cost","normalized"] as const;
  const measured=stats(full,[...keys]),subtotals=stats(partial,[...keys]),performance=stats(groups,["wallMs","toolCalls","acoCalls","acoFailures"]);
  const passed=rows.every(r=>r.coverage!=="invalid")&&groups.length===rows.length/3;
  // Conservative release gate: full 120-run cohort, >=10% paired median savings in fully-metered
  // token and estimated cost comparisons vs both baselines; no median runtime regression.
  const decreases=(k:"total"|"cost")=>[measured[k]?.vsA?.median,measured[k]?.vsB?.median].every(v=>typeof v==="number"&&v<=-10);
  const speeds=[performance.wallMs?.vsA?.median,performance.wallMs?.vsB?.median].every(v=>typeof v==="number"&&v<=0);
  const fullCohortImprovementGate=cohort==="full"&&passed&&full.length>=30&&decreases("total")&&decreases("cost")&&speeds;
  const longResult=cohort==="full"?summary(root,m,"long"):null;
  const longCoverage=longResult?.groups.filter(g=>[g.A,g.B,g.C].every(x=>x.toolCalls>=100)).length??0;
  const releaseEligible=fullCohortImprovementGate&&longResult?.passed===true&&longCoverage>=1&&
    [longResult.stats.allPerformance.wallMs?.vsA?.median,longResult.stats.allPerformance.wallMs?.vsB?.median].every(v=>typeof v==="number"&&v<=0);
  return {schema:"aco-v11-output-budget-three-arm-v1",cohort,manifest:m,planned:rows.length,qualified:rows.filter(r=>r.coverage!=="invalid").length,
    attempts:rows.flatMap(r=>r.attempts).length,passed,fullCohortImprovementGate,releaseEligible,longGate:longResult?{passed:longResult.passed,triplesWithAtLeast100ToolCalls:longCoverage}:null,fullTriples:full.length,partialTriples:partial.length,mixedTriples:groups.filter(g=>g.kind==="mixed").length,
    stats:{fullyMetered:measured,compactionSubtotals:subtotals,allPerformance:performance},groups,rows,
    caveats:["No billing claim: standard rate-card estimates only; incomplete compaction usage is excluded from full costs.",
    "C bypasses memory on short workloads, uses a verified native 4096-token tool-output cap and concise guidance, and loads one optional memory tool for long workloads. Unused memory is not a failure.",
    "All arm comparisons use fresh matched task triples; small sampled utilities and provider caching limit generalization.",
    "Long cohort reports actual tool calls; do not claim 100–200 operations unless measured."]};
}
async function preflight(s:Options,root:string,m:Manifest){
  const slots=[{id:"suffix-range.1.A",task:"suffix-range",pair:1,arm:"A"},
    {id:"suffix-range.1.B",task:"suffix-range",pair:1,arm:"B"},
    {id:"suffix-range.1.C",task:"suffix-range",pair:1,arm:"C"},
    {id:"segment-recovery.1.C",task:"segment-recovery",pair:1,arm:"C"}] as Slot[];
  for(const slot of slots){
    const task=taskFor(slot),name=containerName(),dir=join(root,"preflight",name);
    mkdirSync(dir,{recursive:true,mode:0o700});
    const r=initialResult(slot,m.fingerprint,1);
    await runSlot(s,slot,task,dir,name,r,bundleFor(slot),()=>{},false);
    const regression=groupsFor(task)[2][1];
    const grader=gradeCases(regression,await isolatedCases(s,join(dir,"work"),regression).catch(()=>null));
    finalize(dir,r);
    console.log(JSON.stringify({arm:slot.arm,active:activeArm(task,slot.arm),status:r.status,reason:r.reason,isolation:r.isolation,grader}));
    if(r.status!=="completed"||!grader.valid||grader.passed!==grader.total)throw Error("Preflight failed");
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
    const out=summary(root,m,cohortArg);json(join(root,"report-"+cohortArg+".json"),out);console.log(JSON.stringify({...out,rows:undefined,groups:undefined},null,2));return;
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
    const out=summary(root,m,cohortArg);json(join(root,"report-"+cohortArg+".json"),out);console.log(JSON.stringify({...out,rows:undefined,groups:undefined},null,2));
    if(!out.passed)throw Error("Cohort not fully qualified");
  }finally{process.removeListener("SIGINT",stop);process.removeListener("SIGTERM",stop);unlock()}
}
if(import.meta.main)try{await main()}catch(e){console.error(e instanceof Error?e.message:"Benchmark failed");process.exitCode=1}
