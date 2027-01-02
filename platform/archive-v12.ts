// Prepare a review-only, replayable archive of the native sanitized evidence.
// Never recursively copy an experiment directory, publish files, or start inference.
import {readFileSync,writeFileSync,mkdirSync,rmSync,lstatSync,realpathSync,readdirSync,existsSync} from 'node:fs';
import {join,resolve,dirname,basename,relative,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import {replayRelease,evidenceRevision,type EvidenceRevision} from './release-check';
const digest=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const within=(root:string,path:string)=>{const r=relative(root,path);return r===''||(!isAbsolute(r)&&r!=='..'&&!r.split(/[\\/]/).includes('..'))};
const MAX=16*1024*1024;
export function evidencePaths(report:any){
 if(!Array.isArray(report?.rows)||report.rows.length!==18)throw Error('Expected exactly 18 retained long-cohort rows');
 const ids=new Set<string>();for(const row of report.rows){const s=row.slot;if(!s||!['catalog-integration','download-integration'].includes(s.task)||![1,2,3].includes(s.pair)||!['A','C','D'].includes(s.arm)||s.id!==`${s.task}.${s.pair}.${s.arm}`||ids.has(s.id)||row.attempts?.length!==1||row.attempts[0].attempt!==1)throw Error('Invalid archive slot inventory');ids.add(s.id)}
 return ['manifest.json','report-long.json',...[...ids].sort().flatMap(id=>[`runs/${id}/1/result.json`,`runs/${id}/1/codex.sanitized.jsonl`])];
}
// Defense-in-depth only: an explicit human privacy review is still required.
export function assertReviewableJSON(bytes:Buffer,path:string){
 const raw=bytes.toString('utf8');const rows=path.endsWith('.jsonl')?raw.trim().split('\n').map(line=>JSON.parse(line)): [JSON.parse(raw)];
 const visit=(v:unknown)=>{
  if(typeof v==='string'){
   if(/(?:^|[\s"'])\/(?:Users|home|Volumes|private\/var|tmp)\/|[A-Z]:\\(?:Users|Documents)\\|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|Bearer\s+[A-Za-z0-9_.-]{12,})|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/i.test(v))throw Error(`Potential private data in ${path}; manual review required`);
  }else if(Array.isArray(v))v.forEach(visit);else if(v&&typeof v==='object')for(const [k,x] of Object.entries(v)){if(/^(authorization|api[_-]?key|access[_-]?token|refresh[_-]?token|password|secret|rawPrompt|rawCommand|rawOutput)$/i.test(k))throw Error(`Potential private field in ${path}; manual review required`);visit(x)}
 };rows.forEach(visit);
}
function regularBytes(root:string,path:string){
 const full=join(root,path),s=lstatSync(full);
 if(!s.isFile()||s.isSymbolicLink()||s.size>MAX||realpathSync(full)!==full)throw Error(`Unsafe evidence file ${path}`);
 return readFileSync(full);
}
function inventory(root:string){const files=new Set<string>();function walk(dir:string,prefix:string){for(const name of readdirSync(dir)){const p=prefix+name,full=join(dir,name),s=lstatSync(full);if(s.isSymbolicLink())throw Error('Unexpected symlink in evidence archive');if(s.isDirectory())walk(full,p+'/');else if(s.isFile())files.add(p);else throw Error('Unexpected evidence archive entry')}}walk(root,'');return files}
const archiveNotice='# ACO v1.2 long-cohort evidence — review copy\n\nThe native gate and receipt replay passed before this archive was prepared. This is not a publication authorization or signature. The inventory lists the exact retained manifest, long report and sanitized per-run receipts; no raw working directories, configurations or credentials are intentionally included. Review every file for private data before publishing.\n\nFrom the matching source checkout, run `bun platform/archive-v12.ts verify . <archive-dir>` to recheck hashes, inventory and native receipt replay. This verifies internal consistency and provenance against the source protocol, not independent external replication or provider billing.\n';
const archiveSchema=(r:EvidenceRevision)=>r==='v12-r2'?'aco-v12-r2-evidence-archive-v1':'aco-v12-evidence-archive-v1';
const notice=(r:EvidenceRevision)=>r==='v12-r2'?archiveNotice.replace('ACO v1.2 long-cohort','ACO v1.2 R2 long-cohort')+'\nR2 is a separate prompt-policy revision. Original v1.2 failed its long-cohort gate; its evidence is not pooled.\n':archiveNotice;
export async function verifyPublicArchive(checkout:string,archive:string,onVerified?:(report:unknown)=>void,expectedRevision?:EvidenceRevision){
 const root=realpathSync(archive),all=inventory(root),report=JSON.parse(regularBytes(root,'report-long.json').toString()),expected=evidencePaths(report);
 const revision=evidenceRevision(report);if(!revision||expectedRevision&&revision!==expectedRevision)throw Error('Unexpected archive evidence revision');
 const m=JSON.parse(regularBytes(root,'inventory.json').toString());if(m.schema!==archiveSchema(revision)||m.status!=='review-only'||m.fingerprint!==report.manifest?.fingerprint||!m.files||JSON.stringify(Object.keys(m.files).sort())!==JSON.stringify([...expected].sort()))throw Error('Invalid evidence archive inventory');
 if(all.size!==expected.length+2||!all.has('README.md')||!all.has('inventory.json')||expected.some(p=>!all.has(p)))throw Error('Unexpected evidence archive file inventory');
 if(regularBytes(root,'README.md').toString()!==notice(revision))throw Error('Unexpected archive README');
 for(const p of expected){const bytes=regularBytes(root,p),entry=m.files[p];if(entry?.bytes!==bytes.length||entry.sha256!==digest(bytes))throw Error(`Archive integrity failure: ${p}`);assertReviewableJSON(bytes,p)}
 const gate=await replayRelease(checkout,root,onVerified,revision);if(!gate.ready)throw Error(`Archive replay blocked: ${gate.issues.join(', ')}`);return {verified:true,files:expected.length,fingerprint:m.fingerprint,revision,status:'review-only'};
}
export async function buildPublicArchive(checkout:string,evidence:string,output:string){
 const source=realpathSync(evidence),root=realpathSync(checkout),target=join(realpathSync(dirname(resolve(output))),basename(resolve(output)));
 if(within(root,target)||within(source,target))throw Error('Archive output must be outside checkout and evidence');
 let verified:any;const gate=await replayRelease(root,source,r=>{verified=r});if(!gate.ready||!verified)throw Error(`Archive blocked: ${gate.issues.join(', ')}`);
 const revision=evidenceRevision(verified)!;
 const paths=evidencePaths(verified),files:Record<string,{bytes:number;sha256:string}>={};
 mkdirSync(target,{mode:0o700});
 try{
  for(const p of paths){const bytes=regularBytes(source,p);assertReviewableJSON(bytes,p);const dest=join(target,p);mkdirSync(dirname(dest),{recursive:true,mode:0o700});writeFileSync(dest,bytes,{flag:'wx',mode:0o600});files[p]={bytes:bytes.length,sha256:digest(bytes)}}
  if(existsSync(join(source,'.lock'))||existsSync(join(source,'.lock-recovery')))throw Error('Benchmark still locked');
  writeFileSync(join(target,'inventory.json'),JSON.stringify({schema:archiveSchema(revision),status:'review-only',fingerprint:verified.manifest.fingerprint,files},null,2)+'\n',{flag:'wx',mode:0o600});
  writeFileSync(join(target,'README.md'),notice(revision),{flag:'wx',mode:0o600});
  await verifyPublicArchive(root,target);
 }catch(e){rmSync(target,{recursive:true,force:true});throw e}return target;
}
if(import.meta.main){try{const [cmd,root,evidence,out,...extra]=process.argv.slice(2);if(!root||!evidence||extra.length||!((cmd==='build'&&out)||(cmd==='verify'&&!out)))throw Error('Usage: bun platform/archive-v12.ts build <checkout> <private-dir> <new-external-dir> | verify <checkout> <archive-dir>');console.log(cmd==='build'?await buildPublicArchive(root,evidence,out!):JSON.stringify(await verifyPublicArchive(root,evidence),null,2))}catch(e){console.error(e instanceof Error?e.message:'Evidence archive failed');process.exitCode=2}}
