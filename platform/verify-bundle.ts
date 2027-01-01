import {readFileSync,lstatSync,readdirSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
export function verifyBundle(path:string){const root=realpathSync(path),actual=new Set<string>();
 function walk(dir:string,prefix:string){for(const n of readdirSync(dir)){const name=prefix+n,f=join(dir,n),s=lstatSync(f);if(s.isSymbolicLink())throw new Error(`Unexpected symlink: ${name}`);if(s.isDirectory())walk(f,name+'/');else if(s.isFile())actual.add(name);else throw new Error(`Unexpected entry: ${name}`)}}walk(root,'');
 const m=JSON.parse(readFileSync(join(root,'manifest.json'),'utf8'));if(m.schema!=='aco-platform-bundle-v1'||m.runtime!=='1.1.0'||m.status!=='preview'||!m.files||typeof m.files!=='object')throw new Error('Invalid manifest');
 actual.delete('manifest.json');const entries=Object.entries(m.files);if(entries.length!==actual.size||!entries.length)throw new Error('Unexpected file inventory');
 for(const [p,v] of entries as [string,{bytes:number;sha256:string}][]){if(!actual.has(p)||!v||!Number.isSafeInteger(v.bytes)||v.bytes<0||v.bytes>4*1024*1024||!/^[a-f0-9]{64}$/.test(v.sha256))throw new Error(`Invalid manifest entry ${p}`);const b=readFileSync(join(root,p));if(b.length!==v.bytes||createHash('sha256').update(b).digest('hex')!==v.sha256)throw new Error(`Integrity failure: ${p}`)}return {verified:entries.length,runtime:m.runtime,status:m.status};}
if(import.meta.main){try{const [path,...extra]=process.argv.slice(2);if(!path||extra.length)throw new Error('Usage: bun platform/verify-bundle.ts <bundle-dir>');console.log(JSON.stringify(verifyBundle(path),null,2))}catch(e){console.error(e instanceof Error?e.message:'Bundle verification failed');process.exitCode=1;}}
