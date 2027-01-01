import { realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';
import { agents, safePath, type Agent } from './adapters';
import {parseRuntime,runtimePath} from './runtime';
async function main() {
  const [agent, project, selected, ...extra] = process.argv.slice(2);
  if (!agents.includes(agent as Agent)||!project||extra.length) throw new Error('Invalid launch arguments.');
  const root = safePath(realpathSync(project));
  if (!statSync(root).isDirectory()) throw new Error('Invalid workspace.');
  const version=parseRuntime(selected);
  const runtime = runtimePath(join(import.meta.dir,'..'),version);
  const key=createHash('sha256').update(root).digest('hex');
  const db=join(homedir(),'.local','state','adaptive-context-optimizer',`platform-${version}`,agent,`${key}.sqlite`);
  // Leave the archive untouched and isolate each agent/project from legacy state.
  const env: NodeJS.ProcessEnv={...process.env,CONTEXT_OPTIMIZER_ROOT:root,CONTEXT_OPTIMIZER_DB:db};
  delete env.CONTEXT_OPTIMIZER_CONFIG;
  const child=Bun.spawn([process.execPath,runtime,'mcp'],{cwd:root,env,stdin:'inherit',stdout:'inherit',stderr:'inherit'});
  const stop=(signal: 'SIGTERM'|'SIGINT')=>child.kill(signal);
  const term=()=>stop('SIGTERM'), interrupt=()=>stop('SIGINT');
  process.once('SIGTERM',term); process.once('SIGINT',interrupt);
  try { process.exitCode=await child.exited; }
  finally { process.off('SIGTERM',term); process.off('SIGINT',interrupt); }
}
main().catch(e=>{console.error(e instanceof Error?e.message:'ACO launcher failed');process.exitCode=1;});
