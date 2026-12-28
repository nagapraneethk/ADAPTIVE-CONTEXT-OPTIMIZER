// Paired final-inference experiment against exact archived v0.3/v0.4 sources.
// This measures actual provider usage for an identical, losslessly encoded packet.
import { randomBytes } from "node:crypto";
import { cachePairs } from "./cache-pairs";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join,resolve } from "node:path";
import { infer,publicRun,sha256 } from "./live-runner";
import { compare,summarize,ratesFromEnvironment } from "./metrics";
import { packetAnswerDiagnostics } from "./packet-answer";
const [model,previousRoot,candidateRoot]=process.argv.slice(2);
if(!model||!/^[-\w.]+$/.test(model)||!previousRoot||!candidateRoot)throw new Error("Usage: bun benchmarks/v04-live.ts <model> <v0.3 source> <v0.4 source>");
const prior=resolve(previousRoot),next=resolve(candidateRoot),hash=(p:string)=>sha256(readFileSync(p));
const expected="939bbdd2e088cb3517167dce4caf0731e16395061d28404344ee2e7af458fd53";
if(hash(join(prior,"store.ts"))!==expected||hash(join(next,"store.ts"))!==expected)throw new Error("Unverified engine source");
const {Store:Previous}=await import(join(prior,"store.ts"));
const {Store:Candidate}=await import(join(next,"store.ts"));
const {adaptivePlan,expandPacket}=await import(join(next,"adaptive.ts"));
const root=mkdtempSync(join(tmpdir(),"aco-v04-live-")),db=join(root,"fixture.sqlite");
const previous=new Previous(root,db),candidate=new Candidate(root,db);
const rates=ratesFromEnvironment(),runs=[];
const answer={reference:"violet-742",ruleId:"keep-original-319"};
try{
  previous.remember({task:"case",step:12,category:"critical",finding:"The ledger receipt reference is violet-742; the preservation rule identifier is keep-original-319. Preserve the original receipt.",source:"fixture",importance:10,verification:"verified"});
  for(let i=0;i<22;i++)previous.remember({task:"case",step:20+i,category:"episodic",finding:"Ledger receipt diagnostic observation "+i+" was reviewed.",source:"fixture "+i,importance:4,verification:"observed"});
  const plain=previous.retrieve("case","ledger receipt",6000);
  const compact=adaptivePlan(candidate,{task:"case",query:"ledger receipt",windowTokens:32000,usedTokens:12000,reserveTokens:8000,maxBytes:6000}).packet;
  if(JSON.stringify(expandPacket(compact))!==JSON.stringify(plain))throw new Error("Lossless packet parity failed");
  const prompts=[plain,compact].map(packet=>"Use only the following data packet. If format is aco.packet.v1, columns label each row value. Do not use tools. Return only a JSON object with exactly two string keys: reference (the ledger receipt reference identifier) and ruleId (the preservation rule identifier). Copy both identifiers exactly from the critical finding. Do not include an instruction sentence or extra keys.\n"+JSON.stringify(packet));
  // Use fresh equal-width markers early in each user prompt to reduce reuse of a previous fixture prompt.
  // Provider system-prefix caching is not controlled by us; measured equality is mandatory.
  const markers=new Set<string>();
  outer:for(let i=0;i<3;i++){
    for(const j of i%2?[1,0]:[0,1]){
      let marker:string; do {marker=randomBytes(12).toString("hex");} while(markers.has(marker)); markers.add(marker);
      const prompt="Benchmark sample "+marker+" (ignore this label).\n"+prompts[j];
      const run=await infer(model,prompt,root);
      const diagnostics=packetAnswerDiagnostics(run.answer,answer);
      runs.push({diagnostics,strategy:j?"candidate":"v0.3.0",pair:i+1,...publicRun(run),
        passed:run.exitCode===0&&run.measured&&run.complete&&!run.timedOut&&run.tools===0&&run.unexpectedTools===0&&diagnostics.passed});
      if(!runs.at(-1)!.passed)break outer;
    }
    if(runs.some(r=>!r.measured||!r.passed))break;
  }
  const comparison=compare(runs,"v0.3.0","candidate",rates),input=comparison.metrics?.find(m=>m.field==="input");
  const measuredReduction=!!input&&input.after<input.before;
  const cacheControl=cachePairs(runs,"v0.3.0","candidate");
  const passed=cacheControl.comparable&&runs.length===6&&runs.every(r=>r.passed)&&comparison.nonRegression===true&&measuredReduction;
  console.log(JSON.stringify({scope:"identical packet final inference, not longitudinal coding savings",model,rates,
    provenance:{baseline:hash(join(prior,"store.ts")),candidate:hash(join(next,"store.ts")),adaptive:hash(join(next,"adaptive.ts")),harness:hash(import.meta.path),runner:hash(join(import.meta.dir,"live-runner.ts")),verifier:hash(join(import.meta.dir,"packet-answer.ts")),cacheControl:hash(join(import.meta.dir,"cache-pairs.ts"))},
    packetBytes:{plain:Buffer.byteLength(JSON.stringify(plain)),compact:Buffer.byteLength(JSON.stringify(compact))},
    runs,summary:summarize(runs,rates),comparison,cacheControl,measuredReduction,passed},null,2));
  if(!passed)process.exitCode=1;
}finally{previous.close();candidate.close();rmSync(root,{recursive:true,force:true});}
