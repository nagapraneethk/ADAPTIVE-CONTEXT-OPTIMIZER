// Builds a review-only docs site from a published-format, fully replayed archive.
import {readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {buildDocs} from './build-docs';
import {verifyPublicArchive} from './archive-v12';
import {summarizeLongReport} from './v12-release-kit';
import {importBenchmark} from './import-v11';
import {html} from './dashboard';
import {evidenceLabel,type EvidenceRevision} from './release-check';
export function insertVerifiedEvidence(index:string,summary:ReturnType<typeof summarizeLongReport>){
 const marker='<h2 id="evidence">Published v1.1.0 results</h2>';
 if(!index.includes(marker)||index.indexOf(marker)!==index.lastIndexOf(marker))throw Error('Missing unique historical evidence heading');
 const revision=summary.revision??'v12';
 const checks=summary.totals.A.checksPassed+summary.totals.C.checksPassed+summary.totals.D.checksPassed;
 const tiles=(v:typeof summary.vsA)=>`<div class="grid"><div class="tile"><small>Reported tokens reduced</small><strong>${v.tokens.toFixed(2)}%</strong></div><div class="tile"><small>Estimated API-equivalent cost reduced</small><strong>${v.cost.toFixed(2)}%</strong></div><div class="tile"><small>Aggregate wall time reduced</small><strong>${v.wall.toFixed(2)}%</strong></div></div>`;
 return index.replace(marker,`<h2 id="v12-evidence">Verified ${evidenceLabel(revision)} long-cohort results</h2><p>Six matched triples, 18 fully metered single-attempt runs, ${checks.toLocaleString('en-US')} independent checks passed. The native strict release gate passed. Results measure a queued orchestration policy, not isolated MCP savings.</p><h3>Against normal Codex</h3>${tiles(summary.vsA)}<h3>Against native batched Codex</h3>${tiles(summary.vsD)}<p>API-equivalent cost estimates are not subscription billing. Independent external replication remains outstanding. v1.1 results remain separate below.${revision==='v12-r2'?' R2 is a separate candidate prompt-policy revision. Original v1.2 failed the long-cohort gate and is not pooled.':''}</p><p><a class="button" href="benchmark-long.html">Explore ${evidenceLabel(revision)} benchmark dashboard</a> · <a href="public-summary.json">Machine-readable summary</a></p>${marker}`);
}
export async function buildReleaseDocs(checkout:string,archive:string,out:string,expectedRevision?:EvidenceRevision){
 let report:unknown;await verifyPublicArchive(checkout,archive,r=>{report=r},expectedRevision);if(!report)throw Error('Missing verified long report');
 const summary=summarizeLongReport(report),benchmark=html(importBenchmark(report,`Verified ${evidenceLabel(summary.revision)} long-cohort archive`),['A','D'],'C');
 const target=buildDocs(checkout,out);
 try{const index=join(target,'index.html');writeFileSync(index,insertVerifiedEvidence(readFileSync(index,'utf8'),summary));writeFileSync(join(target,'benchmark-long.html'),benchmark,{flag:'wx'});writeFileSync(join(target,'public-summary.json'),JSON.stringify(summary,null,2)+'\n',{flag:'wx'});}catch(e){rmSync(target,{recursive:true,force:true});throw e}return target;
}
if(import.meta.main){try{const [root,archive,out,flag,...extra]=process.argv.slice(2);if(!root||!archive||!out||extra.length||(flag!==undefined&&flag!=='--r2'&&flag!=='--original'))throw Error('Usage: bun platform/build-release-docs.ts <checkout> <reviewed-archive> <new-output-dir> [--r2|--original]');console.log(await buildReleaseDocs(root,archive,out,flag==='--r2'?'v12-r2':flag==='--original'?'v12':undefined))}catch(e){console.error(e instanceof Error?e.message:'Verified docs build failed');process.exitCode=2}}
