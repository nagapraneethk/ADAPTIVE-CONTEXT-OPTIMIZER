import {mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {buildBundle} from './package-preview';
const plugin='adaptive-context-optimizer';
export function buildMarketplace(root:string,output:string){
 const out=resolve(output);mkdirSync(out,{mode:0o700});
 try{
  const put=(path:string,data:string)=>{const f=join(out,path);mkdirSync(dirname(f),{recursive:true,mode:0o700});writeFileSync(f,data,{flag:'wx',mode:0o600})};
  const json=(path:string,data:unknown)=>put(path,JSON.stringify(data,null,2)+'\n');
  const prefix=`plugins/${plugin}`,desc='Local, opt-in bounded memory guidance for long coding tasks. Requires separately configured ACO MCP.';
  json('.agents/plugins/marketplace.json',{name:'aco-preview',interface:{displayName:'ACO Local Preview'},plugins:[{name:plugin,source:{source:'local',path:`./${prefix}`},policy:{installation:'AVAILABLE',authentication:'ON_INSTALL'},category:'Productivity'}]});
  json(`${prefix}/.codex-plugin/plugin.json`,{name:plugin,version:'0.1.0',description:desc,author:{name:'nagapraneethk'},homepage:'https://github.com/nagapraneethk/ADAPTIVE-CONTEXT-OPTIMIZER',repository:'https://github.com/nagapraneethk/ADAPTIVE-CONTEXT-OPTIMIZER',license:'MIT',skills:'./skills/'});
  const original=readFileSync(join(root,'v1.1','.agents','skills',plugin,'SKILL.md'),'utf8');
  put(`${prefix}/skills/${plugin}/SKILL.md`,original+'\nIf the ACO memory MCP is not available, do not pretend calls succeeded. Use native context and tell the user to follow the ACO project-local setup instructions. This preview plugin does not register MCP or change any project configuration automatically.\n');
  put(`${prefix}/LICENSE`,readFileSync(join(root,'v1.1','LICENSE'),'utf8'));
  put('README.md','# ACO local marketplace preview\n\nInstallable skill only; the actual local MCP server is explicitly configured per project using the adjacent runtime bundle. No automatic startup or access to private data. Public directory submission has not been attempted.\n\nRun `codex plugin marketplace add <this-directory>`, then `codex plugin add adaptive-context-optimizer@aco-preview`. Configure the server with `bun <this-directory>/runtime/platform/setup.ts codex <project> --write` only if that project has no existing config. Review and merge the proposed config manually otherwise. Restart Codex.\n');
  buildBundle(root,join(out,'runtime'));
  return out;
 }catch(e){rmSync(out,{recursive:true,force:true});throw e;}
}
if(import.meta.main){try{const [root,out,...extra]=process.argv.slice(2);if(!root||!out||extra.length)throw new Error('Usage: bun platform/build-marketplace.ts <release-checkout> <new-output-directory>');console.log(buildMarketplace(root,out))}catch(e){console.error(e instanceof Error?e.message:'Build failed');process.exitCode=1;}}
