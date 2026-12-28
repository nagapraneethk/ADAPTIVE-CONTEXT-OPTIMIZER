// Recognize independently completed, simple read/test invocations, not arbitrary shell text.
type Command={command:string;exitCode:number|null;status:string};
const required=["core.ts","service.ts","public.test.ts"];
function body(text:string){
  const t=text.trim();
  // Codex often wraps the command in a login shell, and reports that exact wrapper.
  return t.match(/^(?:\/[^\s]+\/)?(?:zsh|bash|sh)\s+-lc\s+(['"])([\s\S]*)\1$/)?.[2]??t;
}
export function readEvidence(commands:Command[]){
  const seen=new Set<string>();
  for(const c of commands){
    if(c.exitCode!==0||c.status!=="completed")continue;
    const t=body(c.command);
    const match=t.match(/^cat\s+((?:\.?\/?[\w.]+(?:\s+|$))+)$/);
    if(!match)continue;
    const paths=match[1].trim().split(/\s+/).map(p=>p.replace(/^\.\//,""));
    if(paths.some(p=>!required.includes(p)))continue;
    paths.forEach(p=>seen.add(p));
  }
  return {files:required.map(file=>({file,read:seen.has(file)})),passed:required.every(p=>seen.has(p))};
}
export function isPublicTest(command:string){
  return /^bun\s+test\s+(?:\.\/)?public\.test\.ts$/.test(body(command));
}
