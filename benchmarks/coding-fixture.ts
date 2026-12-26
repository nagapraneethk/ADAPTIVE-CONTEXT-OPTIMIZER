// Self-contained, benign coding fixtures. Only one return expression may change.
// The independent grader checks the edited bytes against an approved pure function
// before executing any model-edited code on the benchmark host.
import { mkdirSync, readFileSync, readdirSync, writeFileSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { sha256 } from "./live-runner";

export const codingFixtures = [
  {name:"retry", signature:"retry(receipt: string, attempt: number)", old:'attempt > 1 ? "replacement" : receipt',
    fixed:"receipt", cause:"replaces_original_on_retry",
    publicCases:[["alpha",1,"alpha"],["alpha",2,"alpha"]],
    privateCases:[["beta",3,"beta"],["",9,""],["雪",5,"雪"]]},
  {name:"quantity", signature:"quantity(available: number, requested: number)", old:"Math.max(0, Math.max(available, requested))",
    fixed:"Math.max(0, Math.min(available, requested))", cause:"uses_max_instead_of_min",
    publicCases:[[10,3,3],[3,10,3]],
    privateCases:[[1,0,0],[0,3,0],[4,4,4],[-1,5,0],[10,-2,0]]},
  {name:"shipping", signature:"shipping(total: number, threshold: number)", old:"total > threshold ? 0 : 5",
    fixed:"total >= threshold ? 0 : 5", cause:"excludes_threshold_equality",
    publicCases:[[49,50,5],[50,50,0]],
    privateCases:[[50,49,0],[99,99,0],[0,1,5],[1,1,0]]},
] as const;
export type CodingFixture = typeof codingFixtures[number];
const source = (f:CodingFixture, fixed=false) => `export function ${f.signature} {\n  return ${fixed?f.fixed:f.old};\n}\n`;
const checks = (f:CodingFixture, cases:readonly (readonly unknown[])[]) => `import { test, expect } from "bun:test";\nimport { ${f.name} } from "./logic";\n${cases.map((c,i)=>`test("case ${i+1}", () => expect(${f.name}(${JSON.stringify(c[0])}, ${JSON.stringify(c[1])})).toEqual(${JSON.stringify(c[2])}));`).join("\n")}\n`;
export function prepareCodingFixture(root:string, f:CodingFixture) {
  mkdirSync(root,{recursive:true});
  writeFileSync(join(root,"logic.ts"),source(f));
  writeFileSync(join(root,"logic.test.ts"),checks(f,f.publicCases));
}
export const codingObjective=(f:CodingFixture)=>`Repair the ${f.name} regression in logic.ts. Preserve the function signature, all other bytes, and public tests. Change only the return expression using conventional spacing. Work only inside this temporary fixture; no network, additional packages, other directories, external tools, or test edits.`;
export const diagnosis=(f:CodingFixture)=>({file:"logic.ts",symbol:f.name,cause:f.cause});
export const completed=(f:CodingFixture)=>({...diagnosis(f),result:"verified"});
export function codingReportMatches(answer:string, expected:Record<string,string>) {
  try {
    const text=answer.trim();
    // Exact JSON or one fenced JSON object; arbitrary surrounding text is rejected.
    const fenced=text.match(/^\`\`\`(?:json)?\s*\n([\s\S]*?)\n\`\`\`$/i);
    const parsed=JSON.parse(fenced?fenced[1]:text);
    return parsed && typeof parsed==="object" && !Array.isArray(parsed) &&
      Object.keys(parsed).length===Object.keys(expected).length &&
      Object.entries(expected).every(([k,v])=>parsed[k]===v && Object.hasOwn(parsed,k));
  } catch {return false;}
}
export function unchangedFixture(root:string,f:CodingFixture) {
  return readFileSync(join(root,"logic.ts"),"utf8")===source(f) &&
    readFileSync(join(root,"logic.test.ts"),"utf8")===checks(f,f.publicCases);
}
export async function gradeCodingFixture(root:string,f:CodingFixture,gradeDir:string) {
  const names=readdirSync(root).sort();
  if(JSON.stringify(names)!==JSON.stringify(["logic.test.ts","logic.ts"]) ||
    names.some(n=>!lstatSync(join(root,n)).isFile())) return {passed:false,reason:"unexpected fixture contents"};
  const actual=readFileSync(join(root,"logic.ts"),"utf8");
  if(actual.trim()!==source(f,true).trim() || readFileSync(join(root,"logic.test.ts"),"utf8")!==checks(f,f.publicCases))
    return {passed:false,reason:"source outside approved pure implementation or altered tests"};
  // Only the allowlisted, byte-verified pure function is executed; the independent
  // cases were not presented as the public test file.
  mkdirSync(gradeDir,{recursive:true});
  writeFileSync(join(gradeDir,"logic.ts"),actual);
  writeFileSync(join(gradeDir,"grade.test.ts"),checks(f,[...f.publicCases,...f.privateCases]));
  const child=Bun.spawn([process.execPath,"test","grade.test.ts"],{cwd:gradeDir,stdout:"pipe",stderr:"pipe"});
  const timer=setTimeout(()=>child.kill(),10000);
  try {
    const [out,err,exitCode]=await Promise.all([new Response(child.stdout).text(),new Response(child.stderr).text(),child.exited]);
    return {passed:exitCode===0,exitCode,cases:f.publicCases.length+f.privateCases.length,sourceSha256:sha256(actual),
      graderOutputSha256:sha256(out+err)};
  } finally {clearTimeout(timer);}
}
export function applyReferenceFix(root:string,f:CodingFixture) {
  writeFileSync(join(root,"logic.ts"),source(f,true));
}
