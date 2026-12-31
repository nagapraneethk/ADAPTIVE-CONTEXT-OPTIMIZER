import {test,expect} from "bun:test";
import {startupTools,parseCapabilities,startupGuidance,startupByteLimit} from "../bootstrap";
import {tasks,plan,delivery,prompt} from "../../benchmarks/real-world-v12/tasks";
import {tasks as oldTasks,prompt as oldPrompt} from "../../benchmarks/real-world-v11-batched/tasks";
import {bootstrapFor} from "../../benchmarks/real-world-v12/bootstrap";
const input=startupTools.map(name=>name+"="+(name==="rg"||name==="git"?"0":"1")).join("\n");
const capabilities=parseCapabilities(input);
test("startup uses exact verified allowlisted capabilities, no unsafe or hidden-dot paths, explicit omissions",()=>{
 const paths=["index.js","lib/range.js","README.md",".env",".private/secret.js","../escape.js","bad\nmessage.js","index.js","package.json"];
 const text=startupGuidance(paths,capabilities);
 expect(text).toContain("unavailable: git, rg");
 expect(text).toContain("index.js, lib/range.js, package.json");
 expect(text).not.toContain("secret");
 expect(text).not.toContain("escape");
 expect(text).not.toContain("message.js");
 expect(text).toContain("Omitted: 0.");
 expect(startupGuidance(paths.reverse(),capabilities)).toBe(text);
 const large=startupGuidance(Array.from({length:200},(_,i)=>"lib/"+i+"-".repeat(25)+"file.js"),capabilities);
 expect(Buffer.byteLength(large)).toBeLessThanOrEqual(startupByteLimit);
 expect(large).not.toContain("Omitted: 0.");
 expect(()=>parseCapabilities(input+"\nextra=1")).toThrow();
 expect(()=>parseCapabilities(input.replace("bun=1","bun=0"))).toThrow();
 expect(()=>startupGuidance([], {...capabilities,rg:"yes"} as any)).toThrow();
});
test("regression workload first; all C/D batches, control prompts, and task requirements remain identical",()=>{
 expect(plan("pilot")[0].task).toBe("download-integration");
 expect(plan("pilot").map(s=>s.arm)).toEqual(["C","D","A"]);
 for(const task of tasks){
  const old=oldTasks.find(t=>t.id===task.id)!;
  expect(task).toEqual(old);
  expect(delivery(task,"C")).toEqual(delivery(task,"D"));
  for(const arm of ["A","D","C"] as const){
   const slot={id:task.id+".1."+arm,task:task.id,pair:1,arm};
   for(let i=0;i<delivery(task,arm).length;i++)expect(prompt(task,slot,i)).toBe(oldPrompt(old,slot,i));
  }
  expect(bootstrapFor(task,capabilities)).not.toContain("hidden");
 }
});
