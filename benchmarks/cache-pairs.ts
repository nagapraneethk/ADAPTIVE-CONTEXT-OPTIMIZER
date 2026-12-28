// Check cache comparability before interpreting an uncached-token comparison.
// Never remove an unmatched run or substitute estimated cache counts.
import type { Measurement } from "./metrics";
type PairedMeasurement=Measurement&{pair:number};
export function cachePairs(runs:PairedMeasurement[],baseline:string,candidate:string,expectedPairs=3){
  const pairs=Array.from({length:expectedPairs},(_,i)=>{
    const group=runs.filter(r=>r.pair===i+1);
    const a=group.find(r=>r.strategy===baseline),b=group.find(r=>r.strategy===candidate);
    const valid=(r:PairedMeasurement|undefined)=>!!r&&r.measured&&r.complete&&r.passed&&
      Number.isSafeInteger(r.cachedTokens)&&r.cachedTokens>=0&&Number.isSafeInteger(r.inputTokens)&&r.inputTokens>=r.cachedTokens;
    const complete=group.length===2&&valid(a)&&valid(b);
    return {pair:i+1,complete,baselineCached:a?.cachedTokens??null,candidateCached:b?.cachedTokens??null,
      matched:complete&&a!.cachedTokens===b!.cachedTokens};
  });
  return {policy:"exact provider-reported cached-token counts per pair; no exclusions",
    pairs,comparable:runs.length===2*expectedPairs&&pairs.every(p=>p.matched)};
}
