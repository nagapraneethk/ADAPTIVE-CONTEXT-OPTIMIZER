// Generate an independent experiment harness; never modify the original v1.2 harness.
import {mkdirSync,readFileSync,writeFileSync,realpathSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {diagnose} from './diagnose-v12-regression';
import {expectedR2Sources} from './r2-sources';
export async function prepareR2(checkout:string,evidence:string){
 const root=realpathSync(checkout),source=join(root,'benchmarks','real-world-v12'),target=join(root,'benchmarks','real-world-v12-r2');
 const verified=await diagnose(root,evidence);const files=expectedR2Sources(source);
 files.set('METHOD.md',`# R2 experiment — prompt-only candidate revision\n\nOriginal frozen v1.2 source/evidence fingerprint: ${verified.fingerprint}.\n\nPre-register the following before new inference: same A/D prompts, delivery groups, pinned model/image, original independent graders, numerical thresholds and single-attempt long gate. Only candidate workflow instructions change. No selective reruns of losing triples; never pool R2 evidence with v1.2. Run fresh nested pilot, extended and long cohorts; stop on a gate failure. This is an unvalidated hypothesis, not a claim of a new runtime version.\n\n`+files.get('METHOD.md'));
 mkdirSync(target,{mode:0o700});try{mkdirSync(join(target,'fixtures'));for(const [path,data] of files)writeFileSync(join(target,path),data,{flag:'wx'});
  const old=await import(join(source,'tasks.ts')),next=await import(join(target,'tasks.ts'));const counts={old:0,new:0};
  if(JSON.stringify(old.plan('long'))!==JSON.stringify(next.plan('long'))||JSON.stringify(old.tasks)!==JSON.stringify(next.tasks))throw Error('Experimental workloads changed');
  for(const task of old.tasks)for(const arm of ['A','D','C']){const slot=old.plan('long').find((x:any)=>x.task===task.id&&x.arm===arm);const groups=old.delivery(task,arm);if(JSON.stringify(groups)!==JSON.stringify(next.delivery(task,arm)))throw Error('Delivery changed');
   for(let i=0;i<groups.length;i++){const a=old.prompt(task,slot,i),b=next.prompt(task,slot,i);if(arm!=='C'&&a!==b)throw Error('Control prompt changed');if(arm==='C'){if(!b.includes(old.stageInstruction(task,i,arm)))throw Error('Required contract/check changed');if(i===groups.length-1&&a!==b)throw Error('Final review prompt changed');counts.old+=Buffer.byteLength(a);counts.new+=Buffer.byteLength(b);}}}
  for(const [name,data] of files)if(!['tasks.ts','records.ts','main.ts','candidate-policy.ts','METHOD.md'].includes(name)&&data!==readFileSync(join(source,name),'utf8'))throw Error('Unexpected source drift');
  return {target,sourceFingerprint:verified.fingerprint,controlPromptsUnchanged:true,allRequirementsAndFinalReviewUnchanged:true,oldCandidatePromptBytes:counts.old,newCandidatePromptBytes:counts.new};
 }catch(e){rmSync(target,{recursive:true,force:true});throw e}
}
if(import.meta.main){try{const [root,evidence,...extra]=process.argv.slice(2);if(!root||!evidence||extra.length)throw Error('Usage: bun platform/prepare-r2.ts <checkout> <frozen-v1.2-evidence-dir>');console.log(JSON.stringify(await prepareR2(root,evidence),null,2))}catch(e){console.error(e instanceof Error?e.message:'R2 preparation failed');process.exitCode=2}}
