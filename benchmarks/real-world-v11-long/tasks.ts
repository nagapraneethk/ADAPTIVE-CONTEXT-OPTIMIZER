import {createHash} from "node:crypto";
import {conciseGuidance} from "../../v1.1/controller";
import {longWorkloads} from "./workloads";
export type Task={id:string;kind:string;source:string;edit:string[];requirement:string;stages:string[];fixtureId?:string;compactBefore?:number};
export type Arm="A"|"B"|"C";
export type Cohort="pilot"|"extended"|"full"|"long";
export type Slot={id:string;task:string;pair:number;arm:Arm};
export const tasks:Task[]=longWorkloads.map(w=>({id:w.id,kind:"staged multi-module feature",source:w.source,edit:w.edit,requirement:w.requirement,stages:w.stages.map(s=>s.instruction)}));
export const activeArm=(_task:Task,arm:Arm):Arm=>arm==="B"?"B":"A";
export function plan(cohort:Cohort):Slot[]{
 const result:Slot[]=[];
 const permutations:Arm[][]=[["A","B","C"],["B","C","A"],["C","A","B"],["A","C","B"],["C","B","A"],["B","A","C"]];
 for(let pair=1;pair<=(cohort==="pilot"||cohort==="extended"?1:3);pair++){
  for(const t of (cohort==="pilot"?tasks.slice(0,1):tasks)){
   for(const arm of permutations[(tasks.indexOf(t)+(pair-1)*2)%6])result.push({id:t.id+"."+pair+"."+arm,task:t.id,pair,arm});
  }
 }
 return result;
}
export function handoff(task:Task,pair:number){
 return createHash("sha256").update(task.id+":"+pair).digest("hex").slice(0,20);
}
export function initial(task:Task,slot:Slot){
 return [task.requirement,"Allowed source changes: "+task.edit.join(", ")+".",
  "Use only the local workspace and installed Bun. Each stage adds a real requirement. Implement and validate each stage without modifying tests, configuration, or unrelated source. No network or delegation.",
  "Continuity phrase: "+handoff(task,slot.pair)+". Keep it out of repository files. End the last response with it on a line of its own."].join("\n");
}
export function stageInstruction(task:Task,stage:number){
 return "Stage "+(stage+1)+"/"+task.stages.length+": "+task.stages[stage]+"\nValidate all requirements through this stage with bun run public-check.ts "+(stage+1)+
  (stage===task.stages.length-1?". Finish with the continuity phrase.":".");
}
export function prompt(task:Task,slot:Slot,stage:number){
 const setup=stage===0?initial(task,slot)+"\n":"";
 const integration=stage===0?(slot.arm==="B"?"\nUse $adaptive-context-optimizer and its released guidance with task ID benchmark-task. Record a pertinent finding with remember, checkpoint useful state at a natural handoff and use retrieve to verify the recorded finding.":slot.arm==="C"?"\n"+conciseGuidance:""):"";
 return setup+(slot.arm==="C"?stageInstruction(task,stage).replace("public-check.ts "+(stage+1),"public-check.ts "+(stage+1)+" --compact"):stageInstruction(task,stage))+integration;
}
