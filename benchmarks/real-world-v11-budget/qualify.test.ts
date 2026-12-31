import { expect,test } from "bun:test";
import { qualify } from "./qualify";
import { initialResult } from "./execution";
import { plan } from "./tasks";
import { sha256 } from "../live-runner";

test("candidate may skip memory but cannot skip successful boundary, metering, isolation, and recovery",()=>{
  const slot=plan("pilot").find(s=>s.task==="segment-recovery"&&s.arm==="C")!;
  const result=initialResult(slot,"fixture",1);
  Object.assign(result,{status:"completed",reason:"usage-incomplete",success:true,inferenceStarted:true,recovery:true,wallMs:100,
    grade:{passed:true},fixtureHash:"fixture-hash",isolation:{externalWorker:true,localCommandBlocked:true,privateReadDenied:true,externalNetworkDenied:true,mcpTools:["memory"],outputTokenLimit:4096},
    trace:{providerErrors:0,unexpected:0,unfinishedTools:0,observedCompactions:1,successfulCommands:1},
    tokens:{valid:false,observed:{input:150,cached:40,output:10,total:160},missingTurns:1,completedTurns:3,malformed:false}});
  const first={input:100,cached:20,output:5,total:105},second={input:50,cached:20,output:5,total:55};
  const rows:any[]=[
    {event:"attempt",scope:"live",fingerprint:"fixture",slot:slot.id,attempt:1},
    {event:"isolation",...result.isolation},
    {event:"schedule",action:"turn",stage:0},{event:"turn/started",turn:"first"},
    {event:"item/completed",kind:"commandExecution",status:"completed",exitCode:0,turn:"first"},
    {event:"thread/tokenUsage/updated",turn:"first",total:first,last:first},
    {event:"turn/completed",turn:"first",status:"completed"},{event:"workerBinding",stage:0,verified:true},
    {event:"schedule",action:"compact",stage:1},{event:"turn/started",turn:"compact"},
    {event:"item/started",kind:"contextCompaction",turn:"compact",item:"c"},
    {event:"thread/tokenUsage/updated",turn:"compact",total:first,last:null,contextEstimateTokens:1500},
    {event:"item/completed",kind:"contextCompaction",turn:"compact",item:"c"},
    {event:"turn/completed",turn:"compact",status:"completed"},
    {event:"schedule",action:"turn",stage:1},{event:"turn/started",turn:"second"},
    {event:"thread/tokenUsage/updated",turn:"second",total:result.tokens.observed,last:second},
    {event:"turn/completed",turn:"second",status:"completed"},{event:"workerBinding",stage:1,verified:true},
    {event:"continuity",recovered:true}
  ];
  function check(events:any[]){
    const text=events.map(x=>JSON.stringify(x)).join("\n");
    result.evidenceHash=sha256(text);
    return qualify(result,text);
  }
  expect(check(rows)).toBe("unmetered-compaction");
  expect(check(rows.filter(r=>r.event!=="thread/tokenUsage/updated"||r.turn!=="second"))).toBe("invalid");
  expect(check(rows.filter(r=>r.kind!=="contextCompaction"))).toBe("invalid");
  expect(check(rows.filter(r=>r.event!=="continuity"))).toBe("invalid");
  expect(check(rows.filter(r=>r.event!=="workerBinding"||r.stage!==1))).toBe("invalid");
  expect(check(rows.map(r=>r.turn==="compact"&&r.contextEstimateTokens?{...r,contextEstimateTokens:undefined}:r))).toBe("invalid");
  expect(check([...rows,{event:"error"}])).toBe("invalid");
  expect(check(rows.map(r=>r.event==="isolation"?{...r,mcpTools:["retrieve"]}:r))).toBe("invalid");
  result.success=false;
  expect(check(rows)).toBe("invalid");
});
