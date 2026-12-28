// Small multi-module coding repositories. The host grader executes only exact
// approved pure source modules; generated/private tests are never agent-edited.
import { mkdirSync, readFileSync, writeFileSync, readdirSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { sha256 } from "./live-runner";
type SourcePair={before:string;after:string;approved:string[]};
const pair=(signature:string,before:string,after:string,imports="",alternatives:string[]=[]):SourcePair=>({
  before:imports+`export function ${signature} {\n  return ${before};\n}\n`,
  after:imports+`export function ${signature} {\n  return ${after};\n}\n`,
  approved:[after,...alternatives].map(expression=>imports+`export function ${signature} {\n  return ${expression};\n}\n`)
});
const cases=(...tests:string[])=>tests.map((t,i)=>`test("case ${i+1}", () => ${t});`).join("\n")+"\n";
const header='import { test, expect } from "bun:test";\n';
export const repositories=[
  {name:"inventory",cause:"reserved_addition_and_maximum",objective:"Calculate nonnegative available stock after reservations, and fulfill no more than available stock or nonnegative requested quantity.",
    files:{
      "core.ts":pair("stock(total: number, reserved: number)","Math.max(0, total + reserved)","Math.max(0, total - reserved)","",["Math.max(total - reserved, 0)"]),
      "service.ts":pair("quantity(total: number, reserved: number, requested: number)","Math.max(0, Math.max(stock(total, reserved), requested))","Math.max(0, Math.min(stock(total, reserved), requested))", 'import { stock } from "./core";\n',[
        "Math.max(0, Math.min(requested, stock(total, reserved)))",
        "Math.max(Math.min(stock(total, reserved), requested), 0)",
        "Math.max(Math.min(requested, stock(total, reserved)), 0)",
        "Math.min(stock(total, reserved), Math.max(0, requested))",
        "Math.min(Math.max(0, requested), stock(total, reserved))",
        "Math.min(stock(total, reserved), Math.max(requested, 0))",
        "Math.min(Math.max(requested, 0), stock(total, reserved))"
      ]),
    },
    imports:'import { stock } from "./core";\nimport { quantity } from "./service";\n',
    public:cases("expect(stock(10, 4)).toBe(6)","expect(quantity(10, 4, 9)).toBe(6)"),
    private:cases("expect(stock(2, 4)).toBe(0)","expect(quantity(20, 1, 3)).toBe(3)","expect(quantity(20, 1, -1)).toBe(0)","expect(quantity(2, 4, 8)).toBe(0)")},
  {name:"invoice",cause:"threshold_equality_and_double_fee",objective:"Shipping is free at or above threshold, otherwise costs 5; invoice total adds the shipping fee exactly once.",
    files:{
      "core.ts":pair("fee(total: number, threshold: number)","total > threshold ? 0 : 5","total >= threshold ? 0 : 5","",["threshold <= total ? 0 : 5"]),
      "service.ts":pair("invoice(total: number, threshold: number)","total + fee(total, threshold) * 2","total + fee(total, threshold)",'import { fee } from "./core";\n',["fee(total, threshold) + total"]),
    },
    imports:'import { fee } from "./core";\nimport { invoice } from "./service";\n',
    public:cases("expect(fee(50, 50)).toBe(0)","expect(invoice(30, 50)).toBe(35)"),
    private:cases("expect(fee(0, 1)).toBe(5)","expect(invoice(99, 99)).toBe(99)","expect(invoice(51, 50)).toBe(51)","expect(invoice(0, 1)).toBe(5)")},
  {name:"receipts",cause:"retry_replacement_and_case_change",objective:"Retries preserve the original receipt exactly, and the display label prefixes receipt: without changing case.",
    files:{
      "core.ts":pair("retryReceipt(previous: string, attempt: number)",'attempt > 1 ? "replacement" : previous',"previous"),
      "service.ts":pair("receiptLabel(previous: string, attempt: number)",'"receipt:" + retryReceipt(previous, attempt).toUpperCase()','"receipt:" + retryReceipt(previous, attempt)','import { retryReceipt } from "./core";\n',["'receipt:' + retryReceipt(previous, attempt)"]),
    },
    imports:'import { retryReceipt } from "./core";\nimport { receiptLabel } from "./service";\n',
    public:cases('expect(retryReceipt("aBc", 2)).toBe("aBc")','expect(receiptLabel("aBc", 1)).toBe("receipt:aBc")'),
    private:cases('expect(retryReceipt("", 9)).toBe("")','expect(receiptLabel("雪", 3)).toBe("receipt:雪")','expect(receiptLabel("Mixed", 4)).toBe("receipt:Mixed")','expect(retryReceipt("x", 1)).toBe("x")')},
] as const;
export type RepositoryFixture=typeof repositories[number];
const publicTest=(f:RepositoryFixture)=>header+f.imports+f.public;
// Private test names are separate to avoid duplicate test names.
const privateTest=(f:RepositoryFixture)=>header+f.imports+f.private;
export function prepareRepository(root:string,f:RepositoryFixture) {
  mkdirSync(root,{recursive:true});
  for(const [file,content] of Object.entries(f.files))writeFileSync(join(root,file),content.before);
  writeFileSync(join(root,"public.test.ts"),publicTest(f));
}
export function unchangedRepository(root:string,f:RepositoryFixture) {
  return Object.entries(f.files).every(([file,content])=>readFileSync(join(root,file),"utf8")===content.before)&&
    readFileSync(join(root,"public.test.ts"),"utf8")===publicTest(f);
}
export function repairReference(root:string,f:RepositoryFixture) {
  for(const [file,content] of Object.entries(f.files))writeFileSync(join(root,file),content.after);
}
export async function runRepositoryTests(root:string,args=["public.test.ts"]) {
  const child=Bun.spawn([process.execPath,"test",...args],{cwd:root,stdout:"pipe",stderr:"pipe"});
  const timer=setTimeout(()=>child.kill(),10000);
  try{
    const [stdout,stderr,exitCode]=await Promise.all([new Response(child.stdout).text(),new Response(child.stderr).text(),child.exited]);
    return {exitCode,outputSha256:sha256(stdout+stderr)};
  }finally{clearTimeout(timer);}
}
export async function gradeRepository(root:string,f:RepositoryFixture,gradeDir:string){
  const expected=[...Object.keys(f.files),"public.test.ts"].sort(),actual=readdirSync(root).sort();
  if(JSON.stringify(actual)!==JSON.stringify(expected)||actual.some(file=>!lstatSync(join(root,file)).isFile()))
    return {passed:false,reason:"unexpected files"};
  if(readFileSync(join(root,"public.test.ts"),"utf8")!==publicTest(f))
    return {passed:false,reason:"changed public tests"};
  const approved:Record<string,string>={};
  const sourceChecks=[];
  for(const [file,content] of Object.entries(f.files)){
    const submitted=readFileSync(join(root,file),"utf8");
    // Only permit whitespace changes inside an approved pure return expression.
    // All surrounding source bytes (except external leading/trailing whitespace) stay fixed.
    const match=(text:string)=>text.trim().match(/^([\s\S]*?\n  return )([^\n;]+)(;\n})$/);
    const actual=match(submitted);
    const tokens=(expr:string)=>expr.match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[A-Za-z_$][\w$]*|\d+|>=|<=|===|!==|[^\s]/g)?.join("\u0000");
    const trusted=content.approved.find(source=>{
      const candidate=match(source);
      return actual&&candidate&&actual[1]===candidate[1]&&actual[3]===candidate[3]&&tokens(actual[2])===tokens(candidate[2]);
    });
    sourceChecks.push({file,approved:!!trusted,sha256:sha256(submitted)});
    if(trusted)approved[file]=trusted;
  }
  if(sourceChecks.some(c=>!c.approved))return {passed:false,reason:"unapproved return expression or modified surrounding source",sourceChecks};
  mkdirSync(gradeDir,{recursive:true});
  // Execute only matched, pre-authored source from the approved catalog, never raw agent output.
  for(const [file,source] of Object.entries(approved))writeFileSync(join(gradeDir,file),source);
  writeFileSync(join(gradeDir,"public.test.ts"),publicTest(f));
  writeFileSync(join(gradeDir,"private.test.ts"),privateTest(f));
  const outcome=await runRepositoryTests(gradeDir,["public.test.ts","private.test.ts"]);
  return {passed:outcome.exitCode===0,...outcome,cases:6,sourceChecks,sourceSha256:sha256(JSON.stringify(Object.entries(approved)))};
}
