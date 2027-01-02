import {test,expect} from 'bun:test';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {archivePath,startMarker,endMarker,insertR2Section,verifyR2Section,draftR2Readme,verifyR2Publication,renderR2Section} from '../r2-publication';
const historical='# Repo\n\n## v1.1.0 — measured queued-work profile\n\nHistorical results remain intact.\n';
const section=startMarker+'\n## v1.2 R2\nVerified 10% reduction.\n'+endMarker;
test('README insertion preserves all existing content and rejects altered or duplicate evidence',()=>{
 const readme=insertR2Section(historical,section);
 expect(readme.replace(section+'\n\n','')).toBe(historical);expect(verifyR2Section(readme,section)).toBe(true);
 for(const bad of [readme.replace('10%','99%'),readme+section,readme.replace(endMarker,''),historical+section])expect(()=>verifyR2Section(bad,section)).toThrow();
 expect(()=>insertR2Section(readme,section)).toThrow();expect(()=>insertR2Section('# Missing heading',section)).toThrow();
 expect(()=>renderR2Section({revision:'v12'} as any)).toThrow('Expected R2');
});
test('development is pending, release requires both exact README and reviewed archive',async()=>{
 const root=mkdtempSync(join(tmpdir(),'aco-r2-publish-'));const readme=join(root,'README.md'),archive=join(root,archivePath);
 try{
  writeFileSync(readme,historical);
  expect(await verifyR2Publication(root)).toEqual({ready:false,status:'pending-r2-evidence'});
  await expect(verifyR2Publication(root,true)).rejects.toThrow('requires both');
  writeFileSync(readme,insertR2Section(historical,section));await expect(verifyR2Publication(root)).rejects.toThrow('requires both');
  writeFileSync(readme,historical);mkdirSync(archive,{recursive:true});await expect(verifyR2Publication(root)).rejects.toThrow('requires both');
  writeFileSync(readme,insertR2Section(historical,section));await expect(verifyR2Publication(root)).rejects.toThrow();await expect(draftR2Readme(root,archive)).rejects.toThrow();
  rmSync(archive,{recursive:true});symlinkSync(join(root,'missing'),archive);
  await expect(verifyR2Publication(root)).rejects.toThrow('Unsafe R2');
 }finally{rmSync(root,{recursive:true,force:true})}
});
