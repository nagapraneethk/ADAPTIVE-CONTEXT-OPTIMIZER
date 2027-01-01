import {test,expect} from 'bun:test';
import {mkdtempSync,rmSync,readFileSync,mkdirSync,symlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {agents,planSetup,writeSetup,serverName} from '../adapters';
const launcher=join(import.meta.dir,'..','launch.ts');
function temporary(fn:(root:string)=>void){const root=mkdtempSync(join(tmpdir(),'aco-platform '));try{fn(root)}finally{rmSync(root,{recursive:true,force:true})}}
for(const agent of agents) test(`${agent}: config generation, exclusive create, no overwrite`,()=>temporary(root=>{
  const plan=planSetup(agent,root,process.execPath,launcher);
  expect(plan.content).toContain(serverName); expect(plan.content).toContain(plan.root);
  if(agent!=='codex') expect(JSON.parse(plan.content)).toBeTruthy();
  writeSetup(plan); expect(readFileSync(plan.file,'utf8')).toBe(plan.content);
  expect(()=>writeSetup(plan)).toThrow('already exists');
}));
test('symlink destination refused',()=>temporary(root=>{
  const outside=join(root,'outside'); mkdirSync(outside); symlinkSync(outside,join(root,'.cursor'));
  expect(()=>writeSetup(planSetup('cursor',root,process.execPath,launcher))).toThrow('Unsafe');
}));
test('OpenCode alternate config protected',()=>temporary(root=>{
  writeFileSync(join(root,'opencode.json'),'{}');
  expect(()=>writeSetup(planSetup('opencode',root,process.execPath,launcher))).toThrow('already exists');
}));
test('v1.2 is explicitly selected; v1.1 args remain backward compatible',()=>temporary(root=>{
  const a=planSetup('cursor',root,process.execPath,launcher);
  const b=planSetup('cursor',root,process.execPath,launcher,'v1.2');
  expect(JSON.parse(a.content).mcpServers[serverName].args.length).toBe(3);
  expect(JSON.parse(b.content).mcpServers[serverName].args.at(-1)).toBe('v1.2');
  expect(()=>planSetup('cursor',root,process.execPath,launcher,'../bad' as any)).toThrow('Unsupported runtime');
}));
