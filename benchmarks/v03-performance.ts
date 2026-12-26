// Paired local retrieval comparison with the released v0.2.0 source. No inference.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { Store } from "../store";
import { describe } from "./metrics";
const [root, sizeArgument = "1000,10000,100000"] = process.argv.slice(2);
const expected = "87515b3a34367f7dd2c59c841152b76f2eca8c4ec201cce78010ee5f08df0509";
if (!root || createHash("sha256").update(readFileSync(resolve(root,"store.ts"))).digest("hex") !== expected)
  throw new Error("Pass the exact released v0.2.0 source directory");
const sizes = sizeArgument.split(",").map(Number);
if (!sizes.length || sizes.some((n,i)=>!Number.isSafeInteger(n)||n<1||n>100000||(i>0&&n<=sizes[i-1]))) throw new Error("Invalid ascending sizes");
const { Store: Previous } = await import(resolve(root,"store.ts"));
const stores = [new Previous(import.meta.dir,":memory:"), new Store(import.meta.dir,":memory:")];
const report = [];
const compare = (a:any,b:any) => {
  const normalize = (p:any) => ({...p, critical:p.critical?.map(({id,...record}:any)=>record), memories:p.memories?.map(({id,...record}:any)=>record)});
  if (JSON.stringify(normalize(a))!==JSON.stringify(normalize(b))) throw new Error("Selected packet changed");
};
let seeded=0;
try {
  for (const n of sizes) {
    for (;seeded<n;seeded++) for (const store of stores) store.remember({task:"scale",step:seeded,category:"episodic",
      finding:"sample result "+seeded,source:"fixture:"+seeded,importance:5,verification:"observed"});
    for (const query of ["sample result","result "+Math.floor(n/2),"unmatched"]) {
      const first: number[]=[];
      const initial=stores.map((store,index)=>{const start=performance.now();const packet=store.retrieve("scale",query,6000);first[index]=performance.now()-start;return packet;});
      compare(initial[0],initial[1]);
      for(const store of stores) for(let i=0;i<3;i++)store.retrieve("scale",query,6000);
      const times:number[][]=[[],[]],samples=n>=100000?21:31;
      for(let i=0;i<samples;i++){
        const packets:any[]=[];
        for(const index of i%2?[1,0]:[0,1]){
          const start=performance.now();packets[index]=stores[index].retrieve("scale",query,6000);times[index].push(performance.now()-start);
          if(packets[index].status!=="ok"||Buffer.byteLength(JSON.stringify(packets[index]))>6000)throw new Error("Invalid budget");
        }
        compare(packets[0],packets[1]);
      }
      report.push({records:n,query,samples,firstMs:{baseline:first[0],candidate:first[1]},baseline:describe(times[0]),candidate:describe(times[1]),rawMs:{baseline:times[0],candidate:times[1]},equalPackets:true});
    }
  }
} finally { stores.forEach(store=>store.close()); }
console.log(JSON.stringify({method:"in-memory SQLite, alternating warm retrieval; first retrieval per query is descriptive and not necessarily cold",baselineStoreSha256:expected,candidateStoreSha256:createHash("sha256").update(readFileSync(new URL("../store.ts",import.meta.url))).digest("hex"),
 environment:{bun:Bun.version,platform:process.platform,architecture:process.arch},report},null,2));
