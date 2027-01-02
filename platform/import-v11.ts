import {validateCohort,type Cohort,type Run} from './metrics';
export function importBenchmark(raw:any,source:string):Cohort {
  const v=raw?.schema==='aco-v11-queued-batched-three-arm-provider-recovery-v6'?'1.1.0':raw?.schema==='aco-v12-queued-batched-bootstrap-v1'?'1.2.0':raw?.schema==='aco-v12-r2-compact-workflow-v1'?'1.2.0 R2':null;
  if(!v||!Array.isArray(raw.rows)||!raw.manifest?.config?.pricing)throw new Error('Unsupported archived benchmark report');
  const p=raw.manifest.config.pricing;
  const rate={currency:p.currency,model:p.model,effectiveDate:p.effectiveDate,source:p.source,input:p.rates.input,cached:p.rates.cached,output:p.rates.output};
  const runs:Run[]=[];
  for(const row of raw.rows)for(const a of row.attempts){
    const s=row.slot,t=a.tokens?.observed;const g=Object.values(a.grade?.results??{}) as {valid:boolean;passed:number;total:number}[];
    const checks=g.length?{passed:g.reduce((n,x)=>n+x.passed,0),total:g.reduce((n,x)=>n+x.total,0)}:null;
    if(t&&t.total!==t.input+t.output)throw new Error('Archived total mismatch');
    const qualified=row.coverage==='full'&&a.status==='completed'&&a.measured===true&&a.success===true&&a.tokens?.valid===true&&a.grade?.passed===true&&g.every(x=>x.valid===true);
    runs.push({id:`${s.id}/${a.attempt}`,agent:'codex',clientVersion:raw.manifest.codexVersion,model:raw.manifest.model,workload:s.task,pair:String(s.pair),arm:s.arm,attempt:a.attempt,matchKey:a.fingerprint,fixtureKey:a.fixtureHash??`unknown-fixture:${s.id}`,status:a.status==='completed'?'completed':a.status==='incomplete'?'incomplete':'failed',meter:t?{input:t.input,cached:t.cached,output:t.output}:null,wallMs:a.wallMs??null,checks,qualified,rate,evidence:`${source}#${s.id}/${a.attempt}`});
  }
  return validateCohort({schema:'aco-platform-metrics-v1',title:`ACO v${v} ${raw.cohort} Codex benchmark`,source,releaseGate:raw.gate?.passed===true&&raw.releaseEligible===true,notes:['A = normal Codex; D = native batched Codex; C = ACO queued controller. This measures orchestration, not isolated MCP memory savings.', 'Completed qualified runs only enter paired comparisons; interrupted attempts remain visible.',...raw.caveats],runs});
}

export function importV11(raw:any,source:string):Cohort {if(raw?.schema!=='aco-v11-queued-batched-three-arm-provider-recovery-v6')throw new Error('Expected v1.1 archived report');return importBenchmark(raw,source);}
