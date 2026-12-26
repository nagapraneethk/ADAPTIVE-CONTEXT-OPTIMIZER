// Paired disk-backed cold-open, sparse scope and mixed read/write workloads.
// Database fixtures are synthetic but are persisted using the same schema and checksums.
import { Database } from "bun:sqlite";
import { chmodSync, copyFileSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Store, digest } from "../store";
import { describe } from "./metrics";

const [root] = process.argv.slice(2);
const expected = "87515b3a34367f7dd2c59c841152b76f2eca8c4ec201cce78010ee5f08df0509";
if (!root || digest(readFileSync(resolve(root, "store.ts"))) !== expected)
  throw new Error("Pass the exact released v0.2.0 source directory");
const { Store: Previous } = await import(resolve(root, "store.ts"));
const constructors = [Previous, Store];
const dir = mkdtempSync(join(tmpdir(), "aco-workload-"));
const paths = [join(dir, "baseline.sqlite"), join(dir, "candidate.sqlite")];
const size = 100000, samples = 31;
const inputs = { category:"episodic" as const, source:"fixture", importance:5, verification:"observed" as const };
const fixture = new Previous(dir, paths[0]);
fixture.close();
const db = new Database(paths[0]);
const report: unknown[] = [];
function compare(a:any,b:any) {
  const normalized = (p:any) => ({...p, critical:p.critical?.map(({id,...r}:any)=>r), memories:p.memories?.map(({id,...r}:any)=>r)});
  if (JSON.stringify(normalized(a)) !== JSON.stringify(normalized(b))) throw new Error("Packet mismatch");
  if (a.status !== "ok" || Buffer.byteLength(JSON.stringify(a)) > 6000 || Buffer.byteLength(JSON.stringify(b)) > 6000)
    throw new Error("Unexpected packet budget");
}
const summary = (values:number[][]) => ({baseline:describe(values[0]),candidate:describe(values[1]),rawMs:values});
try {
  const insert=db.query("INSERT INTO records VALUES (?,?,?,?,?,?)");
  db.transaction(() => {
    for (let i=0;i<size;i++) {
      const task=i<10000?"dense":"scope-"+Math.floor((i-10000)/1000);
      const category=i%1000===0?"semantic":"episodic";
      const content={...inputs,task,category,finding:"ledger result "+i,files:[],symbols:[],dependsOn:[],subject:"",outstanding:false,snapshot:[]};
      const hash=digest(JSON.stringify(content));
      const record={...content,id:"seed-"+i,step:i,timestamp:"2026-12-26T00:00:00.000Z",version:1,contentHash:hash};
      const body=JSON.stringify(record);
      insert.run(record.id,task,category,body,digest(body),hash);
    }
  })();
  db.close();
  copyFileSync(paths[0],paths[1]); chmodSync(paths[1],0o600);
  const baselineBytes=statSync(paths[0]).size;
  const start=performance.now();
  const migrated=new Store(dir,paths[1]); migrated.close();
  const indexInstallMs=performance.now()-start;
  const candidateBytes=statSync(paths[1]).size;
  for (const task of ["scope-0","dense","missing"]) {
    const open:number[][]=[[],[]], retrieval:number[][]=[[],[]], total:number[][]=[[],[]];
    for (let i=0;i<samples;i++) {
      const packets:any[]=[];
      for (const j of i%2?[1,0]:[0,1]) {
        const start=performance.now(), store=new constructors[j](dir,paths[j]), opened=performance.now();
        try {
          packets[j]=store.retrieve(task,"ledger result",6000);
          const end=performance.now();
          open[j].push(opened-start); retrieval[j].push(end-opened); total[j].push(end-start);
        } finally { store.close(); }
      }
      compare(packets[0],packets[1]);
    }
    report.push({workload:"cold store open + retrieval (OS cache not flushed)",task,samples,openMs:summary(open),retrievalMs:summary(retrieval),totalMs:summary(total),equalPackets:true});
  }
  const stores=constructors.map((Ctor,i)=>new Ctor(dir,paths[i]));
  try {
    const switching:number[][]=[[],[]], writes:number[][]=[[],[]], reads:number[][]=[[],[]], mixed:number[][]=[[],[]];
    for (let i=0;i<samples;i++) {
      const task="scope-"+(i%3), packets:any[]=[];
      for (const j of i%2?[1,0]:[0,1]) {
        const start=performance.now();
        packets[j]=stores[j].retrieve(task,"ledger",6000);
        switching[j].push(performance.now()-start);
      }
      compare(packets[0],packets[1]);
    }
    for (let i=0;i<samples;i++) {
      const packets:any[]=[];
      for (const j of i%2?[1,0]:[0,1]) {
        const start=performance.now();
        stores[j].remember({...inputs,task:"scope-0",step:size+i,finding:"ledger live write "+i});
        const written=performance.now();
        packets[j]=stores[j].retrieve("scope-0","ledger",6000);
        const end=performance.now();
        writes[j].push(written-start); reads[j].push(end-written); mixed[j].push(end-start);
      }
      compare(packets[0],packets[1]);
    }
    report.push({workload:"alternating task scope",samples,retrievalMs:summary(switching),equalPackets:true});
    report.push({workload:"one durable remember + one retrieve in same store",samples,writeMs:summary(writes),retrievalMs:summary(reads),totalMs:summary(mixed),equalPackets:true});
  } finally { stores.forEach(s=>s.close()); }
  console.log(JSON.stringify({baselineStoreSha256:expected,candidateStoreSha256:digest(readFileSync(new URL("../store.ts",import.meta.url))),records:size,environment:{bun:Bun.version,platform:process.platform,architecture:process.arch},
    indexes:{baselineBytes,candidateBytes,additionalBytes:candidateBytes-baselineBytes,indexInstallMs},report},null,2));
} finally {
  try { db.close(); } catch {}
  rmSync(dir,{recursive:true,force:true});
}
