import {mkdirSync,readFileSync,writeFileSync,lstatSync,realpathSync,rmSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const runtimeFiles=['adaptive.ts','backup.ts','batching.ts','cli.ts','codex.ts','configuration.ts','controller.ts','diagnostics.ts','errors.ts','index.ts','memory.ts','policy.ts','store.ts','validation.ts','version.ts','package.json','LICENSE','API.md','SECURITY.md','README.md','.agents/skills/adaptive-context-optimizer/SKILL.md'];
const platformFiles=['adapters.ts','runtime.ts','demo.ts','doctor.ts','setup.ts','launch.ts','metrics.ts','import-v11.ts','dashboard.ts','orchestration.ts','verify-archive.ts','verify-bundle.ts','README.md','docs/index.html','tests/adapters.test.ts','tests/doctor.test.ts','tests/mcp-smoke.ts','tests/metrics.test.ts','tests/orchestration.test.ts'];
export function buildBundle(root:string,output:string,includeV12=false){
 const source=realpathSync(root),target=resolve(output),local=realpathSync(import.meta.dir);const files:Record<string,{sha256:string;bytes:number}>={};
 const reads=[...runtimeFiles.map(p=>({path:`v1.1/${p}`,source:join(source,'v1.1',p)})),...(includeV12?[...runtimeFiles,'bootstrap.ts'].map(p=>({path:`v1.2/${p}`,source:join(source,'v1.2',p)})):[]),...platformFiles.map(p=>({path:`platform/${p}`,source:join(local,p)}))];
 const content=reads.map(f=>{const st=lstatSync(f.source);if(!st.isFile()||st.isSymbolicLink()||st.size>4*1024*1024)throw new Error(`Unsafe package source ${f.path}`);return {...f,bytes:readFileSync(f.source)}});
 const version=content.find(f=>f.path==='v1.1/version.ts')!.bytes.toString();if(!/VERSION\s*=\s*"1\.1\.0"/.test(version))throw new Error('Expected the v1.1.0 runtime');
 if(includeV12&&!/VERSION\s*=\s*"1\.2\.0"/.test(content.find(f=>f.path==='v1.2/version.ts')!.bytes.toString()))throw new Error('Expected the v1.2.0 candidate runtime');
 mkdirSync(target,{mode:0o700}); // fails if target is already present
 try{
  for(const f of content){const dest=join(target,f.path);mkdirSync(dirname(dest),{recursive:true,mode:0o700});writeFileSync(dest,f.bytes,{flag:'wx',mode:0o600});files[f.path]={sha256:sha(f.bytes),bytes:f.bytes.length};}
  writeFileSync(join(target,'manifest.json'),JSON.stringify({schema:includeV12?'aco-platform-bundle-v2':'aco-platform-bundle-v1',runtime:'1.1.0',status:'preview',...(includeV12?{runtimes:['1.1.0','1.2.0'],candidate:'1.2.0'}:{}),files},null,2)+'\n',{flag:'wx',mode:0o600});
 }catch(e){rmSync(target,{recursive:true,force:true});throw e;}
 return {target,files:Object.keys(files).length};
}
if(import.meta.main){try{const [root,output,flag,...extra]=process.argv.slice(2);if(!root||!output||extra.length||(flag!==undefined&&flag!=='--include-v12'))throw new Error('Usage: bun platform/package-preview.ts <release-checkout> <new-output-directory> [--include-v12]');console.log(JSON.stringify(buildBundle(root,output,flag==='--include-v12'),null,2))}catch(e){console.error(e instanceof Error?e.message:'Package failed');process.exitCode=1;}}
