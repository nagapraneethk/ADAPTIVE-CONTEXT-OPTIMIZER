// ACO queued-work controller. Never combine requirements which have not arrived,
// or requests separated by a user approval, dependency, or external side effect.
export const batchSize=4;
// This queued profile is distinct from historical controller profiles.
// The native cap limits each returned tool result, not test scope or source access.
export const queuedOutputTokenLimit=1024;
export const queuedReadByteTarget=2400;
export type Batch={start:number;end:number};
export function batches(stages:number,width:number):Batch[]{
 if(!Number.isSafeInteger(stages)||stages<1||!Number.isSafeInteger(width)||width<1||width>8)throw Error("invalid-batch");
 const result:Batch[]=[];
 for(let start=0;start<stages;start+=width)result.push({start,end:Math.min(stages,start+width)});
 return result;
}
export type QueuedRequirement={ready:boolean;barrier?:boolean};
export function nextReadyBatch(queue:readonly QueuedRequirement[],width=batchSize){
 if(!Number.isSafeInteger(width)||width<1||width>8)throw Error("invalid-batch");
 let end=0;
 while(end<queue.length&&end<width&&queue[end].ready){
  if(queue[end].barrier){if(end===0)end=1;break;}
  end++;
 }
 return end;
}
export const batchGuidance="Use known code and the delivered contract. Combine related edits across files; make one cumulative check after the coherent edit rather than repeatedly checking unchanged code. Read missing or uncertain ranges together (bun run read-batch.ts --max-bytes="+queuedReadByteTarget+" path:START:END); narrow if oversized. Do not reread unchanged code, print whole diffs, or repeat successful checks solely for confirmation. Inspect changed branches for correctness; preserve full failure logs and retrieve exact details if output is truncated. Fix discrepancies, rerun validation after changes, and never skip required source or checks. No routine progress narration; final response one brief status unless a checkpoint, failure or final continuity phrase requires more.";

export type StageReceipt={event?:string;kind?:string;status?:string|null;exitCode?:number|null};
export function cleanPriorStage(receipts:readonly StageReceipt[]):boolean {
 const tools=receipts.filter(r=>r.event==="item/completed"&&["commandExecution","fileChange"].includes(r.kind??""));
 return tools.some(r=>r.kind==="commandExecution"&&r.status==="completed"&&r.exitCode===0)&&
  tools.every(r=>r.status==="completed"&&(r.kind!=="commandExecution"||r.exitCode===0))&&
  !receipts.some(r=>r.event==="error"||r.event==="thread/compacted"||r.event==="item/completed"&&r.kind==="contextCompaction");
}
export type QueuedEffort={effort:"low"|"medium";reason:"control"|"boundary"|"uncertain-prior"|"high-risk"|"routine"};
// A conservative heuristic, not a correctness guarantee. No private cases or task IDs
// influence the choice. Unknown or risky transitions retain the control effort.
export function queuedEffort(candidate:boolean,group:Batch,total:number,requirements:readonly string[],prior:readonly StageReceipt[],handoff:boolean):QueuedEffort {
 if(!candidate)return {effort:"medium",reason:"control"};
 if(group.start===0||group.end===total||handoff)return {effort:"medium",reason:"boundary"};
 if(!cleanPriorStage(prior))return {effort:"medium",reason:"uncertain-prior"};
 if(requirements.length!==group.end-group.start||requirements.some(r=>!r.trim()||
   /traversal|security|unsafe|malformed|injection|precondition|if-match|if-range|etag|304|raw (?:byte|target)|multibyte|cross[- ]|integrat|audit|review|separate|move [a-z]+ into|compatib|concurren|atomic|transaction|credential|permission/i.test(r)))
  return {effort:"medium",reason:"high-risk"};
 return {effort:"low",reason:"routine"};
}


// A final review belongs to the existing last delivery turn, never an extra user turn.
// Derive it solely from the public task contract; no grader feedback or hidden inputs.
export const finalReviewGuidance = "Audit the integrated code against all delivered requirements, using known edits and reading only uncertain branches. Check boundaries, invalid input and cross-module interactions where relevant. Exercise at least one fresh high-risk case derived from the stated requirements in a concise inline check; no permanent test files. Fix discrepancies, run cumulative validation after the last edit, retain exact failures, and do not modify supplied tests or omit correctness checks.";
export function validationGuidance(group:Batch, total:number):string {
 if(!Number.isSafeInteger(total)||total<1||!Number.isSafeInteger(group.start)||!Number.isSafeInteger(group.end)||group.start<0||group.end<=group.start||group.end>total)throw Error("invalid-validation-boundary");
 return group.end===total?finalReviewGuidance:"";
}
