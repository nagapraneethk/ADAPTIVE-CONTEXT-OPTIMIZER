// Investigate tail spikes without colocating baseline and candidate heaps.
// Two separate-process cohorts in reversed version order; only unmatched query timed.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { digest, Store } from "../store";
import { describe } from "./metrics";
const [root, mode, version] = process.argv.slice(2);
const expected="87515b3a34367f7dd2c59c841152b76f2eca8c4ec201cce78010ee5f08df0509";
if (!root || digest(readFileSync(resolve(root,"store.ts")))!==expected) throw new Error("Pass the exact released v0.2.0 source directory");
const samples=31, records=100000;
if (mode==="worker") {
  if (!["baseline","candidate"].includes(version)) throw new Error("Unknown worker");
  const Ctor=version==="baseline"?(await import(resolve(root,"store.ts"))).Store:Store;
  const store=new Ctor(import.meta.dir,":memory:");
  try {
    for(let i=0;i<records;i++) store.remember({task:"scale",step:i,category:"episodic",
      finding:"sample result "+i,source:"fixture:"+i,importance:5,verification:"observed"});
    // Include a broad query before unmatched warmup, as in the paired scale workload.
    store.retrieve("scale","sample result",6000);
    for(let i=0;i<3;i++) store.retrieve("scale","unmatched",6000);
    const timings:number[]=[], rss:number[]=[];
    for(let i=0;i<samples;i++){
      const start=performance.now(), packet=store.retrieve("scale","unmatched",6000);
      timings.push(performance.now()-start);
      if(packet.status!=="ok"||packet.memories.length||packet.critical.length||packet.corrupt.length)throw new Error("Unexpected packet");
      rss.push(process.memoryUsage().rss);
    }
    console.log(JSON.stringify({version,samples,latencyMs:describe(timings),rawMs:timings,
      sampledRssBytes:describe(rss),rawRssBytes:rss}));
  } finally {store.close();}
} else {
  const cohorts=[];
  for(const versions of [["baseline","candidate"],["candidate","baseline"]]){
    const results=[];
    for(const name of versions){
      const child=Bun.spawnSync([process.execPath,import.meta.path,root,"worker",name],
        {stdout:"pipe",stderr:"pipe",timeout:180000});
      if(child.exitCode!==0)throw new Error("Worker failed: "+child.stderr.toString());
      results.push(JSON.parse(child.stdout.toString()));
    }
    cohorts.push(results);
  }
  console.log(JSON.stringify({method:"independent process per engine; two reversed-order cohorts; RSS sampled after retrieval, not peak heap or peak RSS",
    baselineStoreSha256:expected,candidateStoreSha256:digest(readFileSync(new URL("../store.ts",import.meta.url))),
    records,query:"unmatched",environment:{bun:Bun.version,platform:process.platform,architecture:process.arch},cohorts},null,2));
}
