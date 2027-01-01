import { join } from 'node:path';
import {parseRuntime,runtimePath,stableRuntime} from './runtime';
import { agents, planSetup, writeSetup, type Agent } from './adapters';
function main() {
  const [agent, project, ...flags] = process.argv.slice(2);
  if (agent==='--help' || !agent) { console.log('Usage: bun platform/setup.ts <'+agents.join('|')+'> <project-path> [--runtime=v1.1|v1.2] [--write]\nDefault: print config only. --write: create new project config (never overwrite).'); return; }
  const choices=flags.filter(f=>f.startsWith('--runtime='));
  if (!project || !agents.includes(agent as Agent) || new Set(flags).size!==flags.length || choices.length>1 || flags.some(f=>f!=='--write'&&!f.startsWith('--runtime='))) throw new Error('Invalid arguments. Run with --help.');
  const version=parseRuntime(choices[0]?.slice(10)??stableRuntime);
  const plan = planSetup(agent as Agent,project,process.execPath,join(import.meta.dir,'launch.ts'),version);
  console.log(`Config: ${plan.file}\n${plan.content}`);
  if (flags.includes('--write')) { runtimePath(join(import.meta.dir,'..'),version); writeSetup(plan); console.log('Created new project config. Review it before trusting the project.'); }
}
try { main(); } catch(e) { console.error(e instanceof Error?e.message:'Setup failed'); process.exitCode=1; }
