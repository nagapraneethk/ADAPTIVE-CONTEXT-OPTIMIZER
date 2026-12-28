// Retrospective analysis of ALL two exact-answer cohorts; no model calls, no
// claim of actual cost savings or upgrade of the strict matched-cache gate.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {cachePairs} from "./cache-pairs";
import {compare,summarize} from "./metrics";
const files=["0.4.0-packet-live-user-cache-mismatch.json","0.4.0-packet-live-user-second-retest.json"];
const sourceHash="939bbdd2e088cb3517167dce4caf0731e16395061d28404344ee2e7af458fd53";
const packetHash="787e09f21bdd24c5e8132d8f6be463afc13cd019e350150d306752810957b789";
const cohorts=files.map(file=>{
  const r=JSON.parse(readFileSync(join(import.meta.dir,"results",file),"utf8"));
  if(r.model!=="gpt-5.6-sol"||r.provenance?.baseline!==sourceHash||r.provenance?.candidate!==sourceHash||r.provenance?.adaptive!==packetHash||
    r.packetBytes?.compact>=r.packetBytes?.plain||r.runs?.length!==6)throw Error("Unexpected evidence "+file);
  const cache=cachePairs(r.runs,"v0.3.0","candidate");
  const pairs=cache.pairs.map(p=>{
    if(!p.complete)throw Error("Incomplete evidence");
    const [a,b]=["v0.3.0","candidate"].map(strategy=>r.runs.find((run:any)=>run.strategy===strategy&&run.pair===p.pair));
    if([a,b].some(run=>run.diagnostics?.passed!==true||run.tools!==0||run.unexpectedTools!==0||run.exitCode!==0))throw Error("Invalid answer evidence");
    const sharedCache=Math.min(a.cachedTokens,b.cachedTokens);
    return {pair:p.pair,observed:{baselineCached:a.cachedTokens,candidateCached:b.cachedTokens},
      normalizedScenario:{sharedCache,baselineUncached:a.inputTokens-sharedCache,candidateUncached:b.inputTokens-sharedCache},
      inputReduction:a.inputTokens-b.inputTokens,outputNonRegression:b.outputTokens<=a.outputTokens,
      intrinsicNonRegression:b.inputTokens<a.inputTokens&&b.outputTokens<=a.outputTokens};
  });
  return {file,cache,observedComparison:compare(r.runs,"v0.3.0","candidate",null),pairs,runs:r.runs};
});
const runs=cohorts.flatMap(c=>c.runs);
const intrinsicPassed=cohorts.every(c=>c.pairs.every(p=>p.intrinsicNonRegression)&&c.observedComparison.metrics?.filter(m=>m.field!=="uncached").every(m=>m.passed));
const actualCacheGatePassed=cohorts.every(c=>c.cache.comparable&&c.observedComparison.nonRegression===true);
console.log(JSON.stringify({scope:"retrospective paired evidence; equal absolute cache is a hypothetical cost scenario, not measured provider billing",
  intrinsicPassed,actualCacheGatePassed,observedSummary:summarize(runs,null),cohorts:cohorts.map(({runs,...c})=>c),
  passed:intrinsicPassed&&actualCacheGatePassed},null,2));
if(!intrinsicPassed||!actualCacheGatePassed)process.exitCode=1;
