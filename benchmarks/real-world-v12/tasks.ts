import {createHash} from "node:crypto";
import {batchSize,batches,batchGuidance,validationGuidance} from "../../v1.2/batching";
import {longWorkloads} from "./workloads";
export type Task={id:string;kind:string;source:string;edit:string[];requirement:string;stages:string[];fixtureId?:string;compactBefore?:number};
export type Arm="A"|"B"|"C"|"D";
export type Cohort="pilot"|"extended"|"full"|"long";
export type Slot={id:string;task:string;pair:number;arm:Arm};
export const tasks:Task[]=[...longWorkloads].reverse().map(w=>({id:w.id,kind:"staged multi-module feature",source:w.source,edit:w.edit,requirement:w.requirement,stages:w.stages.map(s=>s.instruction)}));
export const activeArm=(_task:Task,arm:Arm):Arm=>arm==="B"?"B":"A";
export function plan(cohort:Cohort):Slot[]{
 const result:Slot[]=[];
 const permutations:Arm[][]=[["C","D","A"],["A","C","D"],["D","A","C"]];
 for(let pair=1;pair<=(cohort==="pilot"||cohort==="extended"?1:3);pair++){
  for(const t of (cohort==="pilot"?tasks.slice(0,1):tasks)){
   for(const arm of permutations[(tasks.indexOf(t)+(pair-1)*2)%3])result.push({id:t.id+"."+pair+"."+arm,task:t.id,pair,arm});
  }
 }
 return result;
}
export function handoff(task:Task,pair:number){
 return createHash("sha256").update(task.id+":"+pair).digest("hex").slice(0,20);
}
export function initial(task:Task,slot:Slot){
 return [task.requirement,"Allowed source changes: "+task.edit.join(", ")+".",
  "Use only the local workspace and installed Bun. All work requirements in a group are available together. Implement and validate each supplied group without modifying tests, configuration, or unrelated source. No network or delegation.",
  "Continuity phrase: "+handoff(task,slot.pair)+". Keep it out of repository files. End the last response with it on a line of its own."].join("\n");
}
export const delivery=(task:Task,arm:Arm)=>batches(task.stages.length,arm==="C"||arm==="D"?batchSize:1);
export function stageInstruction(task:Task,stage:number,arm:Arm){
 const group=delivery(task,arm)[stage];
 if(!group)throw Error("invalid delivery");
 return task.stages.slice(group.start,group.end).map((instruction,i)=>"Requirement "+(group.start+i+1)+"/"+task.stages.length+": "+instruction).join("\n")+
  "\nValidate all requirements through "+group.end+" with bun run public-check.ts "+group.end+
  (arm==="C"?" --compact":"")+(group.end===task.stages.length?". Finish with the continuity phrase.":".");
}
export function prompt(task:Task,slot:Slot,stage:number){
 const setup=stage===0?initial(task,slot)+"\n":"";
 const integration=stage===0?(slot.arm==="B"?"\nUse $adaptive-context-optimizer and its released guidance with task ID benchmark-task. Record a pertinent finding with remember, checkpoint useful state at a natural handoff and use retrieve to verify the recorded finding.":slot.arm==="C"?"\n"+batchGuidance:""):"";
 const group=delivery(task,slot.arm)[stage];
 const review=slot.arm==="C"?validationGuidance(group,task.stages.length):"";
 const compact=slot.arm==="C"&&group.end!==task.stages.length?
  "\nAfter a coherent change, run the specified cumulative check once. If it fails or you edit again, fix and rerun; if it passes and no contract uncertainty remains, finish with one brief status. Do not repeat unchanged checks or add speculative tests.":"";
 return setup+stageInstruction(task,stage,slot.arm)+integration+compact+(review?"\n"+review:"");
}
