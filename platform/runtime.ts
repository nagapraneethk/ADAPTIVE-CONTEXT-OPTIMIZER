import {lstatSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
export const runtimeVersions=['v1.1','v1.2'] as const;
export type Runtime=typeof runtimeVersions[number];
export const stableRuntime:Runtime='v1.1';
export function parseRuntime(value:unknown=stableRuntime):Runtime{if(!runtimeVersions.includes(value as Runtime))throw new Error('Unsupported runtime: choose v1.1 or v1.2.');return value as Runtime}
export function runtimePath(base:string,version:Runtime){const v=parseRuntime(version),root=join(base,v),cli=join(root,'cli.ts'),meta=join(root,'version.ts');for(const p of [root,cli,meta]){const s=lstatSync(p);if(s.isSymbolicLink()||(p===root?!s.isDirectory():!s.isFile()))throw new Error('Runtime source must be a regular versioned checkout.');}const source=readFileSync(meta,'utf8');if(!source.includes(`VERSION = "${v.slice(1)}.0"`))throw new Error('Runtime version mismatch.');return cli;}
export function runtimeArgs(version:Runtime){return parseRuntime(version)===stableRuntime?[]:[version]}
