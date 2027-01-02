import {test,expect} from 'bun:test';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {assessLongReport,evidenceRevision,replayRelease} from '../release-check';
import {expectedR2Sources,verifyR2Sources} from '../r2-sources';
import {buildV12ReleaseKit} from '../v12-release-kit';
import {buildPublicArchive} from '../archive-v12';
const checkout=resolve(import.meta.dir,'../..');
const original=join(checkout,'benchmarks','real-world-v12');
const schema='aco-v12-r2-compact-workflow-v1';
const sample=()=>({schema,cohort:'long',planned:18,qualified:18,attempts:18,fullTriples:6,partialTriples:0,mixedTriples:0,passed:true,exploratoryGate:true,releaseEligible:true,gate:{passed:true,releaseEligible:true,issues:[]},rows:Array.from({length:18},()=>({coverage:'full',attempts:[{status:'completed',inferenceStarted:true,grade:{passed:true},tokens:{valid:true}}]})),groups:Array.from({length:6},()=>({kind:'full'}))});
test('R2 shape precheck retains every original strict long requirement',()=>{
 expect(evidenceRevision(sample())).toBe('v12-r2');expect(assessLongReport(sample()).ready).toBe(true);
 for(const override of [{cohort:'pilot'},{cohort:'extended'},{cohort:'full'},{attempts:19},{qualified:17},{fullTriples:5},{partialTriples:1},{mixedTriples:1},{releaseEligible:false},{exploratoryGate:false},{gate:{passed:false,releaseEligible:false,issues:['runtime-vs-D']}},{schema:'unknown'}])expect(assessLongReport({...sample(),...override}).ready).toBe(false);
 const x=sample();x.rows[0].attempts.push(x.rows[0].attempts[0]);expect(assessLongReport(x).ready).toBe(false);
});
test('R2 source audit detects changes to gates, grader, controls, candidate policy and inventory',()=>{
 const root=mkdtempSync(join(tmpdir(),'aco-r2-delta-'));
 try{
  const source=join(root,'benchmarks','real-world-v12'),target=join(root,'benchmarks','real-world-v12-r2');
  for(const dir of [source,target])mkdirSync(join(dir,'fixtures'),{recursive:true});
  const expected=expectedR2Sources(original);
  for(const [path,data] of expected){if(path!=='candidate-policy.ts')writeFileSync(join(source,path),readFileSync(join(original,path)));writeFileSync(join(target,path),data)}
  expect(verifyR2Sources(root)).toBe(true);
  for(const path of ['gate.ts','verification.ts','tasks.ts','candidate-policy.ts','records.ts','main.ts']){
   const p=join(target,path),before=readFileSync(p);writeFileSync(p,Buffer.concat([before,Buffer.from('\n// changed')]));
   expect(()=>verifyR2Sources(root)).toThrow('Unapproved R2 source delta');writeFileSync(p,before);
  }
  writeFileSync(join(target,'extra.ts'),'export {}');expect(()=>verifyR2Sources(root)).toThrow('inventory');
 }finally{rmSync(root,{recursive:true,force:true})}
});
test('original thresholds still reject a single failing pair, invalid baseline range or uncertain retries',async()=>{
 const {gate}=await import(join(original,'gate.ts'));
 const metric=(total:number)=>({total,cost:total/1000,normalized:total/1000,wallMs:total*1000,codingOperations:150,providerRetries:0});
 const groups=()=>Array.from({length:6},(_,i)=>({kind:'full',task:'task',pair:i+1,A:metric(1000),D:metric(800),C:metric(500)}));
 const rows=Array.from({length:18},()=>({attempts:[{inferenceStarted:true}]}));
 expect(gate(groups(),rows,true,'long').releaseEligible).toBe(true);
 const mutations:( (g:any)=>void)[]=[g=>g.C.total=721,g=>g.C.cost=.721,g=>g.C.normalized=.801,g=>g.C.wallMs=760001,g=>g.A.codingOperations=99,g=>g.A.codingOperations=201,g=>g.C.providerRetries=1,g=>g.D.providerRetries=1,g=>g.kind='partial'];
 for(const mutate of mutations){const g=groups();mutate(g[5]);expect(gate(g,rows,true,'long').releaseEligible).toBe(false)}
 expect(gate(groups(),[{attempts:[{inferenceStarted:true},{inferenceStarted:true}]},...rows.slice(1)],true,'long').releaseEligible).toBe(false);
});
test('schema spoofing, wrong revision selection and unverified reports never authorize artifacts',async()=>{
 const root=mkdtempSync(join(tmpdir(),'aco-r2-release-')),evidence=join(root,'evidence');mkdirSync(evidence);
 const save=(primary:string)=>{const metadata={primary};const manifest={...metadata,fingerprint:createHash('sha256').update(JSON.stringify(metadata)).digest('hex')};writeFileSync(join(evidence,'manifest.json'),JSON.stringify(manifest));writeFileSync(join(evidence,'report-long.json'),JSON.stringify({...sample(),manifest}))};
 try{
  save('three-arm-queued-v1.2-batched-bootstrap-v1');
  expect((await replayRelease(checkout,evidence,undefined,'v12')).issues).toContain('unexpected-evidence-revision');
  expect((await replayRelease(checkout,evidence,undefined,'v12-r2')).issues).toContain('source-runtime-or-protocol-mismatch');
  // Matching schema and primary still need real source identity and receipts.
  save('three-arm-queued-v1.2-r2-compact-workflow-v1');
  expect((await replayRelease(root,evidence)).issues).toContain('unapproved-r2-source-delta');
  const drafts=join(root,'drafts'),archive=join(root,'archive');
  await expect(buildV12ReleaseKit(checkout,evidence,drafts)).rejects.toThrow();await expect(buildPublicArchive(checkout,evidence,archive)).rejects.toThrow();
  expect(existsSync(drafts)).toBe(false);expect(existsSync(archive)).toBe(false);
 }finally{rmSync(root,{recursive:true,force:true})}
});
