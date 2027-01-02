import {test,expect} from 'bun:test';
import {mkdtempSync,mkdirSync,writeFileSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {summarizeLongReport,renderLongSummary,buildV12ReleaseKit} from '../v12-release-kit';
// Synthetic unit fixture only; never passed off as measured evidence.
function fixture(){const rows:any[]=[],groups:any[]=[];for(let i=1;i<=6;i++){
 const group:any={task:i<=3?'download-integration':'catalog-integration',pair:i,kind:'full'};
 for(const [arm,total] of [['A',1000],['D',800],['C',400]] as const){
  group[arm]={input:total-10,cached:100,output:10,total,cost:total/1000,wallMs:total*1000,codingOperations:100,providerRetries:0};
  rows.push({slot:{task:group.task,pair:i,arm},coverage:'full',attempts:[{status:'completed',inferenceStarted:true,grade:{passed:true,results:{public:{valid:true,passed:10,total:10}}},tokens:{valid:true}}]});
 }groups.push(group);
 }return {schema:'aco-v12-queued-batched-bootstrap-v1',cohort:'long',planned:18,qualified:18,attempts:18,fullTriples:6,partialTriples:0,mixedTriples:0,passed:true,exploratoryGate:true,releaseEligible:true,gate:{passed:true,releaseEligible:true,issues:[]},manifest:{fingerprint:'a'.repeat(64),model:'synthetic-model',codexVersion:'0.0.0',bunVersion:'1.2.22',config:{pricing:{currency:'USD',model:'synthetic-model',effectiveDate:'2026-12-29',rates:{input:2,cached:.1,output:10}},privatePath:'/private/secret'}},rows,groups};}
test('pure summary aggregates matched totals, shows every pair, and excludes private metadata',()=>{
 const x=fixture(),s=summarizeLongReport(x),md=renderLongSummary(s);expect(s.totals.A.tokens).toBe(6000);expect(s.totals.C.tokens).toBe(2400);expect(s.vsA.tokens).toBe(60);expect(s.vsD.tokens).toBe(50);expect(s.totals.C.checksPassed).toBe(60);expect(md).toContain('180 independently graded checks passed');expect(md).toContain('not subscription billing');expect(md).toContain('catalog-integration / 6');expect(JSON.stringify(s)).not.toContain('/private/secret');
});
test('formatting rejects pilot, duplicated matches, and inconsistent totals',()=>{
 expect(()=>summarizeLongReport({...fixture(),cohort:'pilot'})).toThrow();const d=fixture();d.groups[1]=d.groups[0];expect(()=>summarizeLongReport(d)).toThrow();const x=fixture();x.groups[0].A.total=1001;expect(()=>summarizeLongReport(x)).toThrow();
});
test('artifact creation blocks absent or forged evidence and checkout-local output',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'aco-v12-kit-test-'));try{
 const checkout=join(dir,'checkout'),evidence=join(dir,'private'),out=join(dir,'public');mkdirSync(checkout);mkdirSync(evidence);
 await expect(buildV12ReleaseKit(checkout,evidence,out)).rejects.toThrow('missing-v1.2-long-evidence');expect(existsSync(out)).toBe(false);
 const x=fixture();writeFileSync(join(evidence,'manifest.json'),JSON.stringify(x.manifest));writeFileSync(join(evidence,'report-long.json'),JSON.stringify(x));
 await expect(buildV12ReleaseKit(checkout,evidence,out)).rejects.toThrow('manifest-fingerprint-mismatch');expect(existsSync(out)).toBe(false);
 await expect(buildV12ReleaseKit(checkout,evidence,join(checkout,'out'))).rejects.toThrow('outside checkout');
 }finally{rmSync(dir,{recursive:true,force:true})}
});
test('R2 summary explicitly identifies separate prompt-policy evidence',()=>{
 const x={...fixture(),schema:'aco-v12-r2-compact-workflow-v1'},s=summarizeLongReport(x);
 expect(s.revision).toBe('v12-r2');expect(s.schema).toBe('aco-v12-r2-public-summary-v1');expect(renderLongSummary(s)).toContain('original v1.2 long-cohort evidence failed');
});
