import { expect,test } from "bun:test";
import { cachePairs } from "../benchmarks/cache-pairs";
const runs=[1,2,3].flatMap(pair=>["baseline","candidate"].map(strategy=>({pair,strategy,elapsedMs:10,measured:true,complete:true,passed:true,inputTokens:strategy==="baseline"?22000:21600,cachedTokens:9000,outputTokens:20})));
test("cache control requires every paired provider cache count to match",()=>{
  expect(cachePairs(runs,"baseline","candidate").comparable).toBe(true);
  expect(cachePairs(runs.map((r,i)=>i===3?{...r,cachedTokens:11000}:r),"baseline","candidate").comparable).toBe(false);
  expect(cachePairs(runs.slice(0,5),"baseline","candidate").comparable).toBe(false);
  expect(cachePairs(runs.map((r,i)=>i===2?{...r,passed:false}:r),"baseline","candidate").comparable).toBe(false);
  expect(cachePairs(runs.map((r,i)=>i===2?{...r,cachedTokens:25000}:r),"baseline","candidate").comparable).toBe(false);
});
test("the actual December 27 report remains a failed cache-controlled comparison",async()=>{
  const report=await Bun.file(new URL("../benchmarks/results/0.4.0-packet-live-user-cache-mismatch.json",import.meta.url)).json();
  const diagnostic=cachePairs(report.runs,"v0.3.0","candidate");
  expect(report.runs.every((r:any)=>r.passed)).toBe(true);
  expect(diagnostic.pairs.map(p=>p.matched)).toEqual([true,false,false]);
  expect(diagnostic.comparable).toBe(false);
  expect(report.passed).toBe(false);
});
