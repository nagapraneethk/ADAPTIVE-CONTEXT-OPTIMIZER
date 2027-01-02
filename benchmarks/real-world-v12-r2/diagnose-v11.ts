// Offline only. Derive the v1.2 startup hypothesis from archived, hash-bound v1.1 receipts.
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {sha256} from "../live-runner";
import {qualify} from "../real-world-v11-batched/qualify";
import {summary} from "../real-world-v11-batched/main";
const dir=join(import.meta.dir,"../results/v1.1.0-extended");
const manifest=JSON.parse(readFileSync(join(dir,"manifest.json"),"utf8"));
const report=JSON.parse(readFileSync(join(dir,"report-extended.json"),"utf8"));
const {fingerprint,...metadata}=manifest;
if(sha256(JSON.stringify(metadata))!==fingerprint||JSON.stringify(summary(dir,manifest,"extended"))!==JSON.stringify(report))
 throw Error("Archived cohort could not be reproduced");
const rows=report.rows.filter((r:any)=>r.slot.task==="download-integration"&&["C","D"].includes(r.slot.arm)).map((r:any)=>{
 const last=r.attempts.at(-1);
 const evidence=readFileSync(join(dir,"runs",r.slot.id,String(last.attempt),"codex.sanitized.jsonl"),"utf8");
 if(qualify(last,evidence)!=="full")throw Error("Invalid retained result");
 const events=evidence.trim().split("\n").map(line=>JSON.parse(line));
 const first=events.findIndex(e=>e.event==="stageEvidence");
 if(first<0||events[first].stage!==0)throw Error("First stage unavailable");
 const commands=events.filter(e=>e.event==="item/completed"&&e.kind==="commandExecution");
 const initialCommands=events.slice(0,first).filter(e=>e.event==="item/completed"&&e.kind==="commandExecution");
 return {arm:r.slot.arm,attempt:last.attempt,wallMs:last.wallMs,firstStageMs:events[first].elapsedMs,
  remainingMs:last.wallMs-events[first].elapsedMs,firstStageCommands:initialCommands.length,
  firstStageFailedCommands:initialCommands.filter(e=>e.exitCode!==0).map(e=>e.exitCode),
  commandDurationMs:commands.every(e=>Number.isFinite(e.durationMs))?commands.reduce((a,b)=>a+b.durationMs,0):null,
  gradeMs:last.gradeMs};
});
const c=rows.find((r:any)=>r.arm==="C"),d=rows.find((r:any)=>r.arm==="D");
console.log(JSON.stringify({inferenceStarted:false,rows,wallGapMs:c.wallMs-d.wallMs,firstStageGapMs:c.firstStageMs-d.firstStageMs,
 laterGapMs:c.remainingMs-d.remainingMs,interpretation:"The first-stage gap exceeds the total wall-time gap. Both arms saw exit 127. Sanitized receipts do not establish the cause of provider latency; startup orientation is a hypothesis, not a measured v1.2 improvement."},null,2));
