import {test,expect} from 'bun:test';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {historicalReport,readHistoricalEvidence} from '../historical-evidence';
import {buildDocs} from '../build-docs';
import {buildLaunchKit} from '../launch-kit';
const root=join(import.meta.dir,'../..');
function scratch(fn:(dir:string)=>void){const dir=mkdtempSync(join(tmpdir(),'aco-launch-test-'));try{fn(dir)}finally{rmSync(dir,{recursive:true,force:true})}}
test('published launch assets preserve the historical comparisons and caveats',()=>scratch(dir=>{
 expect(readHistoricalEvidence(root).runs.length).toBe(7);
 const kit=buildLaunchKit(root,join(dir,'kit'));
 const snippet=readFileSync(join(kit,'README-SNIPPET.md'),'utf8');
 for(const word of ['83.76%','76.01%','60.60%','55.78%','8.93%','588','one interrupted','strict release gate did not pass','not subscription billing'])expect(snippet).toContain(word);
 const site=buildDocs(root,join(dir,'site'));
 expect(readFileSync(join(site,'index.html'),'utf8')).toContain('href="benchmark.html"');
 expect(readFileSync(join(site,'benchmark.html'),'utf8')).toContain('1.1.0');
 expect(()=>buildDocs(root,site)).toThrow();
 expect(()=>buildLaunchKit(root,kit)).toThrow();
 expect(readFileSync(join(kit,'README-SNIPPET.md'),'utf8')).toBe(snippet);
}));
test('both builders reject modified historical evidence without creating output',()=>scratch(dir=>{
 const path=join(dir,historicalReport);mkdirSync(dirname(path),{recursive:true});
 writeFileSync(path,Buffer.concat([readFileSync(join(root,historicalReport)),Buffer.from('\n')]));
 for(const [builder,out] of [[buildDocs,'site'],[buildLaunchKit,'kit']] as const){
  const target=join(dir,out);expect(()=>builder(dir,target)).toThrow('SHA-256 mismatch');expect(existsSync(target)).toBe(false);
 }
}));
