import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Database } from "bun:sqlite";
import { Store, digest } from "../store";
const [root] = process.argv.slice(2);
const expected = "87515b3a34367f7dd2c59c841152b76f2eca8c4ec201cce78010ee5f08df0509";
if (!root || digest(readFileSync(resolve(root,"store.ts")))!==expected) throw new Error("Pass the exact v0.2.0 source directory");
const {Store:Previous}=await import(resolve(root,"store.ts"));
const fixture=mkdtempSync(join(tmpdir(),"aco-differential-"));
const path=join(fixture,"data.sqlite");
const candidate=new Store(fixture,path);
const baseline=new Previous(fixture,path);
let comparisons=0;
const queries=["", "ledger", "payment retry", "symbols: alpha", "fixture.ts", "中文", "unmatched"];
const budgets=[0,100,257,511,1024,2048,6000,16000];
function compare(){
  for (const task of ["one","two","missing"]) for(const query of queries) for(const limit of budgets){
    const before=baseline.retrieve(task,query,limit), after=candidate.retrieve(task,query,limit);
    if(JSON.stringify(before)!==JSON.stringify(after)) throw new Error("Packet mismatch: "+JSON.stringify({task,query,limit}));
    comparisons++;
  }
}
try{
  writeFileSync(join(fixture,"fixture.ts"),"source v1");
  const ids:string[]=[];
  const categories=["working","episodic","semantic","critical"] as const;
  for(let i=0;i<80;i++){
    const rec=candidate.remember({task:i%3===0?"two":"one",step:i,category:categories[i%4],
      finding:(i%2===0?"ledger retry ":"payment 中文 ")+i+" 😀 "+ "x".repeat(i%7*40),
      source:"fixture:"+i,importance:i%11,verification:"observed",subject:i%9===0?"conflict":"",
      outstanding:i%7===0,files:i%5===0?["fixture.ts"]:[],symbols:i%6===0?["alpha"]:[]});
    ids.push(rec.id);
  }
  compare();
  writeFileSync(join(fixture,"fixture.ts"),"source changed");
  baseline.transitionCritical("one",ids[7],"resolved","reviewed",ids[7]);
  compare();
  const external=new Database(path);
  try{external.run("UPDATE records SET body='corrupt' WHERE id=?", [ids[11]]);}
  finally{external.close();}
  compare();
  baseline.erase("two","two");
  compare();
  console.log(JSON.stringify({passed:true,comparisons,baselineStoreSha256:expected,candidateStoreSha256:digest(readFileSync(new URL("../store.ts",import.meta.url))),method:"exact JSON packet equality on shared SQLite fixture including critical lifecycle, Unicode, corruption, stale source, semantic scope, and deletion"},null,2));
} finally {baseline.close();candidate.close();rmSync(fixture,{recursive:true,force:true});}
