// Fail closed: reconstruct metering, stage ordering, worker binding, and every adaptive boundary.
import {decideReset,outputTokenLimit,type ContextSample} from "../../v1.1/controller";
import {tasks} from "./tasks";
import {Usage} from "./usage";
import type {Result} from "./execution";
import {maxCheckpointBytes} from "./handoff";
const hash=(x:unknown)=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x);
const convert=(v:any)=>({inputTokens:v?.input,cachedInputTokens:v?.cached,outputTokens:v?.output,totalTokens:v?.total});
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export function evidenceMetrics(evidence:string){
 const rows=evidence.trim().split("\n").map(l=>JSON.parse(l));
 const completed=rows.filter(r=>r.event==="item/completed");
 const operations=completed.filter(r=>["commandExecution","fileChange"].includes(r.kind));
 const commands=operations.filter(r=>r.kind==="commandExecution");
 const output=commands.map(r=>r.outputBytes);
 return {codingOperations:operations.length,commands:commands.length,editOperations:operations.length-commands.length,
  successfulCommands:commands.filter(r=>r.status==="completed"&&r.exitCode===0).length,
  acoCalls:completed.filter(r=>r.kind==="mcpToolCall").length,
  observedCommandOutputBytes:output.every(n=>Number.isSafeInteger(n)&&n>=0)?output.reduce((a,b)=>a+b,0):null,
  trees:rows.filter(r=>r.event==="stageEvidence").map(r=>r.treeHash),
  maxObservedContext:Math.max(0,...rows.filter(r=>r.event==="thread/tokenUsage/updated").map(r=>r.last?.total??0)),
  resetCount:rows.filter(r=>r.event==="contextReset").length,
  contextSamples:rows.filter(r=>r.event==="stageEvidence").map(r=>r.context)};
}
export function verifyLiveEvidence(result:Result,evidence:string){
 try{
  const rows=evidence.trim().split("\n").map(l=>JSON.parse(l));
  const h=rows[0],task=tasks.find(t=>t.id===result.slot.task);
  if(!task||!result.inferenceStarted||!result.trace||!result.isolation?.effectiveSettings||h?.event!=="attempt"||h.scope!=="live"||h.slot!==result.slot.id||h.fingerprint!==result.fingerprint||h.attempt!==result.attempt)return false;
  if(rows.some(r=>!r||typeof r.event!=="string"||["malformed","unattributed","rpcError","error"].includes(r.event)))return false;
  const n=task.stages.length,candidate=result.slot.arm==="C";
  const events=(type:string)=>rows.filter(r=>r.event===type);
  const schedule=events("schedule"),starts=events("turn/started"),ends=events("turn/completed"),bindings=events("workerBinding"),milestones=events("stageEvidence"),policies=events("policy"),resets=events("contextReset"),checkpoints=events("checkpoint");
  if([schedule,starts,ends,bindings,milestones,policies].some(x=>x.length!==n)||new Set(starts.map(r=>r.turn)).size!==n||
    resets.length!==(result.resetCount??0)||!!resets.length!==!!result.contextReset||(!candidate&&resets.length))return false;
  let samples:ContextSample[]=[],lastReset=0,count=0;
  const usage=new Usage();let previousElapsed=0;
  for(let i=0;i<n;i++){
   const policy=policies[i],s=schedule[i],start=starts[i],end=ends[i],binding=bindings[i],m=milestones[i];
   if(policy.stage!==i||s.stage!==i||s.action!=="turn"||binding.stage!==i||!binding.verified||m.stage!==i||!hash(m.treeHash)||
    !Number.isFinite(m.elapsedMs)||m.elapsedMs<previousElapsed||m.elapsedMs>result.wallMs!||typeof start.turn!=="string"||!start.turn||start.turn!==end.turn||end.status!=="completed")return false;
   previousElapsed=m.elapsedMs;
   const next=i+1<n?rows.indexOf(policies[i+1]):rows.length;
   if(![policy,s,start,end,binding,m].every((r,j,a)=>j===0||rows.indexOf(a[j-1])<rows.indexOf(r))||rows.indexOf(m)>=next)return false;
   const boundary=resets.filter(r=>r.stage===i);
   const previousCheckpoint=checkpoints.find(r=>r.stage===i-1&&r.accepted===true);
   if(boundary.length!==Number(!!previousCheckpoint))return false;
   if(boundary.length){
    const r=boundary[0],p=previousCheckpoint;
    if(!candidate||i===0||policies[i-1].decision!=="checkpoint"||rows.indexOf(p)<=rows.indexOf(milestones[i-1])||
     rows.indexOf(r)<=rows.indexOf(p)||rows.indexOf(r)>=rows.indexOf(policy)||r.verified!==true||r.completedStages!==i||
     !Number.isSafeInteger(r.checkpointBytes)||r.checkpointBytes<=0||r.checkpointBytes>maxCheckpointBytes||
     r.checkpointBytes!==p.bytes||r.checkpointHash!==p.hash||![r.checkpointHash,r.previousThreadHash,r.newThreadHash].every(hash)||r.previousThreadHash===r.newThreadHash||
     (count>0&&r.previousThreadHash!==resets[count-1].newThreadHash)||!usage.beginSegment())return false;
    count++;lastReset=i;samples=[];
   }
   const decision=candidate?decideReset(samples,n-i-1,i-lastReset,count):"native";
   if(policy.decision!==decision||checkpoints.filter(r=>r.stage===i).length!==Number(decision==="checkpoint"))return false;
   if(decision==="checkpoint"){
    const cp=checkpoints.find(r=>r.stage===i);
    if(typeof cp.accepted!=="boolean"||rows.indexOf(cp)<=rows.indexOf(m)||rows.indexOf(cp)>=next||cp.accepted&&i===n-1)return false;
   }
   const updates=events("thread/tokenUsage/updated").filter(r=>r.turn===start.turn);
   if(updates.some(r=>rows.indexOf(r)<=rows.indexOf(start)||rows.indexOf(r)>=rows.indexOf(end)))return false;
   for(const r of updates){
    const last=r.last===null&&Number.isSafeInteger(r.contextEstimateTokens)&&r.contextEstimateTokens>0?
     {inputTokens:0,cachedInputTokens:0,cacheWriteInputTokens:0,outputTokens:0,reasoningOutputTokens:0,totalTokens:r.contextEstimateTokens}:convert(r.last);
    usage.accept(r.turn,{total:convert(r.total),last});
   }
   usage.complete(start.turn);
   const latest=updates.filter(r=>r.last!==null).at(-1)?.last??null;
   if(!equal(latest,m.context))return false;
   if(latest)samples.push({input:latest.input,cached:latest.cached,output:latest.output});else samples=[];
  }
  if(events("thread/tokenUsage/updated").some(r=>!starts.some(s=>s.turn===r.turn))||count!==resets.length||
   !equal(usage.result(n),result.tokens)||!usage.result(n).valid||!events("continuity").some(r=>r.recovered===result.recovery))return false;
  const iso=events("isolation")[0],tools=rows.filter(r=>r.event==="item/completed"&&r.kind==="mcpToolCall");
  const allowed=new Set(tools.filter(r=>r.ok).map(r=>r.tool));
  const metrics=evidenceMetrics(evidence);
  const completedItems=rows.filter(r=>r.event==="item/completed"&&["commandExecution","fileChange","mcpToolCall","webSearch","dynamicToolCall","collabAgentToolCall","subAgentActivity","imageView","imageGeneration","sleep"].includes(r.kind));
  const compacted=new Set(rows.filter(r=>r.event==="thread/compacted"||r.event==="item/completed"&&r.kind==="contextCompaction").map(r=>r.turn));
  return !!iso?.externalWorker&&iso.localCommandBlocked&&iso.privateReadDenied&&iso.workspaceWriteAllowed&&iso.externalNetworkDenied&&iso.shellSecretEnvironmentExcluded&&
   !!metrics.successfulCommands&&metrics.successfulCommands===result.trace.successfulCommands&&metrics.acoCalls===result.trace.acoCalls&&
   completedItems.length===result.trace.toolCalls&&compacted.size===result.trace.observedCompactions&&
   (candidate?iso.outputTokenLimit===outputTokenLimit:iso.outputTokenLimit===undefined)&&
   (result.slot.arm==="B"?["remember","checkpoint","retrieve"].every(t=>allowed.has(t)):!tools.length&&iso.mcpTools?.length===0&&!iso.skill);
 }catch{return false;}
}
