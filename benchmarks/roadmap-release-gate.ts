// Offline release evidence gate. CI exercises exact runtime source and attested reports;
// it does not rerun model inference or assert hosted CI has already passed.
import {readFileSync,readdirSync} from "node:fs";
import {join,resolve} from "node:path";
import {VERSION} from "../version";
import {sha256} from "./live-runner";
import {compare} from "./metrics";
const root=resolve(import.meta.dir,"..");
const hash=(file:string)=>sha256(readFileSync(join(root,file)));
const manifest=JSON.parse(readFileSync(join(import.meta.dir,"release-manifest.json"),"utf8"));
const checks:{gate:string;passed:boolean;detail?:string}[]=[];
function check(gate:string,fn:()=>boolean,detail?:string){
  try{checks.push({gate,passed:fn()===true,detail});}
  catch{checks.push({gate,passed:false,detail:"missing or malformed evidence"});}
}
const report=(name:string)=>JSON.parse(readFileSync(join(import.meta.dir,"results",name),"utf8"));
const revision=manifest.candidateCommit;
check("Stable version and exact tested source manifest",()=>{
  const actual=readdirSync(root).filter(f=>f.endsWith(".ts")&&f!=="version.ts").sort();
  return manifest.version===VERSION&&/^[a-f0-9]{40}$/.test(revision)&&
    JSON.stringify(actual)===JSON.stringify(Object.keys(manifest.runtime).sort())&&
    actual.every(f=>hash(f)===manifest.runtime[f]);
});
check("Frozen evidence files",()=>Object.entries(manifest.evidence).every(([file,digest])=>hash("benchmarks/results/"+file)===digest));
check("v0.4 opt-in packet efficiency (approved methodology)",()=>{
  const proc=Bun.spawnSync([process.execPath,join(import.meta.dir,"v04-cache-evidence.ts")],{cwd:root,stdout:"pipe",stderr:"pipe"});
  const r=JSON.parse(proc.stdout.toString());
  return r.intrinsicPassed===true&&r.cohorts.length===2&&r.cohorts.every((c:any)=>c.pairs.length===3&&c.pairs.every((p:any)=>p.intrinsicNonRegression===true&&p.inputReduction>0))&&
    manifest.cachePolicy==="intrinsic packet efficiency; actual provider cache outcomes reported separately";
},"Both complete measured cohorts; actual historical cache mismatch remains unresolved; no billing savings claim.");
function compact(name:string){
  const r=report(name);
  return r.model==="gpt-5.6-sol"&&r.candidateStoreSha256===hash("store.ts")&&r.cliSha256===hash("cli.ts")&&
    [r.completedBefore,r.observedCompaction,r.completedAfter,r.usedMcp,r.exactEvidence,r.passed].every(v=>v===true)&&r.unexpectedToolCalls===0;
}
function repository(name:string){
  const r=report(name),p=r.provenance;
  if(r.model!=="gpt-5.6-sol"||r.passed!==true||r.correctness!==true||r.repeats!==3||r.runs?.length!==9||
    p.baseline!=="939bbdd2e088cb3517167dce4caf0731e16395061d28404344ee2e7af458fd53"||p.candidate!==hash("store.ts")||p.adaptive!==hash("adaptive.ts"))return false;
  for(const [key,file] of Object.entries({harness:"v06-repository.ts",fixtures:"repository-fixtures.ts",runner:"live-runner.ts",evidence:"repository-evidence.ts",verifier:"packet-answer.ts"}))
    if(p[key]!==hash("benchmarks/"+file))return false;
  const stagesValid=(s:any)=>s.passed===true&&s.measured===true&&s.complete===true&&s.exitCode===0&&s.unexpectedTools===0&&!s.timedOut&&
    s.answerDiagnostics?.passed===true&&s.answerDiagnostics?.exactKeys===true&&["fixture","status","cause"].every(k=>s.answerDiagnostics?.fields?.[k]===true)&&
    (!s.criteria||Object.values(s.criteria).every(v=>v===true))&&
    [s.inputTokens,s.cachedTokens,s.outputTokens,s.tools].every(n=>Number.isSafeInteger(n)&&n>=0)&&s.cachedTokens<=s.inputTokens;
  const names=["inventory","invoice","receipts"];
  for(let pair=1;pair<=3;pair++)for(const strategy of ["native","v0.3.0","candidate"]){
    const runs=r.runs.filter((x:any)=>x.pair===pair&&x.strategy===strategy);
    if(runs.length!==1)return false;
    const x=runs[0],expected=strategy==="native"?["native"]:["diagnose","repair","conclude"];
    if(x.fixture!==names[pair-1]||x.passed!==true||x.measured!==true||x.complete!==true||x.grade?.passed!==true||x.grade?.exitCode!==0||
      x.grade?.cases!==6||x.grade?.sourceChecks?.length!==2||!["core.ts","service.ts"].every(file=>x.grade.sourceChecks.some((s:any)=>s.file===file&&s.approved===true))||
      JSON.stringify(x.stages.map((s:any)=>s.stage))!==JSON.stringify(expected)||!x.stages.every(stagesValid))return false;
    if(strategy!=="native"&&(x.stages.at(-1).tools!==0||x.packets.length!==2))return false;
    for(const k of ["inputTokens","cachedTokens","outputTokens","tools"])
      if(x[k]!==x.stages.reduce((n:number,s:any)=>n+s[k],0))return false;
  }
  return compare(r.runs,"v0.3.0","candidate",r.rates).nonRegression===true;
}
if(VERSION==="0.5.0"||VERSION==="0.6.0")
  check("Native compaction: same store, CLI, model and exact MCP evidence",()=>compact("0.5.0-compact-live-user-passed.json"));
if(VERSION==="0.6.0"||VERSION==="1.0.0")
  check("Nine independently graded live repository tasks and median guardrails",()=>repository(VERSION+"-repository-live-user-passed.json"));
if(VERSION==="1.0.0")
  check("Native compaction: same store, CLI, model and exact MCP evidence",()=>compact("1.0.0-compact-live-user-passed.json"));
const passed=checks.every(c=>c.passed);
console.log(JSON.stringify({version:VERSION,candidateCommit:revision,checks,passed,hostedCI:"separate required gate; publish in roadmap order"},null,2));
if(!passed)process.exitCode=1;
