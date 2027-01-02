import {sha256} from "../live-runner";
import { finalReviewGuidance, queuedOutputTokenLimit, queuedEffort } from "../../v1.2/batching";
// Fail closed: reconstruct metering, stage ordering, worker binding, and every adaptive boundary.
import {decideReset,type ContextSample} from "../../v1.2/controller";
import {tasks,delivery,prompt} from "./tasks";
import {bootstrapFor} from "./bootstrap";
import {Usage,zero,type Tokens} from "./usage";
import {maxProviderRetryNotices} from "./trace";
import type {Result} from "./execution";
import {maxCheckpointBytes} from "./handoff";
const hash=(x:unknown)=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x);
const convert=(v:any)=>({inputTokens:v?.input,cachedInputTokens:v?.cached,outputTokens:v?.output,totalTokens:v?.total});
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
// Only invoked for already-qualified evidence by the reporting path.
// Remove entire retry-affected stages for a conservative baseline sensitivity
// bound. These are not measurements of retry-only latency or hidden spend.
export function retryImpact(rows:any[]){
 const result={providerRetries:0,retryAffectedTurns:0,retryAffectedWallMs:0,retryAffectedTokens:{...zero}};
 let previousElapsed=0,previous={...zero},current={...zero},affected=false;
 for(const row of rows){
  if(row.event==="contextReset"){previous={...zero};current={...zero};}
  if(row.event==="error"){result.providerRetries++;affected=true;}
  if(row.event==="thread/tokenUsage/updated"&&row.total)current=row.total;
  if(row.event==="stageEvidence"){
   if(affected){
    result.retryAffectedTurns++;
    result.retryAffectedWallMs+=row.elapsedMs-previousElapsed;
    for(const k of Object.keys(zero) as (keyof Tokens)[])result.retryAffectedTokens[k]+=current[k]-previous[k];
   }
   previousElapsed=row.elapsedMs;previous={...current};affected=false;
  }
 }
 return result;
}
export function evidenceMetrics(evidence:string){
 const rows=evidence.trim().split("\n").map(l=>JSON.parse(l));
 const completed=rows.filter(r=>r.event==="item/completed");
 const operations=completed.filter(r=>["commandExecution","fileChange"].includes(r.kind));
 const commands=operations.filter(r=>r.kind==="commandExecution");
 const output=commands.map(r=>r.outputBytes);
 return {...retryImpact(rows),codingOperations:operations.length,commands:commands.length,editOperations:operations.length-commands.length,
  successfulCommands:commands.filter(r=>r.status==="completed"&&r.exitCode===0).length,
  acoCalls:completed.filter(r=>r.kind==="mcpToolCall").length,
  observedCommandOutputBytes:output.every(n=>Number.isSafeInteger(n)&&n>=0)?output.reduce((a,b)=>a+b,0):null,
  trees:rows.filter(r=>r.event==="stageEvidence").map(r=>r.treeHash),
  maxObservedContext:Math.max(0,...rows.filter(r=>r.event==="thread/tokenUsage/updated").map(r=>r.last?.total??0)),
  resetCount:rows.filter(r=>r.event==="contextReset").length,
  deliveryTurns:rows.filter(r=>r.event==="delivery").length,
  lowEffortTurns:rows.filter(r=>r.event==="schedule"&&r.reasoning?.effort==="low").length,
  contextSamples:rows.filter(r=>r.event==="stageEvidence").map(r=>r.context)};
}
export function verifyLiveEvidence(result:Result,evidence:string){
 try{
  const rows=evidence.trim().split("\n").map(l=>JSON.parse(l));
  const h=rows[0],task=tasks.find(t=>t.id===result.slot.task);
  if(!task||!result.inferenceStarted||!result.trace||!result.isolation?.effectiveSettings||h?.event!=="attempt"||h.scope!=="live"||h.slot!==result.slot.id||h.fingerprint!==result.fingerprint||h.attempt!==result.attempt)return false;
  if(rows.some(r=>!r||typeof r.event!=="string"||["malformed","unattributed","rpcError"].includes(r.event)||r.quota===true||r.event!=="error"&&r.providerErrorKind!==undefined))return false;
  const groups=delivery(task,result.slot.arm),n=groups.length,candidate=result.slot.arm==="C";
  const events=(type:string)=>rows.filter(r=>r.event===type);
  const startup=events("startup");
  if(startup.length!==Number(candidate))return false;
  const bootstrap=candidate?bootstrapFor(task,startup[0].capabilities):undefined;
  if(bootstrap&&(startup[0].hash!==sha256(bootstrap)||startup[0].bytes!==Buffer.byteLength(bootstrap)||
     rows.indexOf(startup[0])<=rows.indexOf(events("isolation")[0])||
     rows.indexOf(startup[0])>=rows.indexOf(events("policy")[0])))return false;
  const errors=events("error");
  if(errors.length!==result.trace.providerErrors||errors.length>maxProviderRetryNotices||
     errors.some(r=>r.retry!==true||r.quota!==false||r.providerErrorKind!=="provider-error"))return false;
  const deliveries=events("delivery");
  if(deliveries.length!==n||deliveries.some((r,i)=>r.stage!==i||r.start!==groups[i].start||r.end!==groups[i].end))return false;
  const schedule=events("schedule"),starts=events("turn/started"),ends=events("turn/completed"),bindings=events("workerBinding"),milestones=events("stageEvidence"),policies=events("policy"),resets=events("contextReset"),checkpoints=events("checkpoint");
  if([schedule,starts,ends,bindings,milestones,policies].some(x=>x.length!==n)||new Set(starts.map(r=>r.turn)).size!==n||
    resets.length!==(result.resetCount??0)||!!resets.length!==!!result.contextReset||(!candidate&&resets.length))return false;
  let samples:ContextSample[]=[],lastReset=0,count=0;
  const usage=new Usage();let previousElapsed=0;let verifiedRetries=0;
  for(let i=0;i<n;i++){
   const policy=policies[i],deliveryEvent=deliveries[i],s=schedule[i],start=starts[i],end=ends[i],binding=bindings[i],m=milestones[i];
   if(policy.stage!==i||s.stage!==i||s.action!=="turn"||s.contractReviewHash!==(candidate&&i===n-1?sha256(finalReviewGuidance):null)||binding.stage!==i||!binding.verified||m.stage!==i||!hash(m.treeHash)||
    !Number.isFinite(m.elapsedMs)||m.elapsedMs<previousElapsed||m.elapsedMs>result.wallMs!||typeof start.turn!=="string"||!start.turn||start.turn!==end.turn||end.status!=="completed")return false;
   previousElapsed=m.elapsedMs;
   const next=i+1<n?rows.indexOf(policies[i+1]):rows.length;
   if(![policy,deliveryEvent,s,start,end,binding,m].every((r,j,a)=>j===0||rows.indexOf(a[j-1])<rows.indexOf(r))||rows.indexOf(m)>=next)return false;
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
   const group=groups[i];
   const prior=i===0?[]:rows.slice(rows.indexOf(policies[i-1]),rows.indexOf(policies[i]));
   const reasoning=queuedEffort(candidate,group,task.stages.length,task.stages.slice(group.start,group.end),prior,!!boundary.length||decision==="checkpoint");
   if(!equal(s.reasoning,reasoning))return false;
   if(s.startupHash!==(i===0&&bootstrap?sha256(bootstrap):null))return false;
   if(i===0&&bootstrap&&s.promptBytes!==Buffer.byteLength(prompt(task,result.slot,0)+"\n"+bootstrap))return false;
   if(policy.decision!==decision||checkpoints.filter(r=>r.stage===i).length!==Number(decision==="checkpoint"))return false;
   if(decision==="checkpoint"){
    const cp=checkpoints.find(r=>r.stage===i);
    if(typeof cp.accepted!=="boolean"||rows.indexOf(cp)<=rows.indexOf(m)||rows.indexOf(cp)>=next||cp.accepted&&i===n-1)return false;
   }
   const updates=events("thread/tokenUsage/updated").filter(r=>r.turn===start.turn);
   if(updates.some(r=>rows.indexOf(r)<=rows.indexOf(start)||rows.indexOf(r)>=rows.indexOf(end)))return false;
   const sameTurnErrors=errors.filter(r=>r.turn===start.turn);
   if(sameTurnErrors.some(r=>rows.indexOf(r)<=rows.indexOf(start)||rows.indexOf(r)>=rows.indexOf(end)))return false;
   verifiedRetries+=sameTurnErrors.length;
   let usageAtLastRetry:number|null=null;
   for(const r of [...updates,...sameTurnErrors].sort((a,b)=>rows.indexOf(a)-rows.indexOf(b))){
    if(r.event==="error"){usageAtLastRetry=usage.observed.total;continue;}
    const last=r.last===null&&Number.isSafeInteger(r.contextEstimateTokens)&&r.contextEstimateTokens>0?
     {inputTokens:0,cachedInputTokens:0,cacheWriteInputTokens:0,outputTokens:0,reasoningOutputTokens:0,totalTokens:r.contextEstimateTokens}:convert(r.last);
    usage.accept(r.turn,{total:convert(r.total),last});
   }
   if(usageAtLastRetry!==null&&usage.observed.total<=usageAtLastRetry)return false;
   usage.complete(start.turn);
   const latest=updates.filter(r=>r.last!==null).at(-1)?.last??null;
   if(!equal(latest,m.context))return false;
   if(latest)samples.push({input:latest.input,cached:latest.cached,output:latest.output});else samples=[];
  }
  if(verifiedRetries!==errors.length||events("thread/tokenUsage/updated").some(r=>!starts.some(s=>s.turn===r.turn))||count!==resets.length||
   !equal(usage.result(n),result.tokens)||!usage.result(n).valid||!events("continuity").some(r=>r.recovered===result.recovery))return false;
  const iso=events("isolation")[0],tools=rows.filter(r=>r.event==="item/completed"&&r.kind==="mcpToolCall");
  const allowed=new Set(tools.filter(r=>r.ok).map(r=>r.tool));
  const metrics=evidenceMetrics(evidence);
  const completedItems=rows.filter(r=>r.event==="item/completed"&&["commandExecution","fileChange","mcpToolCall","webSearch","dynamicToolCall","collabAgentToolCall","subAgentActivity","imageView","imageGeneration","sleep"].includes(r.kind));
  const compacted=new Set(rows.filter(r=>r.event==="thread/compacted"||r.event==="item/completed"&&r.kind==="contextCompaction").map(r=>r.turn));
  return !!iso?.externalWorker&&iso.localCommandBlocked&&iso.privateReadDenied&&iso.workspaceWriteAllowed&&iso.externalNetworkDenied&&iso.shellSecretEnvironmentExcluded&&
   !!metrics.successfulCommands&&metrics.successfulCommands===result.trace.successfulCommands&&metrics.acoCalls===result.trace.acoCalls&&
   completedItems.length===result.trace.toolCalls&&compacted.size===result.trace.observedCompactions&&
   (candidate?iso.outputTokenLimit===queuedOutputTokenLimit:iso.outputTokenLimit===undefined)&&
   (result.slot.arm==="B"?["remember","checkpoint","retrieve"].every(t=>allowed.has(t)):!tools.length&&iso.mcpTools?.length===0&&!iso.skill);
 }catch{return false;}
}
