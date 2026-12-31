import {test,expect} from "bun:test";
import {budgetConfig, outputTokenLimit,conciseGuidance} from "./output-budget";
import {externalConfig} from "./external";
import {plan,prompt,tasks,activeArm} from "./tasks";
test("candidate output cap applies even when memory is bypassed; A and B controls unchanged",()=>{
 const paths={work:"/tmp/work",home:"/tmp/home",state:"/tmp/state",bundle:"/tmp/bundle",bun:"bun"};
 expect(budgetConfig(false)).toBe("");
 expect(externalConfig("A",paths,undefined,"gpt-6.2-sol",true)).toContain("tool_output_token_limit = 4096");
 expect(externalConfig("A",paths,undefined,"gpt-6.2-sol")).not.toContain("tool_output_token_limit");
 expect(externalConfig("B",paths,"http://127.0.0.1:1234/mcp","gpt-6.2-sol")).not.toContain("tool_output_token_limit");
 const p=plan("pilot"),t=tasks.find(t=>t.id==="suffix-range")!;
 expect(activeArm(t,"C")).toBe("A");
 expect(prompt(t,p.find(s=>s.task===t.id&&s.arm==="C")!,0)).toContain(conciseGuidance);
 expect(prompt(t,p.find(s=>s.task===t.id&&s.arm==="A")!,0)).not.toContain(conciseGuidance);
 expect(outputTokenLimit).toBe(4096);
});
test("memory failure categories are retained without exposing raw error content",async()=>{
 const {Trace}=await import("./trace");
 const t=new Trace("C");t.thread="thread";
 const receipt=t.ingest({method:"item/completed",params:{threadId:"thread",turnId:"turn",
  item:{id:"x",type:"mcpToolCall",server:"adaptive_context",tool:"memory",status:"failed",result:{isError:true,content:[{type:"text",text:JSON.stringify({code:"INVALID_INPUT",message:"private diagnostic"})}]}}}});
 expect((receipt as any).errorCode).toBe("INVALID_INPUT");
 expect(JSON.stringify(receipt)).not.toContain("private diagnostic");
});
