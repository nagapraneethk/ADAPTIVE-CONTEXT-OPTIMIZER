import {test,expect} from 'bun:test';
import {mkdtempSync,readFileSync,writeFileSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {buildBundle} from '../package-preview';
import {verifyBundle} from '../verify-bundle';
const root=join(import.meta.dir,'../..');
test('stable and dual previews have explicit runtime inventories and reject tampering',()=>{
 const dir=mkdtempSync(join(tmpdir(),'aco-bundle-test-'));try{
 const stable=join(dir,'stable'),dual=join(dir,'dual');buildBundle(root,stable);buildBundle(root,dual,true);
 expect(verifyBundle(stable).runtime).toBe('1.1.0');expect(existsSync(join(stable,'v1.2'))).toBe(false);
 expect(verifyBundle(dual)).toMatchObject({runtime:'1.1.0',runtimes:['1.1.0','1.2.0'],candidate:'1.2.0',status:'preview'});
 const m=JSON.parse(readFileSync(join(dual,'manifest.json'),'utf8'));expect(m.files['v1.2/bootstrap.ts']).toBeTruthy();
 for(const path of ['.mcp.json','dashboard.html','.git','benchmarks','v1.2/tests'])expect(existsSync(join(dual,path))).toBe(false);
 writeFileSync(join(dual,'v1.2/bootstrap.ts'),'tampered');expect(()=>verifyBundle(dual)).toThrow('Integrity failure');
 }finally{rmSync(dir,{recursive:true,force:true})}
});
