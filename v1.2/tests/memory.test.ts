import {test,expect} from "bun:test";
import {mkdtempSync,rmSync} from "node:fs";
import {Database} from "bun:sqlite";
import {Store} from "../store";
import {Store as LegacyStore} from "../../v1.1/store";
import {memory} from "../memory";
import {schemas,validate} from "../validation";
const withStore=(fn:(s:Store,root:string)=>void)=>{
 const d=mkdtempSync("/tmp/aco-v12-memory.");
 const s=new Store(d,d+"/db");
 try{fn(s,d)}finally{s.close();rmSync(d,{recursive:true,force:true})}
};
const note={text:"Verified source location",source:"source.js",critical:true};
const save={task:"task",action:"save" as const,objective:"Repair",notes:[note],next:"Verify"};
const explicit={objective:"Repair",requirements:["Keep existing behavior"],phase:"edit",active:"",completed:[],pending:[],modified:[],validation:[],next:"Check"};
test("provisional memory preserves evidence, then permits exactly one explicit requirements initialization",()=>withStore(s=>{
 expect(memory(s,save)).toEqual({saved:1,duplicates:0,revision:1});
 expect(s.resume("task").requirementsPending).toBe(true);
 expect(memory(s,save)).toEqual({saved:0,duplicates:1,revision:1});
 expect(memory(s,{...save,next:"Continue"})).toEqual({saved:0,duplicates:1,revision:2});
 expect(s.resume("task").requirementsPending).toBe(true);
 expect(JSON.stringify(memory(s,{task:"task",action:"recall",boundary:true}))).toContain("requirementsPending");
 expect(()=>s.checkpoint("task",{...explicit,objective:"Different"},2)).toThrow();
 expect(()=>s.checkpoint("task",explicit,1)).toThrow();
 expect(s.checkpoint("task",explicit,2)).toEqual({revision:3});
 expect(s.resume("task").requirementsPending).toBeUndefined();
 expect(s.resume("task").state!.requirements).toEqual(explicit.requirements);
 expect(()=>s.checkpoint("task",{...explicit,requirements:["Changed"]},3)).toThrow();
 expect(()=>memory(s,{...save,requirements:["Changed"]})).toThrow();
 expect(JSON.stringify(memory(s,{task:"task",action:"recall",boundary:true}))).toContain(note.text);
}));
test("memory can finalize an existing provisional definition with no duplicate note rewritten",()=>withStore(s=>{
 memory(s,save);
 expect(memory(s,{...save,requirements:["a","a","b"]})).toEqual({saved:0,duplicates:1,revision:2});
 expect(s.resume("task").state!.requirements).toEqual(["a","b"]);
 expect(memory(s,{...save,requirements:["a","b"]})).toEqual({saved:0,duplicates:1,revision:2});
 expect(s.resume("task").requirementsPending).toBeUndefined();
 expect(()=>s.checkpoint("task",explicit,2)).toThrow();
}));
test("explicit empty, supplied initial and legacy immutable definitions are never redefined",()=>withStore((s,root)=>{
 s.checkpoint("explicit",{...explicit,requirements:[]},0);
 expect(()=>s.checkpoint("explicit",explicit,1)).toThrow();
 memory(s,{...save,task:"empty",requirements:[]});
 expect(s.resume("empty").requirementsPending).toBeUndefined();
 expect(()=>s.checkpoint("empty",explicit,1)).toThrow();
 memory(s,{...save,task:"known",requirements:explicit.requirements});
 expect(s.resume("known").state!.requirements).toEqual(explicit.requirements);
 expect(s.resume("known").requirementsPending).toBeUndefined();
 const old=new LegacyStore(root,root+"/db");
 try{old.checkpoint("legacy",{...explicit,requirements:[]},0)}finally{old.close()}
 expect(s.resume("legacy").requirementsPending).toBeUndefined();
 expect(()=>s.checkpoint("legacy",explicit,1)).toThrow();
}));
test("damaged history cannot reopen finalized requirements; failed note batch rolls back",()=>withStore((s,root)=>{
 memory(s,save);
 s.checkpoint("task",explicit,1);
 const db=new Database(root+"/db");
 try{db.run("UPDATE checkpoints SET checksum='invalid' WHERE task='task' AND revision=2")}finally{db.close()}
 expect(s.resume("task").requirementsPending).toBe(true);
 expect(s.resume("task").corrupt).toEqual([2]);
 expect(()=>s.checkpoint("task",{...explicit,requirements:["new"]},2)).toThrow();
 expect(()=>memory(s,{...save,requirements:["new"],notes:[{text:"Another finding",source:"source.js"}]})).toThrow();
 expect(s.inspect("task",false).records.length).toBe(1);
 expect(()=>memory(s,{...save,task:"bad",requirements:["api_key=sk-fakeexample"]})).toThrow();
 expect(s.inspect("bad",false).records.length).toBe(0);
 expect(s.resume("bad").state).toBeNull();
 expect(()=>memory(s,{...save,task:"invalid",requirements:[""]})).toThrow();
 expect(()=>memory(s,{task:"task",action:"recall",requirements:["x"]})).toThrow();
 expect(()=>validate(schemas.memory,{...save,requirementsPending:true})).toThrow();
 validate(schemas.memory,{...save,requirements:["Valid"]});
}));

test("mixed MCP tools initialize and finalize an actual provisional checkpoint",async()=>{
 const {Readable}=await import("node:stream");
 const {serve}=await import("../codex");
 const {parseConfiguration}=await import("../configuration");
 const root=mkdtempSync("/tmp/aco-v12-mcp."),s=new Store(root,root+"/db");
 try{
  const rows=[
   {jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-11-25"}},
   {jsonrpc:"2.0",method:"notifications/initialized"},
   {jsonrpc:"2.0",id:2,method:"tools/list"},
   {jsonrpc:"2.0",id:3,method:"tools/call",params:{name:"memory",arguments:save}},
   {jsonrpc:"2.0",id:4,method:"tools/call",params:{name:"checkpoint",arguments:{task:"task",state:explicit,revision:1}}},
   {jsonrpc:"2.0",id:5,method:"tools/call",params:{name:"checkpoint",arguments:{task:"task",state:{...explicit,requirements:["different"]},revision:2}}}
  ];
  const replies:any[]=[];
  await serve(s,Readable.from(rows.map(r=>JSON.stringify(r)+"\n")),r=>replies.push(r),parseConfiguration({tools:["memory","checkpoint"]}));
  expect(replies[0].result.serverInfo.version).toBe("1.2.0");
  expect(replies[1].result.tools.map((t:any)=>t.name)).toEqual(["memory","checkpoint"]);
  expect(JSON.parse(replies[2].result.content[0].text)).toEqual({saved:1,duplicates:0,revision:1});
  expect(JSON.parse(replies[3].result.content[0].text)).toEqual({revision:2});
  expect(replies[4].result.isError).toBe(true);
  expect(s.resume("task").state?.requirements).toEqual(explicit.requirements);
 }finally{s.close();rmSync(root,{recursive:true,force:true})}
});
