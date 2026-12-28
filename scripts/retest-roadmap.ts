// Selective live retry: do not rerun accepted v0.3 evidence or consume further calls after a failed gate.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {validateCompactEvidence} from "../benchmarks/compact-evidence";
const [model,...requested]=process.argv.slice(2);
const versions=["0.4.0","0.5.0","0.6.0","1.0.0"];
const dry=requested.includes("--dry-run");
const independent=requested.includes("--independent");
const chosen=requested.filter(s=>s!=="--dry-run"&&s!=="--independent");
const selected=chosen.length?chosen:versions;
if(!model||!/^[-\w.]+$/.test(model)||selected.some(v=>!versions.includes(v))||new Set(selected).size!==selected.length)
  throw new Error("Usage: bun scripts/retest-roadmap.ts <model> [0.4.0 0.5.0 0.6.0 1.0.0] [--dry-run] [--independent]");
const repo=resolve(import.meta.dir,".."),scratch=mkdtempSync(join(tmpdir(),"aco-roadmap-retry-"));
const out=join(repo,"roadmap-test-results",new Date().toISOString().replace(/[:.]/g,"-")+"-retest");
const checks:{version:string;name:string;status:string;exitCode:number;file:string;reusedEvidence?:boolean}[]=[];
const revisions:Record<string,string>={};
function archive(version:string){
  const ref="candidate/v"+version,dir=join(scratch,version);mkdirSync(dir);
  const get=Bun.spawnSync(["git","rev-parse","--verify",ref+"^{commit}"],{cwd:repo});
  if(get.exitCode!==0)throw new Error("Missing "+ref);
  revisions[version]=new TextDecoder().decode(get.stdout).trim();
  const a=Bun.spawnSync(["git","archive",revisions[version]],{cwd:repo,stdout:"pipe",stderr:"pipe"});
  if(a.exitCode!==0)throw new Error("Cannot archive "+ref);
  const t=Bun.spawnSync(["tar","-x","-C",dir],{stdin:a.stdout,stdout:"pipe",stderr:"pipe"});
  if(t.exitCode!==0)throw new Error("Cannot extract "+ref);
  return dir;
}
async function run(version:string,name:string,dir:string,args:string[]){
  if(name==="compact-live"){
    const evidence=join(repo,"benchmarks/results",version+"-compact-live-user-passed.json");
    let prior:any;
    try{prior=JSON.parse(readFileSync(evidence,"utf8"));}catch{}
    if(validateCompactEvidence(prior,model,dir)){
      const file=version+"-"+name+".json";
      copyFileSync(evidence,join(out,file));
      checks.push({version,name,status:"PASS",exitCode:0,file,reusedEvidence:true});
      console.error(version+" "+name+": PASS (reused hash-matched report)");
      return "PASS";
    }
  }
  const child=Bun.spawn([process.execPath,...args],{cwd:dir,stdout:"pipe",stderr:"pipe",
    env:{...process.env,CONTEXT_OPTIMIZER_CONFIG:"",CONTEXT_OPTIMIZER_ROOT:dir,CONTEXT_OPTIMIZER_DB:join(dir,"fixture-only.sqlite")}});
  const [stdout,stderr,exitCode]=await Promise.all([new Response(child.stdout).text(),new Response(child.stderr).text(),child.exited]);
  const file=version+"-"+name+".json";
  writeFileSync(join(out,file),stdout);
  if(stderr)writeFileSync(join(out,version+"-"+name+".stderr.txt"),stderr);
  let result:any;try{result=JSON.parse(stdout);}catch{}
  const passed=exitCode===0&&result?.passed===true;
  const limited=/usage limit|rate limit|quota exceeded|insufficient.quota/i.test(stdout+"\n"+stderr);
  const unmeasured=Array.isArray(result?.runs)&&result.runs.length>0&&result.runs.every((r:any)=>r.measured===false&&(!Array.isArray(r.stages)||r.stages.every((s:any)=>s.measured===false)));
  const cacheMismatch=result?.cacheControl?.comparable===false&&Array.isArray(result?.runs)&&result.runs.length===6&&result.runs.every((r:any)=>r.passed===true);
  const status=passed?"PASS":limited?"BLOCKED_PROVIDER_LIMIT":unmeasured?"BLOCKED_NO_MEASUREMENT":cacheMismatch?"FAIL_CACHE_MISMATCH":"FAIL";
  checks.push({version,name,status,exitCode,file});
  console.error(version+" "+name+": "+status);
  return status;
}
try{
  const prior=archive("0.3.0");
  const dirs=new Map(selected.map(v=>[v,archive(v)]));
  // Replace only benchmark harness files inside disposable archives, not the engine.
  for(const v of ["0.6.0","1.0.0"])if(dirs.has(v)){
    for(const file of ["v06-repository.ts","repository-fixtures.ts","repository-evidence.ts","packet-answer.ts"])
      copyFileSync(join(repo,"benchmarks",file),join(dirs.get(v)!,"benchmarks",file));
  }
  const jobs=selected.flatMap(v=>{
    const dir=dirs.get(v)!;
    if(v==="0.4.0")return [{version:v,name:"packet-live",dir:repo,args:["benchmarks/v04-live.ts",model,prior,dir]}];
    if(v==="0.5.0")return [{version:v,name:"compact-live",dir,args:["compact-smoke.ts",model]}];
    const jobs=[{version:v,name:"repository-live",dir,args:["benchmarks/v06-repository.ts",model,prior,"3"]}];
    if(v==="1.0.0")jobs.push({version:v,name:"compact-live",dir,args:["compact-smoke.ts",model]});
    return jobs;
  });
  if(dry){console.log(JSON.stringify({mode:"dry run",model,revisions,jobs:jobs.map(({version,name})=>({version,name}))},null,2));}
  else{
    mkdirSync(out,{recursive:true});
    for(const j of jobs){
      const status=await run(j.version,j.name,j.dir,j.args);
      if(status!=="PASS"&&(!independent||status.startsWith("BLOCKED")))break;
    }
    const passed=checks.length===jobs.length&&checks.every(c=>c.status==="PASS");
    const result={model,revisions,checks,passed,remaining:jobs.slice(checks.length).map(({version,name})=>({version,name})),reportDirectory:out};
    writeFileSync(join(out,"summary.json"),JSON.stringify(result,null,2)+"\n");
    console.log(JSON.stringify(result,null,2));
    if(!passed)process.exitCode=1;
  }
}finally{rmSync(scratch,{recursive:true,force:true});}
