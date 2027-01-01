import {test,expect} from 'bun:test';
import {mkdtempSync,mkdirSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {evidencePaths,assertReviewableJSON,buildPublicArchive} from '../archive-v12';
function fixture(){return {rows:['download-integration','catalog-integration'].flatMap(task=>[1,2,3].flatMap(pair=>['A','C','D'].map(arm=>({slot:{id:`${task}.${pair}.${arm}`,task,pair,arm},attempts:[{attempt:1}]}))))}}
test('archive inventory is exactly 38 files for 18 matched runs, excludes raw directories',()=>{
 const paths=evidencePaths(fixture());expect(paths.length).toBe(38);expect(paths.filter(p=>p.endsWith('codex.sanitized.jsonl')).length).toBe(18);expect(paths.filter(p=>p.endsWith('result.json')).length).toBe(18);expect(paths).not.toContain('.mcp.json');
 const f=fixture();f.rows[1]=f.rows[0];expect(()=>evidencePaths(f)).toThrow();const x=fixture();x.rows[0].slot.id='../private';expect(()=>evidencePaths(x)).toThrow();expect(()=>evidencePaths({rows:[]})).toThrow();
});
test('privacy screen blocks obvious private paths and credential fields but allows public hashes',()=>{
 expect(()=>assertReviewableJSON(Buffer.from(JSON.stringify({command:'a'.repeat(64),source:'https://github.com/example/repo'})),'result.json')).not.toThrow();
 for(const value of [{path:'/Users/example/private'},{access_token:'synthetic'},{contact:'example@example.com'},{value:'Bearer syntheticToken123456789'}])expect(()=>assertReviewableJSON(Buffer.from(JSON.stringify(value)),'result.json')).toThrow('Potential private');
});
test('archive cannot be created without verified long evidence or inside checkout',async()=>{
 const d=mkdtempSync(join(tmpdir(),'aco-archive-test-'));try{const source=join(d,'source'),evidence=join(d,'evidence'),dest=join(d,'output');mkdirSync(source);mkdirSync(evidence);
 await expect(buildPublicArchive(source,evidence,dest)).rejects.toThrow('missing-v1.2-long-evidence');expect(existsSync(dest)).toBe(false);
 await expect(buildPublicArchive(source,evidence,join(source,'out'))).rejects.toThrow('outside checkout');
 }finally{rmSync(d,{recursive:true,force:true})}
});
