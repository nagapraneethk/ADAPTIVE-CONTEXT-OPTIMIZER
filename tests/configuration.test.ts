import { test,expect } from "bun:test";
import { Store } from "../store";
import { parseConfiguration, defaultConfiguration, limitToolArguments, loadConfiguration } from "../configuration";
import { serve } from "../codex";
import { Readable } from "node:stream";
import { dashboard,setupSnippet } from "../diagnostics";
test("MCP configuration is explicit, bounded, and refuses unknown fields and retention",()=>{
  expect(defaultConfiguration().tools).toEqual(["retrieve","remember","checkpoint","evidence_page"]);
  expect(()=>parseConfiguration({tools:["unknown"]})).toThrow();
  expect(()=>parseConfiguration({extra:true})).toThrow();
  const config=parseConfiguration({tools:["retrieve","extract"],maxPacketBytes:500,maxExtractBytes:300});
  expect(limitToolArguments(config,"retrieve",{limit:5000}).limit).toBe(500);
  expect(()=>limitToolArguments(config,"extract",{retain:true})).toThrow();
  expect(()=>limitToolArguments(config,"remember",{})).toThrow();
});
test("MCP advertises and invokes only enabled tools; aggregate diagnostics contain no finding text",async()=>{
  const store=new Store(import.meta.dir,":memory:");
  try{
    store.remember({task:"one",step:1,category:"critical",finding:"private finding",source:"fixture",importance:10,verification:"observed"});
    const config=parseConfiguration({tools:["diagnostics","retrieve"],maxPacketBytes:200});
    const requests=[
      {id:1,method:"initialize"},{method:"notifications/initialized"},{id:2,method:"tools/list"},
      {id:3,method:"tools/call",params:{name:"remember",arguments:{}}},
      {id:4,method:"tools/call",params:{name:"retrieve",arguments:{task:"one",query:"",limit:9000}}},
      {id:5,method:"tools/call",params:{name:"diagnostics",arguments:{}}},
    ].map(r=>JSON.stringify({jsonrpc:"2.0",...r})+"\n");
    const output:any[]=[];await serve(store,Readable.from(requests),x=>output.push(x),config);
    expect(output[1].result.tools.map((t:any)=>t.name)).toEqual(["retrieve","diagnostics"]);
    expect(output[2].result.isError).toBe(true);
    expect(JSON.parse(output[3].result.content[0].text).status).toBe("overflow");
    expect(JSON.stringify(output[4])).not.toContain("private finding");
    expect(dashboard(store,config)).not.toContain("private finding");
    expect(setupSnippet("/bin/bun",["/path/cli.ts","mcp"],"/tmp/project").toml).toContain("adaptive_context");
  }finally{store.close();}
});
