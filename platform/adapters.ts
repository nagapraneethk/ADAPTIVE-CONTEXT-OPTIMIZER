import { realpathSync, lstatSync, mkdirSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join, relative, isAbsolute } from 'node:path';
import {runtimeArgs,stableRuntime,type Runtime} from './runtime';
export const agents = ['codex', 'claude-code', 'cursor', 'gemini-cli', 'opencode'] as const;
export type Agent = typeof agents[number];
export const serverName = 'adaptive-context-optimizer';
export type SetupPlan = { agent: Agent; root: string; file: string; content: string; alternatives: string[] };
export function safePath(path: string): string {
  if (!isAbsolute(path) || /[\x00-\x1f\x7f$%{}]/u.test(path)) throw new Error('Unsupported path: use an absolute path without control characters or expansion markers.');
  return path;
}
const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
export function planSetup(agent: Agent, project: string, bun: string, launcher: string, runtime:Runtime=stableRuntime): SetupPlan {
  if (!agents.includes(agent)) throw new Error('Unknown agent.');
  const root = safePath(realpathSync(project));
  if (!statSync(root).isDirectory()) throw new Error('Project must be a directory.');
  const command = safePath(realpathSync(bun));
  const args = [safePath(realpathSync(launcher)), agent, root,...runtimeArgs(runtime)];
  const entry = { command, args };
  const options = (file: string, content: string, alternatives: string[] = []): SetupPlan => ({ agent, root, file: join(root, file), content, alternatives: alternatives.map(p => join(root, p)) });
  switch (agent) {
    case 'codex': return options('.codex/config.toml', `[mcp_servers.${serverName}]\ncommand = ${JSON.stringify(command)}\nargs = ${JSON.stringify(args)}\ncwd = ${JSON.stringify(root)}\n`);
    case 'claude-code': return options('.mcp.json', json({mcpServers:{[serverName]:{type:'stdio', ...entry}}}));
    case 'cursor': return options('.cursor/mcp.json', json({mcpServers:{[serverName]:entry}}));
    case 'gemini-cli': return options('.gemini/settings.json', json({mcpServers:{[serverName]:{...entry, cwd:root, trust:false}}}));
    case 'opencode': return options('opencode.jsonc',json({$schema:'https://opencode.ai/config.json',mcp:{servers:{[serverName]:{type:'local', command:[command,...args],cwd:root}}}}), ['opencode.json']);
  }
}
function exists(path: string): boolean {
  try { lstatSync(path); return true; } catch(e: any) { if(e.code==='ENOENT') return false; throw e; }
}
/** Exclusive creation only. Existing configurations and symlinks are never edited. */
export function writeSetup(plan: SetupPlan): void {
  const base = realpathSync(plan.root);
  const target = relative(base,plan.file);
  if (target.startsWith('..') || isAbsolute(target) || !target) throw new Error('Config must be inside the project.');
  for (const p of [plan.file, ...plan.alternatives]) if(exists(p)) throw new Error(`Configuration already exists: ${p}. Merge the printed snippet manually.`);
  const directory = dirname(plan.file);
  let current = base;
  for(const part of relative(base,directory).split('/').filter(Boolean)) {
    current = join(current,part);
    if (!exists(current)) mkdirSync(current,{mode:0o700});
    const st = lstatSync(current);
    if (!st.isDirectory() || st.isSymbolicLink()) throw new Error('Unsafe configuration directory.');
  }
  if (realpathSync(directory)!==directory) throw new Error('Configuration parent changed.');
  writeFileSync(plan.file,plan.content,{flag:'wx',mode:0o600});
}
