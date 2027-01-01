import {readFileSync} from 'node:fs';
import {importV11} from './import-v11';
import {compare} from './metrics';
const file=process.argv[2]??'benchmarks/results/v1.1.0-extended/report-extended.json';
const cohort=importV11(JSON.parse(readFileSync(file,'utf8')),file);
const equal=(a:unknown,b:unknown)=>{if(a!==b)throw new Error(`Expected ${b}, received ${a}`)};
equal(cohort.runs.length,7);equal(cohort.runs.filter(r=>r.qualified).length,6);equal(cohort.runs.filter(r=>r.qualified).reduce((n,r)=>n+r.checks!.passed,0),588);
for(const [control,tokens,cost,wall] of [['A','83.76','76.01','64.05'],['D','60.60','55.78','21.08']] as const){const q=compare(cohort,control,'C');equal(q.matches.length,2);equal(q.summaries.length,1);const s=q.summaries[0];equal(s.tokenReduction?.toFixed(2),tokens);equal(s.costReduction?.toFixed(2),cost);equal(s.wallReduction?.toFixed(2),wall);equal(s.strictGate,false);console.log(`${control}: ${tokens}% tokens, ${cost}% estimated cost, ${wall}% wall time`);}
const download=compare(cohort,'D','C').matches.find(m=>m.control.workload==='download-integration');equal(download?.wallReduction?.toFixed(2),'-8.93');equal(download?.recovered,true);console.log('All published aggregates, correctness counts, regression and interrupted attempt reproduced.');
