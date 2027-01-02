// Read-only replay of the authoritative v1.2 harness; no live inference or publication.
import {existsSync,readFileSync,realpathSync,lstatSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {verifyR2Sources} from './r2-sources';
export type EvidenceRevision='v12'|'v12-r2';
const protocols={
 v12:{schema:'aco-v12-queued-batched-bootstrap-v1',primary:'three-arm-queued-v1.2-batched-bootstrap-v1',directory:'real-world-v12'},
 'v12-r2':{schema:'aco-v12-r2-compact-workflow-v1',primary:'three-arm-queued-v1.2-r2-compact-workflow-v1',directory:'real-world-v12-r2'}
} as const;
export function evidenceRevision(report:any):EvidenceRevision|null{
 return (Object.keys(protocols) as EvidenceRevision[]).find(r=>report?.schema===protocols[r].schema)??null;
}
export function evidenceLabel(revision:EvidenceRevision){return revision==='v12-r2'?'v1.2 R2':'v1.2'}
export type GateResult={ready:boolean;issues:string[]};
export function assessLongReport(report:any):GateResult{
 const issues:string[]=[];
 if(!evidenceRevision(report)||report?.cohort!=='long')issues.push('expected-v1.2-long-cohort');
 if(report?.planned!==18||report?.qualified!==18||report?.attempts!==18||report?.fullTriples!==6||report?.partialTriples!==0||report?.mixedTriples!==0)issues.push('expected-18-fully-metered-single-attempt-runs');
 if(report?.passed!==true||report?.exploratoryGate!==true||report?.releaseEligible!==true||report?.gate?.passed!==true||report?.gate?.releaseEligible!==true||!Array.isArray(report?.gate?.issues)||report.gate.issues.length)issues.push('native-release-gate-not-passed');
 if(!Array.isArray(report?.rows)||report.rows.length!==18||report.rows.some((r:any)=>r.coverage!=='full'||r.attempts?.length!==1||r.attempts[0].status!=='completed'||r.attempts[0].inferenceStarted!==true||r.attempts[0].grade?.passed!==true||r.attempts[0].tokens?.valid!==true))issues.push('incomplete-or-unqualified-attempt');
 if(!Array.isArray(report?.groups)||report.groups.length!==6||report.groups.some((g:any)=>g.kind!=='full'))issues.push('unmatched-cohorts');
 return {ready:issues.length===0,issues};
}
export async function replayRelease(checkout:string,evidence:string,onVerified?:(report:unknown)=>void,expectedRevision?:EvidenceRevision):Promise<GateResult>{
 const root=realpathSync(checkout),dir=resolve(evidence);
 if(!existsSync(dir)||!existsSync(join(dir,'manifest.json'))||!existsSync(join(dir,'report-long.json')))return {ready:false,issues:['missing-v1.2-long-evidence']};
 if(existsSync(join(dir,'.lock'))||existsSync(join(dir,'.lock-recovery')))return {ready:false,issues:['benchmark-still-locked']};
 if(!lstatSync(dir).isDirectory()||lstatSync(dir).isSymbolicLink())return {ready:false,issues:['invalid-evidence-directory']};
 const saved=JSON.parse(readFileSync(join(dir,'manifest.json'),'utf8'));
 const report=JSON.parse(readFileSync(join(dir,'report-long.json'),'utf8'));
 const precheck=assessLongReport(report);if(!precheck.ready)return precheck;
 const revision=evidenceRevision(report)!;
 if(expectedRevision&&revision!==expectedRevision)return {ready:false,issues:['unexpected-evidence-revision']};
 const {fingerprint,...metadata}=saved;
 if(createHash('sha256').update(JSON.stringify(metadata)).digest('hex')!==fingerprint||JSON.stringify(report.manifest)!==JSON.stringify(saved))return {ready:false,issues:['manifest-fingerprint-mismatch']};
 const protocol=protocols[revision];
 if(saved.primary!==protocol.primary)return {ready:false,issues:['source-runtime-or-protocol-mismatch']};
 if(revision==='v12-r2'){
  try{verifyR2Sources(root)}catch{return {ready:false,issues:['unapproved-r2-source-delta']}}
 }
 const native=join(root,'benchmarks',protocol.directory);
 const {manifest}=await import(join(native,'records.ts'));
 const {options}=await import(join(native,'config.ts'));
 const {summary}=await import(join(native,'main.ts'));
 const rebuilt=manifest({...options({}),...saved.config},saved.imageID,saved.versions);
 const {host:currentHost,fingerprint:currentFingerprint,...current}=rebuilt;
 const {host:historicalHost,...historic}=metadata;
 if(JSON.stringify(current)!==JSON.stringify(historic))return {ready:false,issues:['source-runtime-or-protocol-mismatch']};
 const recomputed=summary(realpathSync(dir),saved,'long');
 if(JSON.stringify(recomputed)!==JSON.stringify(report))return {ready:false,issues:['native-replay-differs-from-saved-report']};
 if(existsSync(join(dir,'.lock'))||existsSync(join(dir,'.lock-recovery')))return {ready:false,issues:['benchmark-still-locked']};
 // Use the original gate as an additional independent check for R2. It is
 // byte-identical to the approved R2 gate; no aggregate-only or recovery path.
 if(revision==='v12-r2'){
  const {gate}=await import(join(root,'benchmarks','real-world-v12','gate.ts'));
  const thresholds={baselineOperations:[100,200],tokenReduction:.1,observedCostReduction:.1,normalizedCostNoRegression:true,runtimeReduction:.05};
  for(const cohort of ['pilot','extended','long'] as const){
   const nested=cohort==='long'?recomputed:summary(realpathSync(dir),saved,cohort);
   const decision=gate(nested.groups,nested.rows,nested.passed,cohort);
   if(!decision.passed||JSON.stringify(decision)!==JSON.stringify(nested.gate)||JSON.stringify(decision.thresholds)!==JSON.stringify(thresholds)||nested.attempts!==nested.planned||nested.qualified!==nested.planned||nested.fullTriples!==nested.planned/3||nested.partialTriples!==0||nested.mixedTriples!==0)return {ready:false,issues:['r2-original-gate-or-nested-cohort-failed:'+cohort]};
  }
 }
 if(existsSync(join(dir,'.lock'))||existsSync(join(dir,'.lock-recovery')))return {ready:false,issues:['benchmark-still-locked']};
 const result=assessLongReport(recomputed);
 if(result.ready)onVerified?.(recomputed);
 return result;
}
if(import.meta.main){try{const [root,evidence,flag,...extra]=process.argv.slice(2);if(!root||!evidence||extra.length||(flag!==undefined&&flag!=='--r2'&&flag!=='--original'))throw new Error('Usage: bun platform/release-check.ts <checkout> <private-v1.2-evidence-directory> [--r2|--original]');const result=await replayRelease(root,evidence,undefined,flag==='--r2'?'v12-r2':flag==='--original'?'v12':undefined);console.log(JSON.stringify({...result,publication:'manual review and hosted CI still required'},null,2));if(!result.ready)process.exitCode=2}catch(e){console.error(e instanceof Error?e.message:'Release replay failed');process.exitCode=2}}
