// Explicit configuration for MCP only. CLI operations remain user-directed.
import { lstatSync, readFileSync } from "node:fs";
import { OptimizerError } from "./errors";
export const toolNames=["memory","retrieve","remember","checkpoint","evidence_page","adaptive","extract","resume","source","search","diagnostics"] as const;
export type ToolName=typeof toolNames[number];
export interface Configuration { tools:ToolName[]; maxPacketBytes:number; maxExtractBytes:number; allowRetention:boolean }
export const defaultConfiguration=():Configuration=>({tools:["memory"],maxPacketBytes:6000,maxExtractBytes:20000,allowRetention:false});
const invalid=()=>{throw new OptimizerError("INVALID_INPUT","Invalid optimizer configuration");};
export function parseConfiguration(value:unknown):Configuration {
  if(!value||typeof value!=="object"||Array.isArray(value))return invalid();
  const data=value as Record<string,unknown>, config=defaultConfiguration();
  if(Object.keys(data).some(k=>!Object.hasOwn(config,k)))return invalid();
  if(data.tools!==undefined){
    if(!Array.isArray(data.tools)||new Set(data.tools).size!==data.tools.length||
      data.tools.some(t=>typeof t!=="string"||!toolNames.includes(t as ToolName)))return invalid();
    config.tools=[...data.tools] as ToolName[];
  }
  for(const [key,max] of [["maxPacketBytes",1000000],["maxExtractBytes",20000]] as const){
    if(data[key]!==undefined){
      const n=data[key];
      if(typeof n!=="number"||!Number.isSafeInteger(n)||n<0||n>max)return invalid();
      config[key]=n;
    }
  }
  if(data.allowRetention!==undefined){
    if(typeof data.allowRetention!=="boolean")return invalid();
    config.allowRetention=data.allowRetention;
  }
  return config;
}
export function loadConfiguration(path=process.env.CONTEXT_OPTIMIZER_CONFIG):Configuration {
  if(!path)return defaultConfiguration();
  try{const stat=lstatSync(path);
    if(!stat.isFile()||stat.isSymbolicLink()||stat.size>16384)return invalid();
    return parseConfiguration(JSON.parse(readFileSync(path,"utf8")));}catch{return invalid();}
}
export function limitToolArguments(config:Configuration,name:ToolName,args:Record<string,unknown>) {
  if(!config.tools.includes(name))throw new OptimizerError("INVALID_INPUT","MCP tool is disabled");
  const result={...args};
  const bounded=(key:string,max:number)=>{if(args[key]!==undefined&&(!Number.isSafeInteger(args[key])||Number(args[key])<0||Number(args[key])>max))return invalid();};
  if(name==="memory"){bounded("maxBytes",6000);if(args.action==="recall")result.maxBytes=Math.min((args.maxBytes as number|undefined)??2400,config.maxPacketBytes);}
  if(name==="retrieve")bounded("limit",1000000);
  if(name==="adaptive")bounded("maxBytes",1000000);
  if(name==="extract")bounded("limit",20000);
  if(name==="retrieve")result.limit=Math.min((args.limit as number|undefined)??6000,config.maxPacketBytes);
  if(name==="adaptive")result.maxBytes=Math.min((args.maxBytes as number|undefined)??6000,config.maxPacketBytes);
  if(name==="extract"){
    result.limit=Math.min((args.limit as number|undefined)??3000,config.maxExtractBytes);
    if(args.retain===true&&!config.allowRetention)throw new OptimizerError("INVALID_INPUT","MCP raw retention is disabled");
  }
  return result;
}
