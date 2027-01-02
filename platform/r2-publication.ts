// Review-only README generation and committed-evidence verification. Never publishes.
import {lstatSync,readFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {verifyPublicArchive} from './archive-v12';
import {summarizeLongReport,renderLongSummary} from './v12-release-kit';
export const archivePath='benchmarks/results/v1.2.0-r2-long';
export const startMarker='<!-- aco-v12-r2-evidence:start -->';
export const endMarker='<!-- aco-v12-r2-evidence:end -->';
const historical='## v1.1.0 — measured queued-work profile';
export function renderR2Section(s:ReturnType<typeof summarizeLongReport>){
 if(s.revision!=='v12-r2')throw Error('Expected R2 summary');
 return startMarker+'\n'+renderLongSummary(s)+'\n[Replayable R2 evidence]('+archivePath+'/README.md) · [Machine-readable long report]('+archivePath+'/report-long.json) · [R2 methodology](benchmarks/real-world-v12-r2/METHOD.md).\n'+endMarker;
}
function unique(s:string,needle:string){return s.indexOf(needle)>=0&&s.indexOf(needle)===s.lastIndexOf(needle)}
export function insertR2Section(readme:string,section:string){
 if(!unique(readme,historical))throw Error('Expected exactly one historical v1.1 evidence heading');
 if(readme.includes(startMarker)||readme.includes(endMarker))throw Error('R2 evidence section already present or incomplete; review manually');
 return readme.replace(historical,section+'\n\n'+historical);
}
export function verifyR2Section(readme:string,section:string){
 if(!unique(readme,startMarker)||!unique(readme,endMarker)||!unique(readme,historical))throw Error('Missing or duplicate R2 evidence markers or historical section');
 const first=readme.indexOf(startMarker),last=readme.indexOf(endMarker)+endMarker.length;
 if(last<=first||last>readme.indexOf(historical)||readme.slice(first,last)!==section)throw Error('README R2 evidence differs from verified archive');
 return true;
}
function readReadme(root:string){
 const path=join(root,'README.md');const st=lstatSync(path);
 if(!st.isFile()||st.isSymbolicLink()||realpathSync(path)!==path)throw Error('Unsafe README');
 return readFileSync(path,'utf8');
}
async function verifiedSection(root:string,archive:string){
 let report:unknown;await verifyPublicArchive(root,archive,r=>{report=r},'v12-r2');
 if(!report)throw Error('Missing verified R2 report');
 return renderR2Section(summarizeLongReport(report));
}
export async function draftR2Readme(checkout:string,archive:string){
 const root=realpathSync(checkout);
 return insertR2Section(readReadme(root),await verifiedSection(root,archive));
}
// Canonical path only. An archive and exact README section must appear together.
// On development CI with neither present, no release is authorized.
export async function verifyR2Publication(checkout:string,requireEvidence=false){
 const root=realpathSync(checkout),readme=readReadme(root),archive=join(root,archivePath);
 const marked=readme.includes(startMarker)||readme.includes(endMarker);
 // lstat also detects a broken symlink, which must not be treated as absence.
 let present=false;try{lstatSync(archive);present=true}catch(e:any){if(e.code!=='ENOENT')throw e}
 if(!marked&&!present&&!requireEvidence)return {ready:false,status:'pending-r2-evidence'};
 if(!present||!marked)throw Error('R2 publication requires both the canonical reviewed archive and exact README evidence section');
 if(!lstatSync(archive).isDirectory()||realpathSync(archive)!==archive)throw Error('Unsafe R2 publication archive path');
 verifyR2Section(readme,await verifiedSection(root,archive));
 return {ready:true,status:'verified-r2-publication-evidence',publication:'manual review and hosted CI on final commit required'};
}
if(import.meta.main){try{
 const [command,root,arg,...extra]=process.argv.slice(2);
 if(!root||extra.length||!(command==='draft'&&arg||command==='verify'&&!arg||command==='check-if-present'&&!arg))throw Error('Usage: bun platform/r2-publication.ts draft <checkout> <reviewed-archive> | verify <checkout> | check-if-present <checkout>');
 if(command==='draft')process.stdout.write(await draftR2Readme(root,arg!));
 else console.log(JSON.stringify(await verifyR2Publication(root,command==='verify'),null,2));
}catch(e){console.error(e instanceof Error?e.message:'R2 publication verification failed');process.exitCode=2}}
