import { agents, type Agent } from './adapters';
export type RateCard={currency:'USD';model:string;effectiveDate:string;source:string;input:number;cached:number;output:number};
export type Meter={input:number;cached:number|null;output:number};
export type Run={id:string;agent:Agent;clientVersion:string;model:string;workload:string;pair:string;arm:string;attempt:number;matchKey:string;fixtureKey:string;status:'completed'|'incomplete'|'failed';meter:Meter|null;wallMs:number|null;checks:{passed:number;total:number}|null;qualified:boolean;rate:RateCard|null;evidence:string};
export type Cohort={schema:'aco-platform-metrics-v1';title:string;source:string;releaseGate:boolean|null;notes:string[];runs:Run[]};
const nat=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0;
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
const str=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=2048;
function assert(ok:unknown,msg:string):asserts ok{if(!ok)throw new Error(msg)}
export function estimatedCost(m:Meter|null,r:RateCard|null):number|null{
  if(!m||!r||m.cached===null)return null;
  return ((m.input-m.cached)*r.input+m.cached*r.cached+m.output*r.output)/1e6;
}
export function validateCohort(value:unknown):Cohort {
  const c=value as Cohort;assert(c&&c.schema==='aco-platform-metrics-v1'&&str(c.title)&&str(c.source)&&[true,false,null].includes(c.releaseGate)&&Array.isArray(c.notes)&&c.notes.every(str)&&Array.isArray(c.runs)&&c.runs.length>0&&c.runs.length<=100000,'Invalid cohort');
  const ids=new Set<string>(), slots=new Set<string>();
  for(const r of c.runs){
    assert(r&&[r.id,r.clientVersion,r.model,r.workload,r.pair,r.arm,r.matchKey,r.fixtureKey,r.evidence].every(str)&&agents.includes(r.agent)&&nat(r.attempt)&&r.attempt>0&&['completed','incomplete','failed'].includes(r.status)&&(r.wallMs===null||positive(r.wallMs))&&typeof r.qualified==='boolean','Invalid run metadata');
    const key=JSON.stringify([r.agent,r.clientVersion,r.model,r.matchKey,r.workload,r.fixtureKey,r.pair,r.arm,r.attempt]);
    assert(!ids.has(r.id)&&!slots.has(key),'Duplicate attempt');ids.add(r.id);slots.add(key);
    if(r.meter!==null){const m=r.meter;assert(m&&nat(m.input)&&nat(m.output)&&Number.isSafeInteger(m.input+m.output)&&(m.cached===null||(nat(m.cached)&&m.cached<=m.input)),'Invalid token meter');}
    if(r.checks!==null){assert(r.checks&&nat(r.checks.passed)&&nat(r.checks.total)&&r.checks.passed<=r.checks.total,'Invalid grading');}
    if(r.rate!==null){const p=r.rate;assert(p&&p.model===r.model&&p.currency==='USD'&&str(p.source)&&/^\d{4}-\d{2}-\d{2}$/.test(p.effectiveDate)&&[p.input,p.cached,p.output].every(positive),'Invalid rate card');}
    assert(!r.qualified||(r.status==='completed'&&r.wallMs!==null&&r.meter!==null&&r.checks!==null&&r.checks.total>0&&r.checks.passed===r.checks.total),'Qualified run must be complete, metered and pass grading');
  }return c;
}
export type Totals={runs:number;attempts:number;tokenTotal:number;cost:number|null;wallMs:number|null;checksPassed:number;checksTotal:number};
export function totals(runs:Run[],attempts=runs.length):Totals {
  const costs=runs.map(r=>estimatedCost(r.meter,r.rate));
  return {runs:runs.length,attempts,tokenTotal:runs.reduce((n,r)=>n+(r.meter?.input??0)+(r.meter?.output??0),0),cost:costs.some(n=>n===null)?null:costs.reduce<number>((n,v)=>n+(v??0),0),wallMs:runs.some(r=>r.wallMs===null)?null:runs.reduce((n,r)=>n+(r.wallMs??0),0),checksPassed:runs.reduce((n,r)=>n+(r.checks?.passed??0),0),checksTotal:runs.reduce((n,r)=>n+(r.checks?.total??0),0)};
}
const change=(a:number|null,b:number|null)=>a===null||b===null||a===0?null:(1-b/a)*100;
export function compare(c:Cohort,control:string,candidate:string){
  validateCohort(c);assert(control!==candidate,'Distinct arms required');
  const groups=new Map<string,Run[]>();for(const r of c.runs){const k=JSON.stringify([r.agent,r.clientVersion,r.model,r.matchKey,r.workload,r.fixtureKey,r.pair]);const g=groups.get(k)??[];g.push(r);groups.set(k,g)}
  const matches:{key:string;control:Run;candidate:Run;recovered:boolean;tokenReduction:number|null;costReduction:number|null;wallReduction:number|null}[]=[];const excluded:string[]=[];
  for(const [key,g] of groups){const a=g.filter(r=>r.arm===control),b=g.filter(r=>r.arm===candidate);if(!a.length&&!b.length)continue;
    const aq=a.filter(r=>r.qualified),bq=b.filter(r=>r.qualified);
    if(aq.length!==1||bq.length!==1||aq[0].checks!.total!==bq[0].checks!.total){excluded.push(key);continue;}
    const x=aq[0],y=bq[0];const sameRate=JSON.stringify(x.rate)===JSON.stringify(y.rate);
    const ta=totals([x]),tb=totals([y]);matches.push({key,control:x,candidate:y,recovered:a.length!==1||b.length!==1,tokenReduction:change(ta.tokenTotal,tb.tokenTotal),costReduction:sameRate?change(ta.cost,tb.cost):null,wallReduction:change(ta.wallMs,tb.wallMs)});
  }
  // Do not pool percentages across different clients, models, or unmatched settings.
  const partitions=new Map<string,typeof matches>();for(const m of matches){const x=m.control,k=JSON.stringify([x.agent,x.clientVersion,x.model,x.matchKey]);const p=partitions.get(k)??[];p.push(m);partitions.set(k,p);}
  const summaries=[...partitions].map(([key,p])=>{const a=totals(p.map(m=>m.control)),b=totals(p.map(m=>m.candidate));return {key,control:a,candidate:b,pairs:p.length,tokenReduction:change(a.tokenTotal,b.tokenTotal),costReduction:p.every(m=>m.costReduction!==null)?change(a.cost,b.cost):null,wallReduction:change(a.wallMs,b.wallMs),strictGate:c.releaseGate===true&&excluded.length===0&&p.every(m=>!m.recovered&&(m.tokenReduction??-1)>0&&(m.costReduction??-1)>0&&(m.wallReduction??-1)>0)}});
  return {matches,excluded,summaries};
}
