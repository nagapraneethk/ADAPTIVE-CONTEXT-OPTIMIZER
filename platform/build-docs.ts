import {readFileSync,writeFileSync,mkdirSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {html} from './dashboard';import {readHistoricalEvidence} from './historical-evidence';
export function buildDocs(root:string,out:string){
 const cohort=readHistoricalEvidence(root);
 const home=readFileSync(join(import.meta.dir,'docs','index.html'),'utf8');
 const marker='<!-- GENERATED-BENCHMARK-LINK -->';if(!home.includes(marker))throw new Error('Missing documentation link marker');
 const index=home.replace(marker,'<p><a class="button" href="benchmark.html">Explore benchmark dashboard</a></p>');
 const output=resolve(out);mkdirSync(output,{mode:0o755});
 try{writeFileSync(join(output,'index.html'),index,{flag:'wx'});writeFileSync(join(output,'benchmark.html'),html(cohort,['A','D'],'C'),{flag:'wx'});writeFileSync(join(output,'.nojekyll'),'',{flag:'wx'});}catch(e){rmSync(output,{recursive:true,force:true});throw e;}
 return output;
}
if(import.meta.main){try{const [root,out,...extra]=process.argv.slice(2);if(!root||!out||extra.length)throw new Error('Usage: bun platform/build-docs.ts <release-checkout> <new-output-directory>');console.log(buildDocs(root,out));}catch(e){console.error(e instanceof Error?e.message:'Build failed');process.exitCode=1;}}
