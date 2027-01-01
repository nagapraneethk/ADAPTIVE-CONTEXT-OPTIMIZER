// Requires Codex CLI; does not call a model, touch the user's config, or install globally.
import {mkdtempSync,mkdirSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';import {tmpdir} from 'node:os';
import {buildMarketplace} from '../build-marketplace';import {verifyBundle} from '../verify-bundle';
const root=process.argv[2]??process.cwd();const scratch=mkdtempSync(join(tmpdir(),'aco-marketplace-test-'));
try{const market=buildMarketplace(root,join(scratch,'marketplace'));verifyBundle(join(market,'runtime'));const home=join(scratch,'home'),codex=join(scratch,'codex');mkdirSync(home);mkdirSync(codex);
 const cmd=(args:string[])=>{const r=Bun.spawnSync(['codex',...args],{cwd:scratch,env:{...process.env,HOME:home,CODEX_HOME:codex},timeout:30000});if(r.exitCode!==0)throw new Error(r.stderr.toString()||'Codex command failed');return JSON.parse(r.stdout.toString())};
 const m=cmd(['plugin','marketplace','add',market,'--json']);if(m.marketplaceName!=='aco-preview')throw new Error('Unexpected marketplace');
 const p=cmd(['plugin','add','adaptive-context-optimizer@aco-preview','--json']);if(p.pluginId!=='adaptive-context-optimizer@aco-preview')throw new Error('Unexpected plugin');
 const list=cmd(['plugin','list','--marketplace','aco-preview','--json']);if(!list.installed.some((x:any)=>x.pluginId===p.pluginId&&x.enabled))throw new Error('Plugin not enabled');
 const skill=readFileSync(join(p.installedPath,'skills','adaptive-context-optimizer','SKILL.md'),'utf8');if(!skill.includes('does not register MCP'))throw new Error('Unexpected cached skill');
 console.log('Local marketplace registration, Codex plugin install, cached skill and enabled state passed.');
}finally{rmSync(scratch,{recursive:true,force:true})}
