// Credential-free replay of retained attempts, never executes saved model code on the host.
// Hidden inputs and exact responses stay in the controller; print only aggregate diagnostics.
import { readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { sha256 } from "../live-runner";
import { options } from "./config";
import { inspect } from "./container";
import { isolatedCases } from "./execution";
import { gradeCases, groupsFor, type Observation } from "./verification";
import { observationMatches } from "./public-validation";
import { conditionalAssetMetadataChecks } from "./workloads";
import { inventory } from "./workspace";
import { tasks } from "./tasks";
import type { Check } from "./public-cases";

export function missingConditionalRangeHeader(check:Check, result:Observation|undefined){
 if(check.op!=="http"||!result||result.error||!Array.isArray(result.value)||result.value[0]!==304)return false;
 const fields=check.args.slice(4) as string[];
 const keys=fields.filter(f=>!f.startsWith("@"));
 const header=keys.indexOf("accept-ranges");
 if(header<0)return false;
 const bodyCount=fields.includes("@body64")||!fields.some(f=>f.startsWith("@"))?1:0;
 const index=1+bodyCount+header;
 if(result.value[index]!==null)return false;
 const value=[...result.value];value[index]="bytes";
 return observationMatches(check,{value});
}
async function diagnose(input:string){
 const attempt=realpathSync(input), root=dirname(dirname(dirname(attempt)));
 const result=JSON.parse(readFileSync(join(attempt,"result.json"),"utf8"));
 const manifest=JSON.parse(readFileSync(join(root,"manifest.json"),"utf8"));
 const evidence=readFileSync(join(attempt,"codex.sanitized.jsonl"),"utf8");
 const milestone=evidence.trim().split("\n").map(line=>JSON.parse(line)).filter(e=>e.event==="stageEvidence").at(-1);
 const work=join(attempt,"work");
 if(result.slot?.task!=="download-integration"||result.status!=="failed"||result.slot.id!==basename(dirname(attempt))||String(result.attempt)!==basename(attempt)||result.fingerprint!==manifest.fingerprint||sha256(evidence)!==result.evidenceHash||!milestone||sha256(JSON.stringify(inventory(work)))!==milestone.treeHash)throw Error("Retained attempt identity or worktree not verified");
 const config=options({ACO_RW_MODEL:manifest.model,ACO_RW_IMAGE:manifest.imageID});
 const runtime=await inspect(config);
 if(runtime.imageID!==manifest.imageID||runtime.versions!==manifest.versions)throw Error("Retained Docker runtime mismatch");
 const hidden=groupsFor(tasks.find(t=>t.id==="download-integration")!)[1][1];
 const held=await isolatedCases(config,work,hidden);
 const publicRows=await isolatedCases(config,work,conditionalAssetMetadataChecks);
 const hiddenGrade=gradeCases(hidden,held),metadataGrade=gradeCases(conditionalAssetMetadataChecks,publicRows);
 const missingHidden=Array.isArray(held)?hidden.filter((c,i)=>missingConditionalRangeHeader(c,held[i])).length:0;
 const missingPublic=Array.isArray(publicRows)?conditionalAssetMetadataChecks.filter((c,i)=>missingConditionalRangeHeader(c,publicRows[i])).length:0;
 const original=result.grade?.results?.hidden;
 const confirmed=hiddenGrade.valid&&metadataGrade.valid&&original?.valid&&hiddenGrade.passed===original.passed&&hiddenGrade.total===original.total&&hiddenGrade.total-hiddenGrade.passed===1&&missingHidden===1&&missingPublic===conditionalAssetMetadataChecks.length&&sha256(JSON.stringify(inventory(work)))===milestone.treeHash;
 return {cohort:basename(root),slot:result.slot.id,attempt:result.attempt,retainedIntegrity:true,hiddenGrade,metadataGrade,missingRangeHeaderInHeldOutFailure:missingHidden===1,publicMissingRangeHeader:missingPublic,confirmed};
}
if(import.meta.main){
 const args=Bun.argv.slice(2);
 if(args.includes("--help")){console.log("Usage: bun diagnose-retained.ts <saved-attempt-directory> [...] (Docker; no inference)");}
 else try{
  if(!args.length)throw Error("Provide retained attempt directories");
  const rows=[];for(const path of args)rows.push(await diagnose(path));
  const passed=rows.every(row=>row.confirmed);console.log(JSON.stringify({inferenceStarted:false,passed,rows},null,2));
  if(!passed)process.exitCode=1;
 }catch(error){console.error(error instanceof Error?error.message:"Retained diagnostic failed");process.exitCode=1;}
}
