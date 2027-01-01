// Real stdio protocol test. Each runtime/agent uses a shared temporary home but separate DB.
import {mkdtempSync,rmSync,mkdirSync,existsSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {agents} from '../adapters';
import {parseRuntime,runtimeArgs,runtimeVersions} from '../runtime';
const selected=process.argv.slice(2);if(selected.length>1)throw new Error('Usage: bun platform/tests/mcp-smoke.ts [v1.1|v1.2|--all]');
const versions=selected[0]==='--all'?runtimeVersions:[parseRuntime(selected[0])];
const sandbox=mkdtempSync(join(tmpdir(),'aco-mcp-smoke-'));
try {
  const home=join(sandbox,'home'),project=join(sandbox,'project');mkdirSync(home);mkdirSync(project);
  const launcher=join(import.meta.dir,'..','launch.ts');
  const request=(id:number,method:string,params?:unknown)=>({jsonrpc:'2.0',id,method,params});
  for(const version of versions)for(const agent of agents){
    const text=`Evidence for ${agent} on ${version}`;
    const save={task:'smoke',action:'save',objective:'Test',notes:[{text,source:'smoke',critical:true}]};
    const call=(id:number,args:unknown)=>request(id,'tools/call',{name:'memory',arguments:args});
    const recall={task:'smoke',action:'recall',boundary:true};
    const requests=[request(1,'initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'aco-smoke',version:'1'}}),{jsonrpc:'2.0',method:'notifications/initialized'},request(2,'tools/list'),call(3,save),call(4,recall)];
    if(version==='v1.2')requests.push(call(5,{...save,requirements:['Preserve verified evidence']}),call(6,recall),call(7,{...save,requirements:['Attempt to redefine immutable requirement']}),call(8,recall));
    const result=Bun.spawnSync([process.execPath,launcher,agent,project,...runtimeArgs(version)],{env:{...process.env,HOME:home,USERPROFILE:home,CONTEXT_OPTIMIZER_DB:join(sandbox,'should-not-use.sqlite')},stdin:Buffer.from(requests.map(x=>JSON.stringify(x)).join('\n')+'\n'),timeout:10000});
    if(result.exitCode!==0)throw new Error(`${version}/${agent}: launch failed: ${result.stderr.toString()}`);
    const lines=result.stdout.toString().trim().split('\n').map(l=>JSON.parse(l));
    if(lines.length!==requests.length-1||lines.some(x=>x.error||(x.result?.isError&&x.id!==7)))throw new Error(`${version}/${agent}: protocol failure`);
    if(lines[0].result.serverInfo.version!==`${version.slice(1)}.0`||lines[1].result.tools.length!==1||lines[1].result.tools[0].name!=='memory')throw new Error(`${version}/${agent}: unexpected server version or tool inventory`);
    const receipt=lines[3].result.content[0].text;
    if(!receipt.includes(text)||agents.filter(a=>a!==agent).some(a=>receipt.includes(`Evidence for ${a} on`))||runtimeVersions.filter(v=>v!==version).some(v=>receipt.includes(`Evidence for ${agent} on ${v}`)))throw new Error(`${version}/${agent}: runtime/agent isolation or recall failure`);
    if(version==='v1.2'){
      if(!receipt.includes('requirementsPending'))throw new Error('Expected provisional requirements');
      const final=JSON.parse(lines[4].result.content[0].text),post=lines[5].result.content[0].text,after=lines[7].result.content[0].text;
      if(final.saved!==0||final.duplicates!==1||final.revision!==2||!post.includes('Preserve verified evidence')||post.includes('requirementsPending')||lines[6].result.isError!==true||!after.includes('Preserve verified evidence')||after.includes('Attempt to redefine'))throw new Error('v1.2 finalization/immutability failure');
    }
    const dbDir=join(home,'.local','state','adaptive-context-optimizer',`platform-${version}`,agent);
    if(!existsSync(dbDir)||!readdirSync(dbDir).some(n=>n.endsWith('.sqlite'))||existsSync(join(sandbox,'should-not-use.sqlite')))throw new Error(`${version}/${agent}: storage isolation failure`);
    console.log(`${version} ${agent}: handshake, save, recall and isolation passed${version==='v1.2'?'; requirements finalization and immutability passed':''}`);
  }
} finally {rmSync(sandbox,{recursive:true,force:true});}
