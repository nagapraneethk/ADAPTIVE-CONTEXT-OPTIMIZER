import {test,expect} from "bun:test";
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readFileSync} from "node:fs";
import {join,dirname} from "node:path";
import {tmpdir} from "node:os";
import {decideReset} from "../../v1.2/controller";
import {queuedOutputTokenLimit as outputTokenLimit,queuedReadByteTarget,queuedEffort} from "../../v1.2/batching";
import {plan,tasks,prompt,delivery} from "./tasks";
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
test("balanced nested cohorts and same 50 meaningful staged requirements per arm",()=>{
 expect(plan("pilot")).toEqual(plan("extended").slice(0,3));
 expect(plan("extended")).toEqual(plan("long").slice(0,6));expect(plan("long").length).toBe(18);
 expect(plan("long").some(s=>s.arm==="B")).toBe(false);
 for(const arm of ["A","C","D"])expect(plan("long").filter(s=>s.arm===arm)).toHaveLength(6);;
 for(const t of tasks){expect(t.stages.length).toBe(50);expect(new Set(t.stages).size).toBe(50);expect(groupsFor(t).every(([,c])=>c.length>0)).toBe(true);}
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
 expect(prompt(tasks[0],plan("pilot").find(s=>s.arm==="C")!,10)).toContain("--compact");
 expect(prompt(tasks[0],plan("pilot").find(s=>s.arm==="A")!,10)).not.toContain("--compact");
});
test("gates require operation length, complete metering, repeated wins on all metrics, no cherry-picked reruns",()=>{
 const m={total:1000,cost:1,normalized:1,wallMs:1000,codingOperations:120},c={...m,total:850,cost:.8,normalized:.85,wallMs:900,codingOperations:80};
 const g={kind:"full",A:m,C:c,D:m,task:"a",pair:1};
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
import {startupTools,parseCapabilities} from "../../v1.2/bootstrap";
import {bootstrapFor} from "./bootstrap";
import {initialResult} from "./execution";
import {Usage} from "./usage";
import {sha256} from "../live-runner";
import {qualify} from "./qualify";
test("evidence replay reconstructs adaptive multi-thread usage, rejects altered policy, resets, counts and checkpoint metadata",()=>{
 const slot=plan("pilot").find(s=>s.arm==="C")!,task=tasks[0],groups=delivery(task,slot.arm),result=initialResult(slot,"fingerprint",1);
 const h="a".repeat(64),j="b".repeat(64),k="c".repeat(64);
 const rows:any[]=[{event:"attempt",scope:"live",slot:slot.id,fingerprint:result.fingerprint,attempt:1}];
 const isolation={effectiveSettings:true,configLayers:2,skill:false,mcpTools:[],privateReadDenied:true,workspaceWriteAllowed:true,externalNetworkDenied:true,loopbackAllowed:true,shellSecretEnvironmentExcluded:true,localCommandBlocked:true,externalWorker:true,outputTokenLimit};
 rows.push({event:"isolation",...isolation});
 const capabilities=parseCapabilities(startupTools.map(name=>name+"="+(name==="rg"||name==="git"?"0":"1")).join("\n"));
 const startup=bootstrapFor(task,capabilities);
 rows.push({event:"startup",capabilities,hash:sha256(startup),bytes:Buffer.byteLength(startup)});
 const usage=new Usage();
 let total={input:0,cached:0,output:0,total:0},samples:any[]=[],lastReset=0,resetCount=0,pending=false;
 for(let stage=0;stage<groups.length;stage++){
  if(pending){pending=false;usage.beginSegment();total={input:0,cached:0,output:0,total:0};samples=[];lastReset=stage;resetCount++;
   rows.push({event:"contextReset",stage,completedStages:stage,verified:true,checkpointBytes:30,checkpointHash:h,previousThreadHash:j,newThreadHash:k});}
  const decision=decideReset(samples,groups.length-stage-1,stage-lastReset,resetCount);
  const group=groups[stage], prior=stage===0?[]:rows.slice(rows.findLastIndex(r=>r.event==="policy"));
  const reasoning=queuedEffort(true,group,task.stages.length,task.stages.slice(group.start,group.end),prior,lastReset===stage&&stage>0||decision==="checkpoint");
  rows.push({event:"policy",stage,decision},{event:"delivery",stage,start:group.start,end:group.end},{event:"schedule",stage,action:"turn",contractReviewHash:stage===groups.length-1?sha256(finalReviewGuidance):null,startupHash:stage===0?sha256(startup):null,promptBytes:stage===0?Buffer.byteLength(prompt(task,slot,0)+"\n"+startup):undefined,reasoning});
  const turn="turn"+stage;
  rows.push({event:"turn/started",turn},{event:"item/completed",turn,kind:"commandExecution",item:"item"+stage,status:"completed",exitCode:0,outputBytes:100});
  const input=stage<8?30_000+stage*8_000:12_000;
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
  tokens:usage.result(groups.length),trace:{...new (require("./trace").Trace)("A").counts(),successfulCommands:groups.length,toolCalls:groups.length},grade:{passed:true}});
 const encode=(v:any[])=>v.map(r=>JSON.stringify(r)).join("\n")+"\n";
 const evidence=encode(rows);result.evidenceHash=sha256(evidence);
 expect(verifyLiveEvidence(result,evidence)).toBe(true);
 expect(qualify(result,evidence)).toBe("full");
 for(const [event,key,value] of [["schedule","contractReviewHash",sha256(finalReviewGuidance)],["policy","decision","checkpoint"],["contextReset","checkpointBytes",4097],["stageEvidence","context",null],["thread/tokenUsage/updated","total",null],["workerBinding","verified",false],["item/completed","kind","mcpToolCall"]]){
  const changed=structuredClone(rows);changed.find(r=>r.event===event)[key]=value;
  expect(verifyLiveEvidence(result,encode(changed))).toBe(false);
 }
 for(const key of ["hash","bytes","capabilities"]){
  const altered=structuredClone(rows);
  altered.find(r=>r.event==="startup")[key]=null;
  expect(verifyLiveEvidence(result,encode(altered))).toBe(false);
 }
 const missingStartup=rows.filter(r=>r.event!=="startup");
 expect(verifyLiveEvidence(result,encode(missingStartup))).toBe(false);
 const wrongStartup=structuredClone(rows);wrongStartup.find(r=>r.event==="schedule").startupHash=null;
 expect(verifyLiveEvidence(result,encode(wrongStartup))).toBe(false);
 const wrongPromptBytes=structuredClone(rows);wrongPromptBytes.find(r=>r.event==="schedule").promptBytes=1;
 expect(verifyLiveEvidence(result,encode(wrongPromptBytes))).toBe(false);
 const wrongEffort=structuredClone(rows);wrongEffort.find(r=>r.event==="schedule").reasoning={effort:"low",reason:"routine"};
 expect(verifyLiveEvidence(result,wrongEffort.map(r=>JSON.stringify(r)).join("\n"))).toBe(false);
 const missingFinalReview=structuredClone(rows);missingFinalReview.filter(r=>r.event==="schedule").at(-1).contractReviewHash=null;
 expect(verifyLiveEvidence(result,encode(missingFinalReview))).toBe(false);
 const wrongCap=structuredClone(rows);wrongCap.find(r=>r.event==="isolation").outputTokenLimit=2048;
 expect(verifyLiveEvidence(result,encode(wrongCap))).toBe(false);
 expect(verifyLiveEvidence({...result,resetCount:0},evidence)).toBe(false);
 expect(verifyLiveEvidence({...result,trace:{...result.trace!,successfulCommands:999}},evidence)).toBe(false);
 expect(qualify({...result,grade:{...result.grade!,passed:false}},evidence)).toBe("invalid");
 // The last turn keeps the adaptive schedule unchanged; replay must prove that
 // each retry belongs to this turn and that usage advances afterward.
 const retry={event:"error",turn:"turn"+(groups.length-1),retry:true,quota:false,providerErrorKind:"provider-error"};
 const withRetry=structuredClone(rows);
 withRetry.splice(withRetry.findLastIndex(r=>r.event==="thread/tokenUsage/updated"),0,retry);
 const recovered={...result,trace:{...result.trace!,providerErrors:1},evidenceHash:sha256(encode(withRetry))};
 expect(qualify(recovered,encode(withRetry))).toBe("full");
 const impact=evidenceMetrics(encode(withRetry));
 expect(impact.providerRetries).toBe(1);expect(impact.retryAffectedTurns).toBe(1);
 expect(impact.retryAffectedWallMs).toBe(1);
 expect(impact.retryAffectedTokens).toEqual({input:12000,cached:9600,output:100,total:12100});
 for(const malformed of [{...retry,retry:false},{...retry,quota:true},{...retry,providerErrorKind:"provider-authentication"},{...retry,turn:"foreign"}]){
  const bad=structuredClone(withRetry);bad[bad.findLastIndex(r=>r.event==="error")]=malformed;
  expect(verifyLiveEvidence(recovered,encode(bad))).toBe(false);
 }
 const late=structuredClone(rows);late.splice(late.findLastIndex(r=>r.event==="turn/completed"),0,retry);
 expect(verifyLiveEvidence(recovered,encode(late))).toBe(false);
 const after=structuredClone(rows);after.push(retry);
 expect(verifyLiveEvidence(recovered,encode(after))).toBe(false);
 expect(verifyLiveEvidence(result,encode(withRetry))).toBe(false);
 const excess=structuredClone(rows);excess.splice(excess.findLastIndex(r=>r.event==="thread/tokenUsage/updated"),0,...Array(5).fill(retry));
 expect(verifyLiveEvidence({...recovered,trace:{...recovered.trace!,providerErrors:5}},encode(excess))).toBe(false);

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

import {batches,nextReadyBatch} from "../../v1.2/batching";
import {readRanges,parseReadArgs,defaultReadByteLimit} from "./read-batch";
test("coalesces only ready queued requirements, never silently crosses a barrier",()=>{
 expect(batches(50,4)).toHaveLength(13);
 expect(batches(50,4).flatMap(b=>Array.from({length:b.end-b.start},(_,i)=>b.start+i))).toEqual(Array.from({length:50},(_,i)=>i));
 expect(nextReadyBatch([{ready:true},{ready:false},{ready:true}])).toBe(1);
 expect(nextReadyBatch([{ready:true},{ready:true,barrier:true},{ready:true}])).toBe(1);
 expect(nextReadyBatch([{ready:true,barrier:true},{ready:true}])).toBe(1);
 expect(nextReadyBatch([{ready:false}])).toBe(0);
 for(const t of tasks){expect(delivery(t,"C")).toEqual(delivery(t,"D"));expect(delivery(t,"A")).toHaveLength(50);expect(delivery(t,"B")).toHaveLength(50);}
});
test("bounded batch reader deduplicates exact ranges without suppressing source or allowing traversal",()=>{
 const root=mkdtempSync(join(tmpdir(),"aco-read-"));
 try{
  writeFileSync(join(root,"x.js"),"first\nsecond\nthird\n");
  writeFileSync(join(root,"y.js"),"other\n");
  const out=readRanges(root,["x.js:1:2","x.js:1:2","y.js:1:1"]);
  expect(out.match(/x.js:1-2/g)).toHaveLength(1);expect(out).toContain("2: second");expect(out).toContain("1: other");
  expect(()=>readRanges(root,["../x.js:1:2"])).toThrow();
  expect(()=>readRanges(root,["x.js:1:201"])).toThrow();
  writeFileSync(join(root,"huge.js"),"x".repeat(7000));
  expect(()=>readRanges(root,["huge.js:1:1"])).toThrow();
 }finally{rmSync(root,{recursive:true,force:true});}
});
test("a win against the staged workflow alone never qualifies against native batched Codex",()=>{
 const m={total:1000,cost:1,normalized:1,wallMs:1000,codingOperations:120};
 const c={...m,total:850,cost:.8,normalized:.85,wallMs:900};
 const d={...m,total:800,cost:.75,normalized:.8,wallMs:800};
 const rows=Array.from({length:3},()=>({attempts:[{inferenceStarted:true}]}));
 const decision=gate([{kind:"full",task:"a",pair:1,A:m,C:c,D:d}],rows,true,"pilot");
 expect(decision.passed).toBe(false);expect(decision.issues).toContain("a.1:tokens-vs-D");
});

import {validationGuidance,finalReviewGuidance} from "../../v1.2/batching";
test("contract review is candidate-only, final-turn-only, task-independent and bounded",()=>{
 expect(validationGuidance({start:0,end:4},5)).toBe("");
 expect(validationGuidance({start:4,end:5},5)).toBe(finalReviewGuidance);
 expect(validationGuidance({start:0,end:1},1)).toBe(finalReviewGuidance);
 expect(()=>validationGuidance({start:4,end:4},5)).toThrow();
 expect(()=>validationGuidance({start:0,end:6},5)).toThrow();
 expect(()=>validationGuidance({start:0,end:1.5},5)).toThrow();
 expect(Buffer.byteLength(finalReviewGuidance)).toBeLessThan(700);
 expect(finalReviewGuidance).toContain("after the last edit");
 expect(finalReviewGuidance).toContain("derived from the stated requirements");
 expect(finalReviewGuidance).toContain("do not modify");
 for(const task of tasks){
  for(const arm of ["A","C","D"] as const){
   const slot=plan("long").find(s=>s.task===task.id&&s.arm===arm)!;
   const groups=delivery(task,arm);
   expect(groups).toHaveLength(arm==="A"?50:13);
   expect(groups.flatMap(g=>Array.from({length:g.end-g.start},(_,i)=>g.start+i))).toEqual(Array.from({length:task.stages.length},(_,i)=>i));
   for(let i=0;i<groups.length;i++){
    const text=prompt(task,slot,i);
    expect(text.includes(finalReviewGuidance)).toBe(arm==="C"&&i===groups.length-1);
    expect(text.includes("If it fails or you edit again, fix and rerun")).toBe(arm==="C"&&i<groups.length-1);
    for(const requirement of task.stages.slice(groups[i].start,groups[i].end))expect(text).toContain(requirement);
   }
   expect(prompt(task,slot,groups.length-1)).toContain("bun run public-check.ts 50");
  }
 }
});

test("smaller read budgets refuse oversized UTF-8 data without truncation; existing controls retain defaults",()=>{
 const root=mkdtempSync(join(tmpdir(),"aco-narrow-"));
 try{
  const lines=["é".repeat(1000),"雪".repeat(1000),"last"];
  writeFileSync(join(root,"data.txt"),lines.join("\n"));
  const full=readRanges(root,["data.txt:1:3"]);
  expect(full).toContain(lines[0]);expect(full).toContain(lines[1]);expect(full).toContain("3: last");
  expect(()=>readRanges(root,["data.txt:1:3"],queuedReadByteTarget)).toThrow("request narrower ranges");
  expect(readRanges(root,["data.txt:1:1"],queuedReadByteTarget)).toContain(lines[0]);
  expect(()=>readRanges(root,["data.txt:2:2"],queuedReadByteTarget)).toThrow();
  expect(parseReadArgs(["data.txt:1:3"])).toEqual({ranges:["data.txt:1:3"],byteLimit:defaultReadByteLimit});
  expect(parseReadArgs(["--max-bytes=2400","data.txt:1:1"])).toEqual({ranges:["data.txt:1:1"],byteLimit:2400});
  for(const v of ["0","255","6401","-1","2.5","1e3","NaN"])expect(()=>parseReadArgs(["--max-bytes="+v,"data.txt:1:1"])).toThrow();
  for(const v of [0,255,6401,NaN,2.5])expect(()=>readRanges(root,["data.txt:1:1"],v)).toThrow();
 }finally{rmSync(root,{recursive:true,force:true});}
});

import {conditionalAssetMetadataChecks} from "./workloads";
import {missingConditionalRangeHeader} from "./diagnose-retained";
test("clarified public invariant catches a missing 304 representation header without publishing the held-out case",async()=>{
 const task=tasks.find(t=>t.id==="download-integration")!;
 const dir=mkdtempSync(join(tmpdir(),"aco-contract-mutation-"));
 try{
  const work=join(dir,"work");prepare(work,task);
  const files=reference[task.id];
  const source=files["service.js"];
  const line='if(condition.matches(req.headers["if-none-match"],tag))return send(req,res,304,"",headers);';
  const replacement='if(condition.matches(req.headers["if-none-match"],tag)){const h={...headers};delete h["Accept-Ranges"];return send(req,res,304,"",h);}';
  expect(source.split(line)).toHaveLength(2);
  // Only the trusted, controller-authored reference is mutated, never a retained agent worktree.
  for(const [file,content] of Object.entries(files)){const target=join(work,file);mkdirSync(dirname(target),{recursive:true});writeFileSync(target,file==="service.js"?source.replace(line,replacement):content);}
  const [pub,hidden,regression]=groupsFor(task).map(([,checks])=>checks);
  const added=new Set(conditionalAssetMetadataChecks);
  const oldPublic=pub.filter(c=>!added.has(c));
  expect(pub).toHaveLength(83);expect(oldPublic).toHaveLength(81);expect(hidden).toHaveLength(14);expect(regression).toHaveLength(4);
  for(const c of conditionalAssetMetadataChecks)expect(hidden.some(h=>JSON.stringify(h.args)===JSON.stringify(c.args))).toBe(false);
  const grade=async(checks:typeof pub)=>gradeCases(checks,await observe(work,checks,offlineHttp));
  expect(await grade(oldPublic)).toEqual({valid:true,passed:81,total:81});
  const held=await observe(work,hidden,offlineHttp);
  expect(gradeCases(hidden,held)).toEqual({valid:true,passed:13,total:14});
  expect(hidden.filter((check,i)=>missingConditionalRangeHeader(check,held[i]))).toHaveLength(1);
  const observations=await observe(work,conditionalAssetMetadataChecks,offlineHttp);
  expect(conditionalAssetMetadataChecks.filter((check,i)=>missingConditionalRangeHeader(check,observations[i]))).toHaveLength(2);
  expect(missingConditionalRangeHeader(conditionalAssetMetadataChecks[0],{value:[500,"",null]})).toBe(false);
  expect(await grade(regression)).toEqual({valid:true,passed:4,total:4});
  expect(await grade(conditionalAssetMetadataChecks)).toEqual({valid:true,passed:0,total:2});
  expect(await grade(pub)).toEqual({valid:true,passed:81,total:83});
  for(const arm of ["A","C","D"] as const){
   const slot=plan("extended").find(s=>s.task===task.id&&s.arm===arm)!;
   const group=delivery(task,arm).findIndex(g=>g.start<=19&&g.end>19);
   expect(prompt(task,slot,group)).toContain("All 200/206/304 asset responses (GET or HEAD)");
   expect(prompt(task,slot,group)).toContain("Accept-Ranges: bytes");
  }
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("adaptive reasoning is fail-closed at boundaries, risky requirements and unsuccessful prior tools",()=>{
 const group={start:4,end:6},req=["Add a display label","Sort by name"];
 const ok=[{event:"item/completed",kind:"commandExecution",status:"completed",exitCode:0}];
 expect(queuedEffort(true,group,10,req,ok,false)).toEqual({effort:"low",reason:"routine"});
 expect(queuedEffort(false,group,10,req,ok,false)).toEqual({effort:"medium",reason:"control"});
 for(const [g,reset] of [[{start:0,end:2},false],[{start:8,end:10},false],[group,true]] as const)
  expect(queuedEffort(true,g,10,req,ok,reset).reason).toBe("boundary");
 for(const receipts of [[],[{...ok[0],exitCode:1}],[...ok,{event:"item/completed",kind:"fileChange",status:"failed"}],[...ok,{event:"thread/compacted"}]])
  expect(queuedEffort(true,group,10,req,receipts,false).reason).toBe("uncertain-prior");
 for(const risky of ["Reject traversal","Verify ETag","Check unsafe integer","Audit compatibility","Use raw bytes",""])
  expect(queuedEffort(true,group,10,[req[0],risky],ok,false).reason).toBe("high-risk");
 expect(queuedEffort(true,group,10,[req[0]],ok,false).effort).toBe("medium");
});

import {Trace,maxProviderRetryNotices} from "./trace";
import {defaults} from "./config";
test("provider categories and retry budget preserve failure and quota semantics",()=>{
 const t=new Trace("A");t.thread="thread";
 const notice=(error:unknown,willRetry:boolean)=>t.ingest({method:"error",params:{threadId:"thread",turnId:"turn",error,willRetry}});
 expect(notice({message:"temporary upstream"},true)).toMatchObject({event:"error",retry:true,quota:false,providerErrorKind:"provider-error"});
 expect(t.providerFailure).toBeNull();expect(t.providerErrors).toBe(1);
 expect(notice({message:"quota exhausted"},true)).toMatchObject({event:"error",quota:true});
 expect(t.quotaExhausted).toBe(true);
 const fatal=new Trace("A");fatal.thread="thread";
 fatal.ingest({method:"error",params:{threadId:"thread",turnId:"turn",error:{message:"unauthorized"},willRetry:true}});
 expect(fatal.providerFailure).toBe("provider-authentication");
 expect(maxProviderRetryNotices).toBe(4);expect(defaults.runMs).toBe(5_400_000);
});
test("recovered baseline retries cannot inflate performance wins or hide candidate retry spend",()=>{
 const m={total:1000,cost:1,normalized:1,wallMs:1000,codingOperations:120,providerRetries:0};
 const c={...m,total:500,cost:.5,normalized:.5,wallMs:500};
 const rows=Array.from({length:3},()=>({attempts:[{inferenceStarted:true}]}));
 const g={kind:"full",task:"a",pair:1,A:m,D:m,C:c};
 const recovered={...m,providerRetries:1,retryAffectedTotal:100,retryAffectedCost:.1,retryAffectedNormalized:.1,retryAffectedWallMs:100};
 expect(gate([{...g,A:recovered}],rows,true,"pilot").passed).toBe(true);
 const inflated={...recovered,retryAffectedTotal:500,retryAffectedCost:.5,retryAffectedNormalized:.6,retryAffectedWallMs:500};
 const blocked=gate([{...g,D:inflated}],rows,true,"pilot");
 expect(blocked.passed).toBe(false);
 for(const metric of ["tokens","cost","normalized","runtime"])expect(blocked.issues).toContain("a.1:retry-adjusted-"+metric+"-vs-D");
 expect(gate([{...g,A:{...m,providerRetries:1}}],rows,true,"pilot").issues).toContain("a.1:retry-impact-missing-vs-A");
 expect(gate([{...g,C:{...c,providerRetries:1}}],rows,true,"pilot").issues).toContain("a.1:candidate-retry-spend-unverified");
});

import {Codex} from "./codex";
test("native reader stops on retry budget, quota categories and hard deadline without launching another turn",async()=>{
 const run=async(messages:unknown[],ms:number,expected:string)=>{
  const trace=new Trace("A");trace.thread="thread";
  const program="for(const row of "+JSON.stringify(messages)+")console.log(JSON.stringify(row));setInterval(()=>{},1000);";
  const child=Bun.spawn([process.execPath,"-e",program],{stdin:"pipe",stdout:"pipe",stderr:"pipe"});
  const receipts:object[]=[];
  const client=new Codex(child,trace,ms,r=>receipts.push(r));
  try{await expect(client.request("initialize",{})).rejects.toThrow(expected);}
  finally{await client.close();}
  return {trace,receipts};
 };
 const retry=(message:string)=>({method:"error",params:{threadId:"thread",turnId:"turn",willRetry:true,error:{message}}});
 const budget=await run(Array.from({length:5},()=>retry("temporary upstream")),2000,"provider-retry-budget");
 expect(budget.trace.providerErrors).toBe(5);
 expect(budget.receipts.filter(r=>(r as any).event==="error")).toHaveLength(5);
 const quota=await run([retry("quota exhausted")],2000,"quota");
 expect(quota.trace.quotaExhausted).toBe(true);
 const timed=await run([],100,"timeout");
 expect(timed.trace.providerErrors).toBe(0);
});
