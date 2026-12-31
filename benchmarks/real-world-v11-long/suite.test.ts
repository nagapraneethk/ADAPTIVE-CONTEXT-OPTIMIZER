import {test,expect} from "bun:test";
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readFileSync} from "node:fs";
import {join,dirname} from "node:path";
import {tmpdir} from "node:os";
import {decideReset,outputTokenLimit} from "../../v1.1/controller";
import {plan,tasks,prompt} from "./tasks";
import {prepare,verify,groupsFor} from "./verification";
import {reference} from "./reference";
import {observe} from "./probe";
import {offlineHttp} from "./offline-http";
import {renderPublic} from "./public-validation";
import {gate} from "./gate";
import {externalConfig} from "./external";
import {evidenceMetrics} from "./evidence";
const sample=(input:number,ratio=.9)=>({input,cached:Math.round(input*ratio),output:100});
test("reset policy defers low growth and warm caches; respects cooldown, remaining work, and reset limits",()=>{
 expect(decideReset([sample(30_000),sample(40_000),sample(50_000)],10,8,0)).toBe("small-context");
 expect(decideReset([sample(69_000),sample(70_000),sample(71_000)],10,8,0)).toBe("low-growth");
 expect(decideReset([sample(65_000,.98),sample(70_000,.98),sample(80_000,.98)],10,8,0)).toBe("warm-cache");
 expect(decideReset([sample(55_000),sample(65_000),sample(70_000)],10,8,0)).toBe("checkpoint");
 expect(decideReset([sample(85_000,.98),sample(95_000,.98),sample(105_000,.98)],10,8,0)).toBe("checkpoint");
 expect(decideReset([sample(55_000),sample(65_000),sample(70_000)],5,8,0)).toBe("near-finish");
 expect(decideReset([sample(55_000),sample(65_000),sample(70_000)],10,5,0)).toBe("cooldown");
 expect(decideReset([sample(55_000),sample(65_000),sample(70_000)],10,8,2)).toBe("reset-limit");
 expect(decideReset([sample(55_000),sample(65_000),sample(-1)],10,8,0)).toBe("unknown-context");
});
test("balanced nested cohorts and same 34 meaningful staged requirements per arm",()=>{
 expect(plan("pilot")).toEqual(plan("extended").slice(0,3));
 expect(plan("extended")).toEqual(plan("long").slice(0,6));expect(plan("long").length).toBe(18);
 for(const t of tasks){expect(t.stages.length).toBe(34);expect(new Set(t.stages).size).toBe(34);expect(groupsFor(t).every(([,c])=>c.length>0)).toBe(true);}
});
for(const t of tasks)test(t.id+" rejects untouched workspace, accepts independent reference and preserves complete compact validation",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"aco-long-test-")),work=join(dir,"work");
 try{
  const before=prepare(work,t);
  expect((await verify(work,before,t,checks=>observe(work,checks,offlineHttp))).passed).toBe(false);
  const publicChecks=groupsFor(t)[0][1],first=publicChecks.slice(0,1);
  const failed=await observe(work,first,offlineHttp),fail=renderPublic(first,failed,false),compactFail=renderPublic(first,failed,true);
  expect(fail.exitCode).toBe(1);expect(compactFail).toEqual(fail);
  for(const [file,content] of Object.entries(reference[t.id])){const p=join(work,file);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,content);}
  const grade=await verify(work,before,t,checks=>observe(work,checks,offlineHttp));
  if(!grade.passed){for(const [name,checks] of groupsFor(t)){const got=await observe(work,checks,offlineHttp);for(let i=0;i<checks.length;i++){const c=checks[i],v=got[i]?.value;const trimmed=c.op==="http"&&Array.isArray(v)&&Array.isArray(c.expected)?v.slice(0,c.expected.length):v;if(JSON.stringify(trimmed)!==JSON.stringify(c.expected))console.error(name,JSON.stringify(c),JSON.stringify(got[i]));}}}
  expect(grade.passed).toBe(true);
  const actual=await observe(work,publicChecks,offlineHttp);
  const full=renderPublic(publicChecks,actual,false),compact=renderPublic(publicChecks,actual,true);
  expect(full.exitCode).toBe(0);expect(compact.exitCode).toBe(0);
  expect(compact.text).toBe(full.text.trim().split("\n").at(-1)!);
  expect(compact.text.length).toBeLessThan(full.text.length);
  writeFileSync(join(work,"public-check.ts"),"modified");
  expect((await verify(work,before,t,checks=>observe(work,checks,offlineHttp))).passed).toBe(false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test("candidate output cap only; all arms share the sandbox and stage requirements",()=>{
 const paths={home:"/h",state:"/h/.codex",work:"/w",bundle:"/b",bun:"/bin/bun"};
 expect(externalConfig("A",paths,undefined,"gpt-6.2-sol",true)).toContain("tool_output_token_limit = "+outputTokenLimit);
 expect(externalConfig("A",paths)).not.toContain("tool_output_token_limit");
 expect(prompt(tasks[0],plan("pilot")[2],10)).toContain("--compact");
 expect(prompt(tasks[0],plan("pilot")[0],10)).not.toContain("--compact");
});
test("gates require operation length, complete metering, repeated wins on all metrics, no cherry-picked reruns",()=>{
 const m={total:1000,cost:1,normalized:1,wallMs:1000,codingOperations:120},c={...m,total:850,cost:.8,normalized:.85,wallMs:900,codingOperations:80};
 const g={kind:"full",A:m,B:m,C:c,task:"a",pair:1};
 const rows=Array.from({length:3},()=>({attempts:[{inferenceStarted:true}]}));
 expect(gate([g],rows,true,"pilot").passed).toBe(true);
 expect(gate([g],rows,true,"pilot").releaseEligible).toBe(false);
 expect(gate([{...g,A:{...m,codingOperations:99}}],rows,true,"pilot").passed).toBe(false);
 for(const changed of [{kind:"mixed"},{C:{...c,total:999}},{C:{...c,cost:null}},{C:{...c,wallMs:999}},{C:{...c,normalized:1.1}}])expect(gate([{...g,...changed}],rows,true,"pilot").passed).toBe(false);
 expect(gate([g],[...rows.slice(0,2),{attempts:[{inferenceStarted:true},{inferenceStarted:true}]}],true,"pilot").passed).toBe(false);
 expect(gate([g],rows,true,"long").releaseEligible).toBe(false);
 const complete=Array.from({length:6},(_,pair)=>({...g,pair}));
 expect(gate(complete,Array.from({length:18},()=>rows[0]),true,"long").releaseEligible).toBe(true);
});
test("operations count actual command and file-change items only, not MCP, turns, or stages",()=>{
 const e=[{event:"schedule"},{event:"item/completed",kind:"commandExecution",outputBytes:10},{event:"item/completed",kind:"fileChange"},{event:"item/completed",kind:"mcpToolCall"}].map(x=>JSON.stringify(x)).join("\n");
 expect(evidenceMetrics(e).codingOperations).toBe(2);expect(evidenceMetrics(e).acoCalls).toBe(1);
});

import {verifyLiveEvidence} from "./evidence";
import {initialResult} from "./execution";
import {Usage} from "./usage";
import {sha256} from "../live-runner";
import {qualify} from "./qualify";
test("evidence replay reconstructs adaptive multi-thread usage, rejects altered policy, resets, counts and checkpoint metadata",()=>{
 const slot=plan("pilot")[2],task=tasks[0],result=initialResult(slot,"fingerprint",1);
 const h="a".repeat(64),j="b".repeat(64),k="c".repeat(64);
 const rows:any[]=[{event:"attempt",scope:"live",slot:slot.id,fingerprint:result.fingerprint,attempt:1}];
 const isolation={effectiveSettings:true,configLayers:2,skill:false,mcpTools:[],privateReadDenied:true,workspaceWriteAllowed:true,externalNetworkDenied:true,loopbackAllowed:true,shellSecretEnvironmentExcluded:true,localCommandBlocked:true,externalWorker:true,outputTokenLimit};
 rows.push({event:"isolation",...isolation});
 const usage=new Usage();
 let total={input:0,cached:0,output:0,total:0},samples:any[]=[],lastReset=0,resetCount=0,pending=false;
 for(let stage=0;stage<task.stages.length;stage++){
  if(pending){pending=false;usage.beginSegment();total={input:0,cached:0,output:0,total:0};samples=[];lastReset=stage;resetCount++;
   rows.push({event:"contextReset",stage,completedStages:stage,verified:true,checkpointBytes:30,checkpointHash:h,previousThreadHash:j,newThreadHash:k});}
  const decision=decideReset(samples,task.stages.length-stage-1,stage-lastReset,resetCount);
  rows.push({event:"policy",stage,decision},{event:"schedule",stage,action:"turn"});
  const turn="turn"+stage;
  rows.push({event:"turn/started",turn},{event:"item/completed",turn,kind:"commandExecution",item:"item"+stage,status:"completed",exitCode:0,outputBytes:100});
  const input=stage<8?20_000+stage*8_000:12_000;
  const last={input,cached:Math.floor(input*.8),output:100,total:input+100};
  for(const key of Object.keys(total) as (keyof typeof total)[])total[key]+=last[key];
  const convert=(v:typeof total)=>({inputTokens:v.input,cachedInputTokens:v.cached,outputTokens:v.output,totalTokens:v.total});
  usage.accept(turn,{total:convert(total),last:convert(last)});usage.complete(turn);
  rows.push({event:"thread/tokenUsage/updated",turn,total:{...total},last},{event:"turn/completed",turn,status:"completed"},
    {event:"workerBinding",stage,verified:true},{event:"stageEvidence",stage,treeHash:h,context:last,elapsedMs:stage+1});
  samples.push(last);
  if(decision==="checkpoint"){pending=true;rows.push({event:"checkpoint",stage,accepted:true,bytes:30,hash:h});}
 }
 rows.push({event:"continuity",recovered:true});
 expect(resetCount).toBe(1);
 Object.assign(result,{status:"completed",inferenceStarted:true,measured:true,success:true,reason:null,wallMs:1000,fixtureHash:h,isolation,recovery:true,resetCount,contextReset:true,
  tokens:usage.result(task.stages.length),trace:{...new (require("./trace").Trace)("A").counts(),successfulCommands:task.stages.length,toolCalls:task.stages.length},grade:{passed:true}});
 const encode=(v:any[])=>v.map(r=>JSON.stringify(r)).join("\n")+"\n";
 const evidence=encode(rows);result.evidenceHash=sha256(evidence);
 expect(verifyLiveEvidence(result,evidence)).toBe(true);
 expect(qualify(result,evidence)).toBe("full");
 for(const [event,key,value] of [["policy","decision","checkpoint"],["contextReset","checkpointBytes",4097],["stageEvidence","context",null],["thread/tokenUsage/updated","total",null],["workerBinding","verified",false],["item/completed","kind","mcpToolCall"]]){
  const changed=structuredClone(rows);changed.find(r=>r.event===event)[key]=value;
  expect(verifyLiveEvidence(result,encode(changed))).toBe(false);
 }
 expect(verifyLiveEvidence({...result,resetCount:0},evidence)).toBe(false);
 expect(verifyLiveEvidence({...result,trace:{...result.trace!,successfulCommands:999}},evidence)).toBe(false);
 expect(qualify({...result,grade:{...result.grade!,passed:false}},evidence)).toBe("invalid");
});

import {matchesExpected,oneOf,observationMatches} from "./public-validation";
import {gradeCases,referenceFailures} from "./verification";
import {rawRequest,parseStatusLine} from "./probe";
test("pinned Bun 304 responses allow only omitted/zero length with empty body and exact metadata",()=>{
 const check={op:"http",args:[],expected:[304,"","fr","Accept, Accept-Language",oneOf(null,"0")]};
 for(const length of [null,"0"]){
  const observation={value:[304,"","fr","Accept, Accept-Language",length]};
  expect(observationMatches(check,observation)).toBe(true);
  expect(gradeCases([check],[observation]).passed).toBe(1);
  expect(renderPublic([check],[observation],true).exitCode).toBe(0);
 }
 for(const bad of [[304,"body","fr","Accept, Accept-Language","0"],[200,"","fr","Accept, Accept-Language","0"],[304,"","en","Accept, Accept-Language","0"],[304,"","fr","Accept, Accept-Language","10"]]){
  expect(gradeCases([check],[{value:bad}]).passed).toBe(0);
  expect(renderPublic([check],[{value:bad}],true).exitCode).toBe(1);
  expect(referenceFailures([check],[{value:bad}])).toHaveLength(1);
 }
 expect(matchesExpected("0",null)).toBe(false);
 expect(matchesExpected(404,400)).toBe(false);
});
test("raw traversal target is not normalized by the probe and only 400/404 pass",()=>{
 expect(rawRequest(12345,"GET","/files/%2e%2e",{})).toStartWith("GET /files/%2e%2e HTTP/1.1\r\n");
 expect(()=>rawRequest(12345,"GET","/files/x\r\nX: y",{})).toThrow();
 expect(()=>rawRequest(12345,"GET","/files/x\n",{})).toThrow();
 expect(()=>rawRequest(12345,"GET","/files/x",{Connection:"keep-alive"})).toThrow();
 expect(parseStatusLine("HTTP/1.1 404 Not Found")).toBe(404);
 expect(parseStatusLine("HTTP/1.1 400 Bad Request")).toBe(400);
 expect(()=>parseStatusLine("HTTP/1.1 700 Nope")).toThrow();
 const check={op:"http",args:[],expected:[oneOf(400,404)]};
 for(const status of [400,404])expect(gradeCases([check],[{value:[status]}]).passed).toBe(1);
 for(const status of [200,206,301,403,500])expect(gradeCases([check],[{value:[status]}]).passed).toBe(0);
});
