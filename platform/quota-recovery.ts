// Post-interruption, observed-overhead recovery review. Does not modify native
// benchmark sources, fingerprints, strict gates, retained attempts or billing.
import {existsSync,readFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const keys=['input','cached','output','total'] as const;
const validTokens=(t:any)=>t&&keys.every(k=>Number.isSafeInteger(t[k])&&t[k]>=0)&&t.cached<=t.input&&t.total===t.input+t.output;
const equal=(a:any,b:any)=>JSON.stringify(a)===JSON.stringify(b);
const positive=(v:any)=>typeof v==='number'&&Number.isFinite(v)&&v>0;
export function quotaOverhead(result:any,receipt:string,pricing:any){
 if(result?.slot?.arm!=='C'||result.attempt!==1||result.status!=='quota'||result.reason!=='quota'||result.inferenceStarted!==true||result.measured!==false||result.success===true||result.tokens?.malformed!==false||result.tokens?.missingTurns!==0||result.resetCount!==0||result.trace?.observedCompactions!==0||result.trace?.unexpected!==0||result.trace?.unfinishedTools!==0||result.trace?.providerErrors!==1||!result.isolation?.effectiveSettings||!result.isolation?.privateReadDenied||!result.isolation?.externalNetworkDenied||!result.isolation?.shellSecretEnvironmentExcluded||!result.fixtureHash||!positive(result.wallMs)||hash(receipt)!==result.evidenceHash)throw Error('Quota attempt is not eligible for observed-overhead recovery');
 const rows=receipt.trim().split('\n').map(l=>JSON.parse(l)),head=rows[0],last=rows.at(-1);
 if(head?.event!=='attempt'||head.scope!=='live'||head.slot!==result.slot.id||head.fingerprint!==result.fingerprint||head.attempt!==1||last?.event!=='error'||last.quota!==true||last.providerErrorKind!=='quota'||last.retry!==false||rows.filter(r=>r.event==='error').length!==1||rows.some(r=>['malformed','unattributed','rpcError','contextReset','thread/compacted'].includes(r.event)))throw Error('Retained quota receipt is not a single terminal provider interruption');
 let previous={input:0,cached:0,output:0,total:0};const turns=new Set<string>(),completed=new Set<string>(),metered=new Set<string>();
 for(const r of rows){
  if(r.event==='turn/started'){if(typeof r.turn!=='string'||!r.turn||turns.has(r.turn))throw Error('Invalid quota turn start');turns.add(r.turn)}
  if(r.event==='thread/tokenUsage/updated'){
   const t=r.total;if(!turns.has(r.turn)||!validTokens(t)||keys.some(k=>t[k]<previous[k])||t.cached-previous.cached>t.input-previous.input)throw Error('Invalid quota usage counter');
   if(validTokens(r.last)?keys.some(k=>r.last[k]>t[k]):!(positive(r.contextEstimateTokens)&&equal(t,previous)))throw Error('Unverifiable quota usage breakdown');
   if(t.total>previous.total){if(completed.has(r.turn))throw Error('Late quota usage update');metered.add(r.turn)}previous=t;
  }
  if(r.event==='turn/completed'){if(!turns.has(r.turn)||completed.has(r.turn)||!metered.has(r.turn)||r.status!=='completed')throw Error('Unverified completed quota turn');completed.add(r.turn)}
  if(r.event==='stageEvidence'&&(!Number.isFinite(r.elapsedMs)||r.elapsedMs<0||r.elapsedMs>result.wallMs))throw Error('Invalid quota elapsed time');
 }
 if(!turns.has(last.turn)||completed.has(last.turn)||turns.size!==completed.size+1||completed.size!==result.tokens.completedTurns||!validTokens(result.tokens.observed)||!equal(previous,result.tokens.observed)||!positive(previous.total))throw Error('Quota observed usage does not replay');
 const r=pricing?.rates;if(pricing?.currency!=='USD'||!r||![r.input,r.cached,r.output].every(x=>typeof x==='number'&&Number.isFinite(x)&&x>=0))throw Error('Invalid recovery rate card');
 const cost=((previous.input-previous.cached)*r.input+previous.cached*r.cached+previous.output*r.output)/1e6,normalized=(previous.input*r.input+previous.output*r.output)/1e6;
 return {...previous,cost,normalized,wallMs:result.wallMs};
}
// Only the precisely observed baseline failure is accepted: fully replayable
// metering/grade/continuity with one unclosed command receipt. The original
// remains unqualified, and its measurements are never added to the replacement.
export function baselineTelemetry(result:any,receipt:string,pricing:any,verifyNative:(r:any,s:string)=>boolean){
 if(result?.slot?.arm!=='D'||result.attempt!==1||result.status!=='completed'||result.reason!=='usage-incomplete'||result.inferenceStarted!==true||result.measured!==false||result.success!==true||result.recovery!==true||result.grade?.passed!==true||!Object.keys(result.grade.results??{}).length||Object.values(result.grade.results).some((g:any)=>g.valid!==true||g.passed!==g.total||!Number.isSafeInteger(g.total)||g.total<=0)||result.tokens?.valid!==true||result.tokens?.malformed!==false||result.tokens?.missingTurns!==0||!validTokens(result.tokens.observed)||result.resetCount!==0||result.trace?.observedCompactions!==0||result.trace?.unexpected!==0||result.trace?.unfinishedTools!==1||result.trace?.providerErrors!==0||!result.fixtureHash||!positive(result.wallMs)||hash(receipt)!==result.evidenceHash||!verifyNative(result,receipt))throw Error('Baseline is not the supported fully replayable telemetry interruption');
 const rows=receipt.trim().split('\n').map(l=>JSON.parse(l)),started=new Map<string,any>(),finished=new Map<string,any>(),closed=new Set<string>();
 for(const r of rows){
  if(['error','malformed','unattributed','rpcError','contextReset','thread/compacted'].includes(r.event))throw Error('Unexpected baseline telemetry event');
  if(r.event==='turn/completed'&&r.status==='completed')closed.add(r.turn);
  if(r.event==='item/started'||r.event==='item/completed'){
   if(typeof r.turn!=='string'||!r.turn||typeof r.item!=='string'||!r.item)throw Error('Invalid baseline item identity');
   const k=JSON.stringify([r.turn,r.item]),m=r.event==='item/started'?started:finished;if(m.has(k))throw Error('Duplicate baseline item receipt');m.set(k,r);
  }
 }
 if([...finished].some(([k,r])=>!started.has(k)||started.get(k).kind!==r.kind))throw Error('Unmatched baseline completion receipt');
 const missing=[...started].filter(([k])=>!finished.has(k)).map(([,r])=>r);
 if(missing.length!==1||missing[0].kind!=='commandExecution'||missing[0].status!=='inProgress'||!closed.has(missing[0].turn))throw Error('Expected exactly one unclosed command inside a completed turn');
 const t=result.tokens.observed,r=pricing?.rates;if(pricing?.currency!=='USD'||!r||![r.input,r.cached,r.output].every(x=>typeof x==='number'&&Number.isFinite(x)&&x>=0))throw Error('Invalid baseline rate card');
 return {...t,cost:((t.input-t.cached)*r.input+t.cached*r.cached+t.output*r.output)/1e6,normalized:(t.input*r.input+t.output*r.output)/1e6,wallMs:result.wallMs};
}
export function recoveryShape(report:any,readReceipt:(row:any)=>string,verifyBaseline?:(r:any,s:string)=>boolean){
 if(report?.cohort!=='long'||report.planned!==18||!Array.isArray(report.rows)||report.rows.length!==18)throw Error('Expected the native long cohort');
 const quota=report.rows.filter((row:any)=>row.attempts?.[0]?.status==='quota');if(quota.length!==1)throw Error('Exactly one original quota interruption is supported');
 const row=quota[0];if(row.slot.arm!=='C'||![1,2].includes(row.attempts.length))throw Error('Recovery supports one candidate quota retry only');
 const baselineRows=report.rows.filter((r:any)=>r!==row&&r.attempts?.[0]?.status==='completed'&&r.attempts[0].reason==='usage-incomplete');
 if(baselineRows.length>1)throw Error('Only one baseline telemetry interruption is supported');
 let baseline:null|{row:any;original:ReturnType<typeof baselineTelemetry>;retryCompleted:boolean}=null;
 if(baselineRows.length){const b=baselineRows[0];if(!verifyBaseline||row.attempts.length!==2||b.slot.arm!=='D'||![1,2].includes(b.attempts.length)||b.slot.task===row.slot.task&&b.slot.pair===row.slot.pair)throw Error('Unsupported baseline telemetry recovery');
  const original=baselineTelemetry(b.attempts[0],readReceipt(b),report.manifest.config.pricing,verifyBaseline);
  if(b.attempts.length===2&&(b.coverage!=='full'||b.attempts[1].status!=='completed'||b.attempts[1].attempt!==2||b.attempts[1].grade?.passed!==true||b.attempts[1].fixtureHash!==b.attempts[0].fixtureHash))throw Error('Baseline retry is not fully qualified; stop and review');
  if(b.attempts.length===1&&b.coverage!=='invalid')throw Error('Original baseline must remain unqualified');
  const candidate=report.rows.find((r:any)=>r.slot.task===b.slot.task&&r.slot.pair===b.slot.pair&&r.slot.arm==='C');if(candidate?.coverage!=='full'||candidate.attempts[0].fixtureHash!==b.attempts[0].fixtureHash)throw Error('Missing matching qualified candidate for baseline recovery');
  baseline={row:b,original,retryCompleted:b.attempts.length===2};
 }
 for(const r of report.rows){if(r===row||r===baseline?.row)continue;if(!Array.isArray(r.attempts)||r.attempts.length>1||r.attempts.length===1&&(r.coverage!=='full'||r.attempts[0].status!=='completed'||r.attempts[0].attempt!==1||r.attempts[0].grade?.passed!==true))throw Error('Other incomplete, failed or repeated attempt; stop and review');}
 if(row.attempts.length===2&&(row.coverage!=='full'||row.attempts[1].status!=='completed'||row.attempts[1].attempt!==2||row.attempts[1].grade?.passed!==true||row.attempts[1].fixtureHash!==row.attempts[0].fixtureHash))throw Error('Quota retry is not fully qualified; stop and review');
 for(const arm of ['A','D']){const control=report.rows.find((r:any)=>r.slot.task===row.slot.task&&r.slot.pair===row.slot.pair&&r.slot.arm===arm);if(control?.coverage!=='full'||control.attempts[0].fixtureHash!==row.attempts[0].fixtureHash)throw Error('Missing matching completed control');}
 return {row,overhead:quotaOverhead(row.attempts[0],readReceipt(row),report.manifest.config.pricing),retryCompleted:row.attempts.length===2,baseline};
}
export function adjustedGroups(report:any,recovery:ReturnType<typeof recoveryShape>){
 const {row,overhead}=recovery;
 return report.groups.map((g:any)=>{
  if(g.task!==row.slot.task||g.pair!==row.slot.pair)return g;
  if(!validTokens(g.C)||![g.C.cost,g.C.normalized,g.C.wallMs].every(positive)||g.C.uncached!==g.C.input-g.C.cached)throw Error('Missing fully metered candidate retry metrics');
  const C={...g.C,input:g.C.input+overhead.input,cached:g.C.cached+overhead.cached,output:g.C.output+overhead.output,total:g.C.total+overhead.total,uncached:g.C.uncached+overhead.input-overhead.cached,cost:g.C.cost+overhead.cost,normalized:g.C.normalized+overhead.normalized,wallMs:g.C.wallMs+overhead.wallMs};
  if(!validTokens(C)||![C.cost,C.normalized,C.wallMs].every(positive))throw Error('Invalid cumulative recovery metrics');return {...g,C};
 });
}
export function evaluateRecovery(report:any,recovery:ReturnType<typeof recoveryShape>,nativeGate:(groups:any[],rows:any[],qualified:boolean,cohort:'long')=>any){
 const complete=report.qualified===18&&report.attempts===(recovery.baseline?20:19)&&report.fullTriples===6&&report.partialTriples===0&&report.mixedTriples===0&&recovery.retryCompleted&&(!recovery.baseline||recovery.baseline.retryCompleted);
 const groups=adjustedGroups(report,recovery);
 if(!complete)return {observedRecoveryPassed:false,issues:['incomplete-recovery-cohort'],adjustedGroups:groups};
 if(groups.filter((g:any)=>g.task===recovery.row.slot.task&&g.pair===recovery.row.slot.pair).length!==1)throw Error('Missing unique recovered triple');
 // Reuse every frozen numerical/correctness threshold. The attempt-history
 // exception is checked separately; never pass this result off as native gate.
 const thresholds=nativeGate(groups,report.rows.map((r:any)=>({attempts:[r.attempts.at(-1)]})),true,'long');
 // Independent conservative sensitivity: require the candidate to clear the
 // same thresholds even against the original baseline's observed lower bound.
 // This cannot inflate the baseline or count the invalid run as qualified.
 const baseline=recovery.baseline;let sensitivity:any=null;
 if(baseline){const affected=groups.filter((g:any)=>g.task===baseline.row.slot.task&&g.pair===baseline.row.slot.pair);if(affected.length!==1)throw Error('Missing unique baseline recovery triple');
  const sensitivityGroups=groups.map((g:any)=>g===affected[0]?{...g,D:{...g.D,total:Math.min(g.D.total,baseline.original.total),cost:Math.min(g.D.cost,baseline.original.cost),normalized:Math.min(g.D.normalized,baseline.original.normalized),wallMs:Math.min(g.D.wallMs,baseline.original.wallMs)}}:g);
  sensitivity=nativeGate(sensitivityGroups,report.rows.map((r:any)=>({attempts:[r.attempts.at(-1)]})),true,'long');
 }
 return {observedRecoveryPassed:thresholds.passed===true&&(!sensitivity||sensitivity.passed===true),issues:[...thresholds.issues,...(sensitivity?.issues??[]).map((x:string)=>'baseline-sensitivity:'+x)],adjustedGroups:groups,baselineSensitivityPassed:sensitivity?.passed??null};
}
export async function inspectRecovery(checkout:string,evidence:string){
 const root=realpathSync(checkout),dir=realpathSync(evidence);if(existsSync(join(dir,'.lock'))||existsSync(join(dir,'.lock-recovery')))throw Error('Benchmark still locked');
 const m=JSON.parse(readFileSync(join(dir,'manifest.json'),'utf8')),{fingerprint,...metadata}=m;if(hash(JSON.stringify(metadata))!==fingerprint)throw Error('Manifest hash mismatch');
 const native=join(root,'benchmarks','real-world-v12');const {manifest}=await import(join(native,'records.ts'));const {options}=await import(join(native,'config.ts'));const {summary}=await import(join(native,'main.ts'));const {gate}=await import(join(native,'gate.ts'));const {verifyLiveEvidence}=await import(join(native,'evidence.ts'));
 if(!equal(manifest({...options({}),...m.config},m.imageID,m.versions),m))throw Error('Native benchmark fingerprint mismatch');
 const report=summary(dir,m,'long'),recovery=recoveryShape(report,row=>readFileSync(join(dir,'runs',row.slot.id,'1','codex.sanitized.jsonl'),'utf8'),verifyLiveEvidence);
 const evaluation=evaluateRecovery(report,recovery,gate);
 if(report.qualified===18&&(!existsSync(join(dir,'report-long.json'))||!equal(JSON.parse(readFileSync(join(dir,'report-long.json'),'utf8')),report)))throw Error('Completed native report missing or differs from replay');
 if(existsSync(join(dir,'.lock'))||existsSync(join(dir,'.lock-recovery')))throw Error('Benchmark became locked');
 return {schema:recovery.baseline?'aco-v12-quota-baseline-recovery-review-v2':'aco-v12-quota-recovery-review-v1',fingerprint,planned:18,qualified:report.qualified,attempts:report.attempts,interruptedSlot:recovery.row.slot.id,retryCompleted:recovery.retryCompleted,observedInterruption:recovery.overhead,baselineTelemetry:recovery.baseline?{slot:recovery.baseline.row.slot.id,retryCompleted:recovery.baseline.retryCompleted,originalObserved:recovery.baseline.original}:null,originalStrictGate:report.gate,strictReleaseEligible:false,...evaluation,publication:'manual review only; never a strict single-attempt release',limitations:'Post-interruption methodology amendment. All observed candidate interruption overhead is included; unreported failed-request billing is not verifiable. The invalid baseline is retained, excluded from replacement totals, and tested as a conservative sensitivity cap. This is not fully metered cost certification or a pass of the original gate.'};
}
if(import.meta.main){try{const [command,root,evidence,flag,...extra]=process.argv.slice(2);if(!root||!evidence||extra.length||!((command==='inspect'||command==='verify')&&flag===undefined||command==='resume'&&flag==='--approve-live'))throw Error('Usage: bun platform/quota-recovery.ts inspect|verify <checkout> <evidence-dir> | resume <checkout> <evidence-dir> --approve-live');const before=await inspectRecovery(root,evidence);if(command==='resume'){
 if(before.qualified===18)throw Error('All slots already qualified; use verify');
 if(!process.env.ACO_RW_OUTPUT||realpathSync(process.env.ACO_RW_OUTPUT)!==realpathSync(evidence))throw Error('ACO_RW_OUTPUT must match retained evidence');
 const native=join(realpathSync(root),'benchmarks','real-world-v12','main.ts');const child=Bun.spawn([process.execPath,native,'run','long','--approve-live',...(before.retryCompleted&&(!before.baselineTelemetry||before.baselineTelemetry.retryCompleted)?[]:['--retry-incomplete'])],{cwd:realpathSync(root),stdin:'inherit',stdout:'inherit',stderr:'inherit'});const exit=await child.exited;const after=await inspectRecovery(root,evidence);console.log(JSON.stringify({...after,nativeExitCode:exit},null,2));if(!after.observedRecoveryPassed)process.exitCode=2;
 }else{console.log(JSON.stringify(before,null,2));if(command==='verify'&&!before.observedRecoveryPassed)process.exitCode=2}
 }catch(e){console.error(e instanceof Error?e.message:'Recovery verification failed');process.exitCode=2}}
