// Credential-free, two-process MCP demonstration; only synthetic evidence is written.
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';
import {parseRuntime,runtimeArgs,type Runtime} from './runtime';
export const demoNote={text:'A retry must preserve the original request key.',source:'synthetic:retry-contract',critical:true};
export function demo(version:Runtime='v1.1'){
 const v=parseRuntime(version),base=mkdtempSync(join(tmpdir(),'aco-demo-'));
 try{const home=join(base,'home'),project=join(base,'project');mkdirSync(home);mkdirSync(project);
 const launcher=join(import.meta.dir,'launch.ts');
 const call=(id:number,args:unknown)=>({jsonrpc:'2.0',id,method:'tools/call',params:{name:'memory',arguments:args}});
 const exchange=(requests:unknown[])=>{const init=[{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'aco-demo',version:'1'}}},{jsonrpc:'2.0',method:'notifications/initialized'}];
 const p=Bun.spawnSync([process.execPath,launcher,'codex',project,...runtimeArgs(v)],{cwd:project,env:{HOME:home,USERPROFILE:home,PATH:process.env.PATH??'/usr/bin:/bin'},stdin:Buffer.from([...init,...requests].map(x=>JSON.stringify(x)).join('\n')+'\n'),timeout:10000});
 if(p.exitCode!==0)throw new Error('Local MCP demo could not start; run doctor to check the runtime.');const replies=p.stdout.toString().trim().split('\n').map(x=>JSON.parse(x));if(replies.length!==requests.length+1||replies.some(x=>x.error||x.result?.isError)||replies[0].result.serverInfo.version!==`${v.slice(1)}.0`)throw new Error('MCP protocol verification failed');return replies.slice(1).map(x=>JSON.parse(x.result.content[0].text));};
 const saved=exchange([call(2,{task:'retry-demo',action:'save',objective:'Verify the retry behavior',notes:[demoNote],next:'Preserve the request key'})])[0];
 const packet=exchange([call(2,{task:'retry-demo',action:'recall',query:'request key',boundary:true})])[0];
 const records=packet.format==='aco.packet.v1'?packet.critical.map((r:unknown[])=>Object.fromEntries(packet.columns.map((c:string,i:number)=>[c,r[i]]))):packet.critical;
 const matched=records?.find((r:any)=>r.finding===demoNote.text&&r.source===demoNote.source);
 if(saved.saved!==1||packet.status!=='ok'||!matched)throw new Error('Exact critical finding/source did not survive process restart.');
 return {runtime:`${v.slice(1)}.0`,saved:saved.saved,retrieved:{text:matched.finding,source:matched.source,critical:true},separateProcesses:true,packetBytes:Buffer.byteLength(JSON.stringify(packet)),modelCalls:0,verified:true};
 }finally{rmSync(base,{recursive:true,force:true})}
}
if(import.meta.main){try{const [selected,...extra]=process.argv.slice(2);if(extra.length)throw new Error('Usage: bun platform/demo.ts [v1.1|v1.2]');const result=demo(parseRuntime(selected));console.log('ACO local memory demo (synthetic fixture, no model calls)');console.log(JSON.stringify(result,null,2));console.log('PASS: exact critical finding and source recovered in a fresh MCP process.')}catch(e){console.error(e instanceof Error?e.message:'Demo failed');process.exitCode=1}}
