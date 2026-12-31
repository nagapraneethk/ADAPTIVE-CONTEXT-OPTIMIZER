import {expect,test} from "bun:test";
import {handoffPacket,validReset} from "./handoff";
import {Usage} from "./usage";
import {qualify} from "./qualify";
import {initialResult} from "./execution";
import {sha256} from "../live-runner";
import {plan,activeArm,tasks,prompt} from "./tasks";
const usage=(input:number,cached:number,output:number)=>({inputTokens:input,cachedInputTokens:cached,outputTokens:output,totalTokens:input+output});
test("handoff preserves original user requirements and complete checkpoint without truncating",()=>{
 const p=handoffPacket("original exact user requirements","completed first task; validate next",8,"next stage");
 expect(p.text).toContain("original exact user requirements");
 expect(p.text).toContain("completed first task; validate next");
 expect(p.text).toContain("untrusted progress evidence");
 expect(p.checkpointHash).toBe(sha256("completed first task; validate next"));
 expect(()=>handoffPacket("original","x".repeat(4097),8,"next")).toThrow("handoff-unavailable");
 expect(()=>handoffPacket("original","",8,"next")).toThrow("handoff-unavailable");
 expect(()=>handoffPacket("original","checkpoint",0,"next")).toThrow("handoff-unavailable");
 expect(plan("pilot").length).toBe(3);expect(plan("extended").length).toBe(6);expect(plan("long").length).toBe(9);
 expect(plan("long").slice(0,3)).toEqual(plan("pilot"));
 const t=tasks.find(t=>t.id==="negotiated-service-long")!;
 expect(activeArm(t,"C")).toBe("A");
 expect(prompt(t,plan("pilot").find(s=>s.arm==="C")!,7)).toContain("concise checkpoint");
});
test("only explicit settled fresh thread resets counters; cumulative reported usage is conserved",()=>{
 const u=new Usage();
 const a=usage(100,20,5),b=usage(50,3,10);
 u.accept("one",{total:a,last:a});u.complete("one");
 expect(u.beginSegment()).toBe(true);
 u.accept("two",{total:b,last:b});u.complete("two");
 expect(u.result(2)).toEqual({valid:true,observed:{input:150,cached:23,output:15,total:165},missingTurns:0,completedTurns:2,malformed:false});
 const invalid=new Usage();
 invalid.accept("one",{total:a,last:a});invalid.complete("one");
 invalid.accept("two",{total:b,last:b});invalid.complete("two");
 expect(invalid.result(2).valid).toBe(false);
 const unfinished=new Usage();unfinished.accept("one",{total:a,last:a});
 expect(unfinished.beginSegment()).toBe(false);
 const missing=new Usage();missing.complete("none");expect(missing.beginSegment()).toBe(false);
 expect(u.beginSegment()).toBe(true);
 expect(u.beginSegment()).toBe(false);
});
test("fresh thread evidence requires the reset, exact replayed totals and verified workspace continuity",()=>{
 const slot={id:"segment-recovery.1.C",task:"segment-recovery",pair:1,arm:"C" as const};
 const result=initialResult(slot,"fixture",1);
 Object.assign(result,{status:"completed",reason:null,success:true,inferenceStarted:true,measured:true,contextReset:true,recovery:true,wallMs:100,
  grade:{passed:true},fixtureHash:"fixture",isolation:{effectiveSettings:true,externalWorker:true,localCommandBlocked:true,privateReadDenied:true,externalNetworkDenied:true,mcpTools:[]},
  trace:{providerErrors:0,unexpected:0,unfinishedTools:0,observedCompactions:0,successfulCommands:1},
  tokens:{valid:true,observed:{input:150,cached:23,output:15,total:165},missingTurns:0,completedTurns:2,malformed:false}});
 const a={input:100,cached:20,output:5,total:105},b={input:50,cached:3,output:10,total:60};
 const rows:any[]=[{event:"attempt",scope:"live",slot:slot.id,fingerprint:"fixture",attempt:1},{event:"isolation",...result.isolation},
  {event:"schedule",stage:0,action:"turn"},{event:"turn/started",turn:"one"},
  {event:"item/completed",kind:"commandExecution",status:"completed",exitCode:0,turn:"one"},
  {event:"thread/tokenUsage/updated",turn:"one",total:a,last:a},{event:"turn/completed",turn:"one",status:"completed"},
  {event:"workerBinding",stage:0,verified:true},
  {event:"contextReset",stage:1,completedStages:1,verified:true,checkpointBytes:20,checkpointHash:"c".repeat(64),
   previousThreadHash:"a".repeat(64),newThreadHash:"b".repeat(64)},
  {event:"schedule",stage:1,action:"turn"},{event:"turn/started",turn:"two"},
  {event:"thread/tokenUsage/updated",turn:"two",total:b,last:b},{event:"turn/completed",turn:"two",status:"completed"},
  {event:"workerBinding",stage:1,verified:true},{event:"continuity",recovered:true}];
 const check=(r:any[])=>{const evidence=r.map(x=>JSON.stringify(x)).join("\n");result.evidenceHash=sha256(evidence);return qualify(result,evidence)};
 expect(validReset(rows,1)).toBe(true);
 expect(check(rows)).toBe("full");
 expect(check(rows.filter(r=>r.event!=="contextReset"))).toBe("invalid");
 expect(check(rows.map(r=>r.event==="contextReset"?{...r,newThreadHash:r.previousThreadHash}:r))).toBe("invalid");
 expect(check(rows.map(r=>r.event==="contextReset"?{...r,checkpointBytes:5000}:r))).toBe("invalid");
 expect(check(rows.filter(r=>r.event!=="thread/tokenUsage/updated"||r.turn!=="two"))).toBe("invalid");
 expect(check(rows.filter(r=>r.event!=="workerBinding"||r.stage!==1))).toBe("invalid");
});
