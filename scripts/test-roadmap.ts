// Run the entire candidate stack in fresh archived source trees. No Git writes,
// publication, remote calls or user database access. Inference is opt-in.
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join,resolve } from "node:path";
const [flag,model="gpt-5.6-sol"]=process.argv.slice(2);
if(flag&&flag!=="--live")throw new Error("Usage: bun scripts/test-roadmap.ts [--live <model>]");
if(!/^[-\w.]+$/.test(model))throw new Error("Invalid model");
const versions=["0.3.0","0.4.0","0.5.0","0.6.0","1.0.0"];
const repo=resolve(import.meta.dir,".."),scratch=mkdtempSync(join(tmpdir(),"aco-roadmap-tests-"));
const out=join(repo,"roadmap-test-results",new Date().toISOString().replace(/[:.]/g,"-"));
mkdirSync(out,{recursive:true});
const checks:{version:string;name:string;exitCode:number;ms:number;file:string}[]=[];
function archive(ref:string,name:string){
  const dir=join(scratch,name);mkdirSync(dir);
  const a=Bun.spawnSync(["git","archive",ref],{cwd:repo,stdout:"pipe",stderr:"pipe"});
  if(a.exitCode!==0)throw new Error("Cannot archive "+ref);
  const t=Bun.spawnSync(["tar","-x","-C",dir],{stdin:a.stdout,stdout:"pipe",stderr:"pipe"});
  if(t.exitCode!==0)throw new Error("Cannot extract "+ref);
  return dir;
}
async function run(version:string,name:string,dir:string,args:string[],json=false){
  console.error(`Testing ${version}: ${name}`);
  const start=performance.now();
  const child=Bun.spawn([process.execPath,...args],{cwd:dir,stdout:"pipe",stderr:"pipe",
    env:{...process.env,CONTEXT_OPTIMIZER_CONFIG:"",CONTEXT_OPTIMIZER_ROOT:dir,CONTEXT_OPTIMIZER_DB:join(dir,"fixture-only.sqlite")}});
  const [stdout,stderr,exitCode]=await Promise.all([new Response(child.stdout).text(),new Response(child.stderr).text(),child.exited]);
  const file=version+"-"+name+(json?".json":".txt");
  writeFileSync(join(out,file),json?stdout:stdout+"\n"+stderr);
  if(json&&stderr)writeFileSync(join(out,version+"-"+name+".stderr.txt"),stderr);
  let verifiedExit=exitCode;
  if(json&&exitCode===0){
    try{if(JSON.parse(stdout).passed!==true)verifiedExit=1;}catch{verifiedExit=1;}
  }
  checks.push({version,name,exitCode:verifiedExit,ms:performance.now()-start,file});
  console.error(`${version} ${name}: ${verifiedExit===0?"PASS":"FAIL"}`);
  return stdout;
}
try{
  const baseline=archive("v0.2.0","v02"),dirs=new Map(versions.map(v=>[v,archive("candidate/v"+v,v)]));
  for(const version of versions){
    const dir=dirs.get(version)!;
    await run(version,"tests",dir,["test"]);
    await run(version,"frozen",dir,["benchmarks/gate.ts"],true);
    await run(version,"parity",dir,["benchmarks/v03-differential.ts",baseline],true);
    if(version!=="0.3.0")await run(version,"adaptive",dir,["benchmarks/v04-adaptive.ts"],true);
    if(["0.6.0","1.0.0"].includes(version))await run(version,"repositories-offline",dir,["benchmarks/v06-repository.ts","--offline"],true);
    if(version==="1.0.0")await run(version,"binary-build",dir,["scripts/build.ts"]);
  }
  if(flag==="--live"){
    const v03=dirs.get("0.3.0")!,v04=dirs.get("0.4.0")!,v05=dirs.get("0.5.0")!,v06=dirs.get("0.6.0")!,v10=dirs.get("1.0.0")!;
    const coding=await run("0.3.0","coding-live",v03,["benchmarks/coding-benchmark.ts",model,baseline,"3"],true);
    writeFileSync(join(v03,"benchmarks/results/0.3.0-dev-phase3-coding.json"),coding);
    // Previously verified same-source live and compact reports are reused only for the same model.
    for(const kind of ["live","compact"]){
      const path=join(v03,"benchmarks/results/0.3.0-dev-phase3-"+kind+".json");
      let same=false;try{same=JSON.parse(readFileSync(path,"utf8")).model===model;}catch{}
      if(!same){
        const args=kind==="live"?["live-benchmark.ts",model,"version-v02","3",baseline]:["compact-smoke.ts",model];
        writeFileSync(path,await run("0.3.0",kind+"-live",v03,args,true));
      }
    }
    await run("0.3.0","release-gate",v03,["benchmarks/v03-release-gate.ts"],true);
    await run("0.4.0","packet-live",v10,["benchmarks/v04-live.ts",model,v03,v04],true);
    await run("0.5.0","compact-live",v05,["compact-smoke.ts",model],true);
    await run("0.6.0","repository-live",v06,["benchmarks/v06-repository.ts",model,v03,"3"],true);
    await run("1.0.0","repository-live",v10,["benchmarks/v06-repository.ts",model,v03,"3"],true);
    await run("1.0.0","compact-live",v10,["compact-smoke.ts",model],true);
  }
  const passed=checks.every(c=>c.exitCode===0);
  const result={mode:flag==="--live"?"local and live":"local only",checks,passed,
    note:"Hosted CI, release review and sequential stable promotion remain separate; no tags or packages are published."};
  writeFileSync(join(out,"summary.json"),JSON.stringify(result,null,2)+"\n");
  console.log(JSON.stringify({...result,reportDirectory:out},null,2));
  if(!passed)process.exitCode=1;
}finally{rmSync(scratch,{recursive:true,force:true});}
