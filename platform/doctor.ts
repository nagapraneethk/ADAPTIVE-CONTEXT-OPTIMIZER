// Inspect only the selected project MCP entry. Never execute its configured command or print unrelated settings.
import {lstatSync,readFileSync,realpathSync} from 'node:fs';import {join} from 'node:path';
import {agents,serverName,planSetup,type Agent} from './adapters';import {parseRuntime,runtimePath,type Runtime} from './runtime';
export type Diagnostic={runtime:Runtime;runtimeAvailable:boolean;configStatus:'missing'|'matching'|'different'|'manual-review'|'unsafe';note:string};
export function inspectSetup(agent:Agent,project:string,version:Runtime,base=join(import.meta.dir,'..')):Diagnostic{
 const v=parseRuntime(version),plan=planSetup(agent,project,process.execPath,join(import.meta.dir,'launch.ts'),v);let runtimeAvailable=false;try{runtimePath(base,v);runtimeAvailable=true}catch{}
 const result=(configStatus:Diagnostic['configStatus'],note:string):Diagnostic=>({runtime:v,runtimeAvailable,configStatus,note});
 const files=[plan.file,...plan.alternatives].filter(f=>{try{lstatSync(f);return true}catch(e:any){if(e.code==='ENOENT')return false;throw e}});
 if(files.length>1)return result('manual-review','Multiple possible configs; inspect precedence manually.');
 const file=files[0];
 if(!file)return result('missing','No project config; use setup preview before --write.');
 const st=lstatSync(file);if(!st.isFile()||st.isSymbolicLink()||realpathSync(file)!==file||st.size>1024*1024)return result('unsafe','Config is not a regular bounded file; inspect manually.');
 const parse=(text:string)=>agent==='codex'?Bun.TOML.parse(text):JSON.parse(text);
 const entry=(data:any)=>agent==='codex'?data?.mcp_servers?.[serverName]:agent==='opencode'?data?.mcp?.servers?.[serverName]:data?.mcpServers?.[serverName];
 try{const expected=entry(parse(plan.content)),actual=entry(parse(readFileSync(file,'utf8')));if(!actual)return result('different','ACO entry absent; merge the setup snippet manually.');
 const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
 if(!Object.keys(expected).every(k=>equal(actual[k],expected[k]))||actual.enabled===false||actual.disabled===true)return result('different','ACO entry differs from the selected runtime or is disabled; review the setup snippet.');
 return result('matching','Project entry matches; restart the client and verify its own MCP status.');
 }catch{return result('manual-review','Config could not be parsed as plain JSON/TOML; review manually (JSONC comments are not interpreted).')}
}
if(import.meta.main){try{const [agent,project,selected,...extra]=process.argv.slice(2);if(!agents.includes(agent as Agent)||!project||extra.length)throw new Error('Usage: bun platform/doctor.ts <agent> <project> [v1.1|v1.2]');const d=inspectSetup(agent as Agent,project,parseRuntime(selected));console.log(JSON.stringify(d,null,2));if(!d.runtimeAvailable||d.configStatus!=='matching')process.exitCode=2}catch(e){console.error(e instanceof Error?e.message:'Doctor failed');process.exitCode=2}}
