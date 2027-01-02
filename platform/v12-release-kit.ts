// Produces review-only artifacts from a successful native long-cohort replay.
// Never writes to the checkout, evidence directory, GitHub, or model endpoints.
import {mkdirSync,writeFileSync,rmSync,realpathSync} from 'node:fs';
import {dirname,join,resolve,relative,isAbsolute} from 'node:path';
import {assessLongReport,replayRelease,evidenceRevision,evidenceLabel} from './release-check';
import {importBenchmark} from './import-v11';
import {html} from './dashboard';
const arms=['A','D','C'] as const;
type Arm=typeof arms[number];
const names={A:'Normal Codex',D:'Native batched Codex',C:'ACO v1.2 queued controller'};
const num=(v:unknown)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<0)throw Error('Invalid numeric release metric');return v};
const integer=(v:unknown)=>{const n=num(v);if(!Number.isSafeInteger(n))throw Error('Invalid integer release metric');return n};
const safe=(v:unknown)=>{if(typeof v!=='string'||!/^[\w.:-]+$/.test(v)||v.length>128)throw Error('Invalid public metadata');return v};
const reduction=(control:number,candidate:number)=>{if(control<=0)throw Error('Invalid baseline metric');return (1-candidate/control)*100};
const pct=(n:number)=>`${n.toFixed(2)}%`;
const count=(n:number)=>n.toLocaleString('en-US');
const cost=(n:number)=>`$${n.toFixed(6)}`;
const duration=(n:number)=>`${Math.floor(Math.round(n/1000)/60)}m ${Math.round(n/1000)%60}s`;
const scope='This measures a prequeued coding backlog with matched native controls, not isolated MCP memory savings or a fixed-effort context-only ablation. A/D use medium reasoning; C may use low effort on routine batches. Costs are cache-aware API-equivalent estimates under the recorded rate card, not subscription billing. No guarantee for other models, interactive tasks or clients. Independent external reproduction remains outstanding.';
// Pure formatting/aggregation helper; only buildV12ReleaseKit authorizes artifact creation via replay.
export function summarizeLongReport(report:any){
 if(!assessLongReport(report).ready)throw Error('Native long-cohort gate is not passed');
 const fingerprint=safe(report.manifest?.fingerprint);if(!/^[a-f0-9]{64}$/.test(fingerprint))throw Error('Invalid manifest fingerprint');
 const model=safe(report.manifest.model),codex=safe(report.manifest.codexVersion),bun=safe(report.manifest.bunVersion);
 const p=report.manifest.config.pricing;if(p.currency!=='USD'||p.model!==model||!/^\d{4}-\d{2}-\d{2}$/.test(p.effectiveDate))throw Error('Invalid release rate card');
 const pricing={currency:'USD',effectiveDate:p.effectiveDate,uncachedInput:num(p.rates.input),cachedInput:num(p.rates.cached),output:num(p.rates.output)};
 const totals=Object.fromEntries(arms.map(arm=>[arm,{runs:0,input:0,cached:0,output:0,tokens:0,cost:0,wallMs:0,checksPassed:0,checksTotal:0,operations:0,providerRetries:0}])) as Record<Arm,{runs:number;input:number;cached:number;output:number;tokens:number;cost:number;wallMs:number;checksPassed:number;checksTotal:number;operations:number;providerRetries:number}>;
 const groups=report.groups.map((g:any)=>{
  const task=safe(g.task),pair=integer(g.pair);
  const metrics=Object.fromEntries(arms.map(arm=>{
   const x=g[arm],row=report.rows.find((r:any)=>r.slot?.task===task&&r.slot?.pair===pair&&r.slot?.arm===arm);
   if(!row)throw Error('Missing matched run');const grade=row.attempts[0].grade.results;
   const checks=Object.values(grade) as {valid:boolean;passed:number;total:number}[];
   if(!checks.length||checks.some(c=>!c.valid||c.passed!==c.total))throw Error('Invalid independent check counts');
   const passed=checks.reduce((n,c)=>n+integer(c.passed),0),total=checks.reduce((n,c)=>n+integer(c.total),0);
   const v={input:integer(x.input),cached:integer(x.cached),output:integer(x.output),tokens:integer(x.total),cost:num(x.cost),wallMs:num(x.wallMs),checksPassed:passed,checksTotal:total,operations:integer(x.codingOperations),providerRetries:integer(x.providerRetries)};
   if(v.cached>v.input||v.input+v.output!==v.tokens||total===0)throw Error('Invalid run totals');
   const t=totals[arm];t.runs++;for(const k of Object.keys(v) as (keyof typeof v)[])t[k]+=v[k];return [arm,v];
  })) as Record<Arm,Omit<typeof totals.A,'runs'>>;
  if(metrics.A.checksTotal!==metrics.C.checksTotal||metrics.D.checksTotal!==metrics.C.checksTotal)throw Error('Unmatched independent check counts');
  return {task,pair,metrics,vsA:compare(metrics.A,metrics.C),vsD:compare(metrics.D,metrics.C)};
 });
 if(new Set(groups.map((g:any)=>`${g.task}/${g.pair}`)).size!==6||arms.some(a=>totals[a].runs!==6))throw Error('Duplicate or missing matched triples');
 const revision=evidenceRevision(report)!;
 return {schema:revision==='v12-r2'?'aco-v12-r2-public-summary-v1':'aco-v12-public-summary-v1',revision,status:'review-only',cohort:'long',fingerprint,model,codex,bun,pricing,qualified:18,attempts:18,fullTriples:6,totals,groups,vsA:compare(totals.A,totals.C),vsD:compare(totals.D,totals.C),limitations:scope+(revision==='v12-r2'?' R2 is a separate prompt-policy experiment; original v1.2 long-cohort evidence failed the native gate. Evidence is not pooled.':'')};
}
function compare(a:{tokens:number;cost:number;wallMs:number},c:{tokens:number;cost:number;wallMs:number}){return {tokens:reduction(a.tokens,c.tokens),cost:reduction(a.cost,c.cost),wall:reduction(a.wallMs,c.wallMs)}}
export function renderLongSummary(s:ReturnType<typeof summarizeLongReport>){
 const line=(v:typeof s.vsA)=>`${pct(v.tokens)} fewer reported tokens, ${pct(v.cost)} lower estimated API-equivalent cost and ${pct(v.wall)} less aggregate wall time`;
 const checks=arms.reduce((n,a)=>n+s.totals[a].checksPassed,0);
 return `## ${evidenceLabel(s.revision)} — verified long-cohort results\n\n**${line(s.vsA)} vs normal Codex.** Against the batching-matched native control: **${line(s.vsD)}.**\n\nSix matched triples, 18 fully metered single-attempt runs, ${count(checks)} independently graded checks passed; the native strict long-cohort gate passed.\n\n| Arm | Total reported tokens | Estimated cost | Aggregate wall time | Independent checks |\n|---|---:|---:|---:|---:|\n${arms.map(a=>{const t=s.totals[a];return `| ${a==='C'&&s.revision==='v12-r2'?'ACO v1.2 R2 queued controller':names[a]} | ${count(t.tokens)} | ${cost(t.cost)} | ${duration(t.wallMs)} | ${count(t.checksPassed)}/${count(t.checksTotal)} |`}).join('\n')}\n\n| Workload / pair | Control | Tokens reduced | Estimated cost reduced | Wall time reduced |\n|---|---|---:|---:|---:|\n${s.groups.flatMap((g:any)=>[['Normal Codex',g.vsA],['Native batched Codex',g.vsD]].map(([name,v])=>`| ${g.task} / ${g.pair} | ${name} | ${pct(v.tokens)} | ${pct(v.cost)} | ${pct(v.wall)} |`)).join('\n')}\n\nModel: ${s.model}; Codex ${s.codex}; Bun ${s.bun}; rate card ${s.pricing.effectiveDate}: $${s.pricing.uncachedInput}/$${s.pricing.cachedInput}/$${s.pricing.output} per million uncached input/cached input/output tokens.\n\n${s.limitations} Historical v1.1 results are separate and must not be pooled.${s.revision==='v12-r2'?' These results apply to R2, not the original runtime alone.':''}\n\nEvidence fingerprint: \`${s.fingerprint}\`.\n`;
}
function inside(root:string,path:string){const rel=relative(root,path);return rel===''||(!rel.startsWith('..'+(process.platform==='win32'?'\\':'/'))&&rel!=='..'&&!isAbsolute(rel))}
export async function buildV12ReleaseKit(root:string,evidence:string,output:string){
 // Resolve existing parent to reject writes into the checkout or private evidence, including via symlinks.
 const target=join(realpathSync(dirname(resolve(output))),resolve(output).split(/[\\/]/).at(-1)!);
 const checkout=realpathSync(root),privateDir=realpathSync(evidence);
 if(inside(checkout,target)||inside(privateDir,target))throw Error('Release output must be outside checkout and private evidence');
 let verified:unknown;const gate=await replayRelease(checkout,privateDir,r=>{verified=r});
 if(!gate.ready||!verified)throw Error(`Release kit blocked: ${gate.issues.join(', ')||'missing verified report'}`);
 const s=summarizeLongReport(verified),section=renderLongSummary(s);
 mkdirSync(target,{mode:0o700});
 try{
  const put=(name:string,body:string)=>writeFileSync(join(target,name),body,{flag:'wx',mode:0o600});
  put('public-summary.json',JSON.stringify(s,null,2)+'\n');
  put('README-SNIPPET.md',section);
  put('benchmark-long.html',html(importBenchmark(verified,`Verified ${evidenceLabel(s.revision)} long-cohort report`),['A','D'],'C'));
  put('RELEASE-NOTES-DRAFT.md',`# ACO ${evidenceLabel(s.revision)} — release draft\n\nDo not publish before manual review and hosted CI pass on the exact release commit.\n\n- Improved verified startup orientation and provisional task-definition handling.\n- Added five experimental client adapters, local demos, documentation and marketplace preview. Stable v1.1 remains the default platform runtime; v1.2 is explicit.\n\n${section}`);
  put('ANNOUNCEMENT-DRAFT.md',`ACO ${evidenceLabel(s.revision)} release draft: ${pct(s.vsA.tokens)} fewer reported tokens vs normal Codex and ${pct(s.vsD.tokens)} fewer vs native batched Codex over six matched triples. All ${count(arms.reduce((n,a)=>n+s.totals[a].checksPassed,0))} independent checks passed. ${scope}${s.revision==='v12-r2'?' Separate R2 prompt-policy evidence; original v1.2 long cohort failed its gate and is not pooled.':''}\n\nReview CI, release scope, links and sanitized evidence before posting.\n`);
 }catch(e){rmSync(target,{recursive:true,force:true});throw e}
 return target;
}
if(import.meta.main){try{const [root,evidence,out,...extra]=process.argv.slice(2);if(!root||!evidence||!out||extra.length)throw Error('Usage: bun platform/v12-release-kit.ts <checkout> <private-evidence-dir> <new-output-dir-outside-checkout>');console.log(await buildV12ReleaseKit(root,evidence,out))}catch(e){console.error(e instanceof Error?e.message:'Release kit failed');process.exitCode=2}}
