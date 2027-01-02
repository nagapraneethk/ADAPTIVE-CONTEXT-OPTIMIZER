// Deterministic approved R2 source delta; shared by preparation and release replay.
import {readdirSync,lstatSync,readFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
function replaceOnce(s:string,from:string,to:string){if(s.indexOf(from)<0||s.indexOf(from)!==s.lastIndexOf(from))throw Error('Unexpected frozen source; refusing patch');return s.replace(from,to)}
export function expectedR2Sources(source:string){
 const files=new Map<string,string>();
 for(const dir of ['', 'fixtures'])for(const name of readdirSync(join(source,dir)).sort()){
  if(!/\.(ts|json)$/.test(name)&&!(dir===''&&['METHOD.md','Dockerfile'].includes(name)))continue;
  const path=join(dir,name),full=join(source,path),st=lstatSync(full);if(!st.isFile()||st.isSymbolicLink()||realpathSync(full)!==full)throw Error('Unsafe frozen source');files.set(path,readFileSync(full,'utf8'));
 }
 const tasks=files.get('tasks.ts')!;let t=replaceOnce(tasks,'import {longWorkloads} from "./workloads";','import {longWorkloads} from "./workloads";\nimport {r2BatchGuidance,r2StageReminder} from "./candidate-policy";');
 t=replaceOnce(t,'"\\n"+batchGuidance','"\\n"+r2BatchGuidance');
 t=replaceOnce(t,'"\\nAfter a coherent change, run the specified cumulative check once. If it fails or you edit again, fix and rerun; if it passes and no contract uncertainty remains, finish with one brief status. Do not repeat unchanged checks or add speculative tests."','"\\n"+r2StageReminder');files.set('tasks.ts',t);
 files.set('candidate-policy.ts',readFileSync(join(import.meta.dir,'r2-policy.ts'),'utf8'));
 files.set('records.ts',replaceOnce(files.get('records.ts')!,'three-arm-queued-v1.2-batched-bootstrap-v1','three-arm-queued-v1.2-r2-compact-workflow-v1'));
 let main=replaceOnce(files.get('main.ts')!,'aco-v12-queued-batched-bootstrap-v1','aco-v12-r2-compact-workflow-v1');main=replaceOnce(main,'"Scope is a prequeued backlog,', '"R2 is a separate prompt-only experimental revision: compact workflow guidance and non-speculative editing; frozen v1.2 evidence is not pooled. No performance improvement is assumed.",\n    "Scope is a prequeued backlog,');files.set('main.ts',main);
 return files;
}
// All fingerprinted R2 files must be exactly the approved prompt-only transformation.
// Reject extra source files, symlinks, or any changes to gates/graders/control code.
export function verifyR2Sources(root:string){
 root=realpathSync(root);
 const original=join(root,'benchmarks','real-world-v12'),target=join(root,'benchmarks','real-world-v12-r2');
 const expected=expectedR2Sources(original);
 for(const dir of ['', 'fixtures']){
  const folder=join(target,dir);if(realpathSync(folder)!==folder)throw Error('Unsafe R2 source directory');
  const actual=readdirSync(folder).filter(n=>/\.(ts|json)$/.test(n)).sort();
  const wanted=[...expected.keys()].filter(n=>n.endsWith('.ts')||n.endsWith('.json')).filter(n=>dir?n.startsWith(dir+'/'):!n.includes('/')).map(n=>n.split('/').at(-1)!).sort();
  if(JSON.stringify(actual)!==JSON.stringify(wanted))throw Error('Unexpected R2 source inventory');
  for(const name of actual){const key=join(dir,name),path=join(target,key),st=lstatSync(path);if(!st.isFile()||st.isSymbolicLink()||realpathSync(path)!==path||readFileSync(path,'utf8')!==expected.get(key))throw Error('Unapproved R2 source delta: '+key);}
 }
 return true;
}
