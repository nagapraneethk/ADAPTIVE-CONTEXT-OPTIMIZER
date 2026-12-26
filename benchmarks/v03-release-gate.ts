// Evidence gate for v0.3.0. Does not publish, and cannot verify hosted CI.
// Each report must belong to the exact current source, not an earlier dev build.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { sha256 } from "./live-runner";
import { compare, describe } from "./metrics";
import { releasedV02Source } from "./baseline-source";
const sourceRoot=resolve(import.meta.dir,"..");
const [directory=join(import.meta.dir,"results")]=process.argv.slice(2);
const prefix="0.3.0-dev-phase3-";
const hash=(file:string)=>sha256(readFileSync(join(sourceRoot,file)));
const candidate=hash("store.ts"),baseline=releasedV02Source["store.ts"];
const checks:{gate:string;passed:boolean;reason:string}[]=[];
const check=(gate:string,fn:()=>boolean)=> {
  try {const passed=fn();checks.push({gate,passed,reason:passed?"verified":"failed or incomplete evidence"});}
  catch {checks.push({gate,passed:false,reason:"missing or invalid evidence"});}
};
const load=(name:string)=>JSON.parse(readFileSync(join(directory,prefix+name+".json"),"utf8"));
const current=(r:any)=>r.baselineStoreSha256===baseline&&r.candidateStoreSha256===candidate;
const raw=(a:unknown,n:number):number[]=>{
  if(!Array.isArray(a)||a.length!==n||a.some(x=>typeof x!=="number"||!Number.isFinite(x)||x<0))throw new Error("Invalid timing samples");
  return a;
};
const timing=(a:unknown,b:unknown,n:number,limit=Infinity,tolerance=0)=>{
  const before=describe(raw(a,n))!,after=describe(raw(b,n))!;
  return after.median!<=before.median!*(1+tolerance)&&after.median!<=limit&&after.p95<=before.p95*(1+tolerance);
};
check("Current unit and integration tests",()=>Bun.spawnSync([process.execPath,"test"],{cwd:sourceRoot,stdout:"pipe",stderr:"pipe"}).exitCode===0);
check("Frozen deterministic replay",()=>{
  const p=Bun.spawnSync([process.execPath,"benchmarks/gate.ts"],{cwd:sourceRoot,stdout:"pipe",stderr:"pipe"});
  return p.exitCode===0&&JSON.parse(p.stdout.toString()).passed===true;
});
check("Exact released-engine packet parity",()=>{
  const r=load("differential");
  return current(r)&&r.passed===true&&r.comparisons===672;
});
check("Full-scope latency: 1k, 10k, 100k; all medians and p95; <=15 ms warm 10k",()=>{
  const r=load("performance");
  if(!current(r)||!Array.isArray(r.report)||r.report.length!==9)return false;
  for(const n of [1000,10000,100000]){
    for(const q of ["sample result","result "+Math.floor(n/2),"unmatched"]){
      const entries=r.report.filter((x:any)=>x.records===n&&x.query===q);
      if(entries.length!==1)return false;
      const e=entries[0], samples=n===100000?21:31;
      if(e.samples!==samples||!e.equalPackets||!timing(e.rawMs.baseline,e.rawMs.candidate,samples,n===10000?15:Infinity))return false;
    }
  }
  return true;
});
check("Disk-backed cold open, task switching and durable read/write",()=>{
  const r=load("workloads");
  if(!current(r)||r.records!==100000||!Array.isArray(r.report)||r.report.length!==5)return false;
  const seen=new Set();
  for(const e of r.report){
    const key=e.workload+" "+(e.task??"");
    if(seen.has(key)||e.samples!==31||!e.equalPackets)return false;seen.add(key);
    if(!timing(e.retrievalMs.rawMs[0],e.retrievalMs.rawMs[1],31))return false;
    if(e.totalMs&&!timing(e.totalMs.rawMs[0],e.totalMs.rawMs[1],31))return false;
    // Allow disclosed, bounded extra write/index overhead; end-to-end pair must improve.
    if(e.writeMs&&!timing(e.writeMs.rawMs[0],e.writeMs.rawMs[1],31,Infinity,.20))return false;
  }
  return ["scope-0","dense","missing"].every(task=>seen.has("cold store open + retrieval (OS cache not flushed) "+task))&&
    seen.has("alternating task scope ")&&seen.has("one durable remember + one retrieve in same store ")&&
    Number.isFinite(r.indexes.baselineBytes)&&r.indexes.baselineBytes>0&&r.indexes.additionalBytes>=0&&
    r.indexes.additionalBytes/r.indexes.baselineBytes<=.05;
});
check("Isolated 100k tail latency and sampled resident memory",()=>{
  const r=load("tail-isolation");
  if(!current(r)||r.records!==100000||r.query!=="unmatched"||r.cohorts?.length!==2)return false;
  return r.cohorts.every((cohort:any[],i:number)=>{
    const order=i?["candidate","baseline"]:["baseline","candidate"];
    if(cohort.length!==2||cohort.some((x,j)=>x.version!==order[j]||x.samples!==31))return false;
    const a=cohort.find(x=>x.version==="baseline"),b=cohort.find(x=>x.version==="candidate");
    return timing(a.rawMs,b.rawMs,31)&&describe(raw(b.rawRssBytes,31))!.median!<describe(raw(a.rawRssBytes,31))!.median!;
  });
});
const validRates=(rates:any)=>rates===null||(rates&&["input","cached","output"].every(k=>Number.isFinite(rates[k])&&rates[k]>=0));
function paired(runs:any[],labels:string[],n:number) {
  return Array.isArray(runs)&&runs.length===n*labels.length&&Array.from({length:n},(_,i)=>i+1).every(pair=>
    labels.every(strategy=>runs.filter(r=>r.pair===pair&&r.strategy===strategy&&r.passed===true&&r.measured===true&&r.complete===true).length===1));
}
check("Live final-inference v0.2/v0.3 paired cohort",()=>{
  const r=load("live");
  return r.provenance?.candidate===candidate&&r.provenance?.baseline===baseline&&r.provenance?.benchmark===hash("benchmark.ts")&&
    r.provenance?.runner===hash("benchmarks/live-runner.ts")&&r.passed===true&&validRates(r.rates)&&
    paired(r.runs,["v0.2.0","candidate"],3)&&r.runs.every((run:any)=>run.exitCode===0&&run.tools===0&&!run.timedOut)&&
    compare(r.runs,"v0.2.0","candidate",r.rates).nonRegression===true;
});
check("Live code edits, public tests, independent grading and native control",()=>{
  const r=load("coding");
  if(r.provenance?.candidate!==candidate||r.provenance?.baseline!==baseline||r.provenance?.harness!==hash("benchmarks/coding-benchmark.ts")||
    r.provenance?.fixtures!==hash("benchmarks/coding-fixture.ts")||r.provenance?.runner!==hash("benchmarks/live-runner.ts")||
    ![3,6].includes(r.repeats)||r.passed!==true||!validRates(r.rates)||
    !paired(r.runs,["native","v0.2.0","candidate"],r.repeats))return false;
  const names=["retry","quantity","shipping"];
  for(const run of r.runs) {
    const expected=run.strategy==="native"?["native"]:["diagnose","edit-and-test","conclude"];
    if(run.fixture!==names[(run.pair-1)%3]||run.grade?.passed!==true||run.grade.exitCode!==0||
      run.stages?.length!==expected.length||run.stages.some((s:any,i:number)=>s.stage!==expected[i]||!s.passed||!s.measured||!s.complete||s.exitCode!==0))return false;
    for(const key of ["inputTokens","cachedTokens","outputTokens"])if(run[key]!==run.stages.reduce((n:number,s:any)=>n+s[key],0))return false;
  }
  return compare(r.runs,"v0.2.0","candidate",r.rates).nonRegression===true;
});
check("Native compaction with exact MCP evidence and matching model",()=>{
  const r=load("compact"),live=load("live");
  let codingModel=r.model;try{codingModel=load("coding").model;}catch{}
  return typeof r.model==="string"&&r.model===live.model&&r.model===codingModel&&r.candidateStoreSha256===candidate&&
    r.cliSha256===hash("cli.ts")&&r.passed===true&&r.completedBefore===true&&r.observedCompaction===true&&
    r.completedAfter===true&&r.usedMcp===true&&r.exactEvidence===true&&r.unexpectedToolCalls===0;
});
const passed=checks.every(c=>c.passed);
console.log(JSON.stringify({candidateStoreSha256:candidate,baselineStoreSha256:baseline,checks,passed,
  hostedCI:"must be verified separately on the exact release commit",publication:"manual only after all evidence and hosted CI pass"},null,2));
if(!passed)process.exitCode=1;
