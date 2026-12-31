import type {Cohort} from "./tasks";
export type Metric={total:number;cost:number|null;wallMs:number;codingOperations:number;normalized:number|null};
type Group={kind:string;A:Metric;B:Metric;C:Metric;task:string;pair:number};
type Row={attempts:{inferenceStarted:boolean}[]};
export function gate(groups:Group[],rows:Row[],qualified:boolean,cohort:Cohort){
 const issues:string[]=[];
 const enough=groups.length===(cohort==="pilot"?1:cohort==="extended"?2:6);
 if(!qualified||!enough||rows.length!==groups.length*3)issues.push("incomplete-cohort");
 if(rows.some(r=>r.attempts.filter(a=>a.inferenceStarted).length!==1))issues.push("multiple-or-missing-inference-attempts");
 for(const g of groups){
  const id=g.task+"."+g.pair;
  if(g.kind!=="full")issues.push(id+":incomplete-metering");
  if(!Number.isSafeInteger(g.A.codingOperations)||g.A.codingOperations<100||g.A.codingOperations>200)issues.push(id+":outside-100-200-baseline-operations");
  for(const base of ["A","B"] as const){
   const b=g[base],c=g.C;
   const positive=(v:number|null):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>0;
   if(!positive(c.total)||!positive(b.total)||c.total>b.total*.9)issues.push(id+":tokens-vs-"+base);
   if(!positive(c.cost)||!positive(b.cost)||c.cost>b.cost*.9)issues.push(id+":cost-vs-"+base);
   if(!positive(c.normalized)||!positive(b.normalized)||c.normalized>b.normalized)issues.push(id+":normalized-cost-vs-"+base);
   if(!positive(c.wallMs)||!positive(b.wallMs)||c.wallMs>b.wallMs*.95)issues.push(id+":runtime-vs-"+base);
  }
 }
 const passed=issues.length===0;
 return {passed,issues,releaseEligible:passed&&(cohort==="long"||cohort==="full"),thresholds:{baselineOperations:[100,200],tokenReduction:.1,observedCostReduction:.1,normalizedCostNoRegression:true,runtimeReduction:.05},publication:"manual review only"};
}
