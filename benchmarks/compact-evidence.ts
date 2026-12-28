import { readFileSync } from "node:fs";
import {join} from "node:path";
import {sha256} from "./live-runner";
// Only reuse an attested user report for the identical model, store and CLI hashes.
export function validateCompactEvidence(r:any,model:string,root:string){
  const hash=(file:string)=>sha256(readFileSync(join(root,file)));
  return r?.model===model&&r.candidateStoreSha256===hash("store.ts")&&r.cliSha256===hash("cli.ts")&&
    r.completedBefore===true&&r.observedCompaction===true&&r.completedAfter===true&&r.usedMcp===true&&
    r.exactEvidence===true&&r.unexpectedToolCalls===0&&r.passed===true;
}
