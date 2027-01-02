// Read-only, receipt-derived phase diagnostics. No inference, source changes, or regrading.
import {readFileSync,realpathSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
export function stageMetrics(receipt:string){
 const rows=receipt.trim().split('\n').map(x=>JSON.parse(x));let start=0,elapsed=0,tokens=0;const stages=[];
 for(let i=0;i<rows.length;i++){const r=rows[i];if(r.event!=='stageEvidence')continue;
  const chunk=rows.slice(start,i+1);if(chunk.some(x=>x.event==='contextReset'))throw Error('Unsegmented context reset; cannot compare cumulative counters');
  const latest=chunk.filter(x=>x.event==='thread/tokenUsage/updated').at(-1)?.total?.total;
  if(!Number.isSafeInteger(latest)||latest<tokens||!Number.isFinite(r.elapsedMs)||r.elapsedMs<elapsed||r.stage!==stages.length)throw Error('Invalid stage receipt');
  const commands=chunk.filter(x=>x.event==='item/completed'&&x.kind==='commandExecution'),edits=chunk.filter(x=>x.event==='item/completed'&&x.kind==='fileChange');
  const schedule=chunk.find(x=>x.event==='schedule');stages.push({stage:r.stage,wallMs:r.elapsedMs-elapsed,tokens:latest-tokens,commands:commands.length,edits:edits.length,operations:commands.length+edits.length,failedCommands:commands.filter(x=>x.exitCode!==0).length,promptBytes:schedule?.promptBytes??null,effort:schedule?.reasoning?.effort??null});start=i+1;elapsed=r.elapsedMs;tokens=latest;
 }return stages;
}
export async function diagnose(checkout:string,evidence:string){
 const root=realpathSync(checkout),dir=realpathSync(evidence);if(existsSync(join(dir,'.lock')))throw Error('Benchmark active');
 const saved=JSON.parse(readFileSync(join(dir,'manifest.json'),'utf8'));const {fingerprint,...metadata}=saved;if(sha(JSON.stringify(metadata))!==fingerprint)throw Error('Manifest hash mismatch');
 const native=join(root,'benchmarks','real-world-v12');const {manifest}=await import(join(native,'records.ts'));const {options}=await import(join(native,'config.ts'));const {summary}=await import(join(native,'main.ts'));
 if(JSON.stringify(manifest({...options({}),...saved.config},saved.imageID,saved.versions))!==JSON.stringify(saved))throw Error('Source mismatch');
 const report=summary(dir,saved,'long');if(JSON.stringify(report)!==JSON.stringify(JSON.parse(readFileSync(join(dir,'report-long.json'),'utf8')))||report.qualified!==18)throw Error('Retained report not fully verified');
 const pairs=[];for(const g of report.groups){const arms:any={};for(const arm of ['C','D']){const row=report.rows.find((r:any)=>r.slot.task===g.task&&r.slot.pair===g.pair&&r.slot.arm===arm),attempt=row.attempts.at(-1);const path=join(dir,'runs',row.slot.id,String(attempt.attempt),'codex.sanitized.jsonl'),receipt=readFileSync(path,'utf8');if(sha(receipt)!==attempt.evidenceHash)throw Error('Receipt hash mismatch');arms[arm]=stageMetrics(receipt);}
 if(arms.C.length!==arms.D.length)throw Error('Unmatched stages');pairs.push({task:g.task,pair:g.pair,stages:arms.C.map((c:any,i:number)=>({stage:i,C:c,D:arms.D[i],tokenGap:c.tokens-arms.D[i].tokens,wallGapMs:c.wallMs-arms.D[i].wallMs,operationGap:c.operations-arms.D[i].operations}))});}
 return {schema:'aco-v12-stage-diagnosis-v1',fingerprint,scope:'Successful attempts only; interrupted attempts remain in native evidence. Stage receipt differences are descriptive, not causal proof.',pairs};
}
if(import.meta.main){try{const [root,dir,...extra]=process.argv.slice(2);if(!root||!dir||extra.length)throw Error('Usage: bun platform/diagnose-v12-regression.ts <checkout> <evidence-dir>');console.log(JSON.stringify(await diagnose(root,dir),null,2));}catch(e){console.error(e instanceof Error?e.message:'Diagnosis failed');process.exitCode=2}}
