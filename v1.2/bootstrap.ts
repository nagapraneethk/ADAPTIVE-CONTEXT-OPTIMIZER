// Deterministic, bounded startup orientation from explicitly approved public paths.
// Never read or summarize file contents, private files, hidden graders or history.
export const startupTools = ["bun","cat","find","git","grep","head","ls","rg","sed","tail","wc"] as const;
export type StartupTool = typeof startupTools[number];
export type Capabilities = Record<StartupTool,boolean>;
export const startupByteLimit=1200;
export function parseCapabilities(text:string):Capabilities {
 const rows=text.trim().split(/\r?\n/);
 if(rows.length!==startupTools.length)throw Error("invalid-tool-inventory");
 const result=Object.create(null) as Capabilities;
 for(const [i,name] of startupTools.entries()){
  if(rows[i]!==name+"=0"&&rows[i]!==name+"=1")throw Error("invalid-tool-inventory");
  result[name]=rows[i].endsWith("=1");
 }
 if(!result.bun)throw Error("required-runtime-unavailable");
 return result;
}
export function startupGuidance(paths:readonly string[],capabilities:Capabilities):string {
 // Revalidate structured evidence, including exact inventory keys and scalar types.
 if(!capabilities||typeof capabilities!=="object"||Object.keys(capabilities).length!==startupTools.length||
    startupTools.some(name=>!Object.hasOwn(capabilities,name)||typeof capabilities[name]!=="boolean")||!capabilities.bun)
  throw Error("invalid-tool-inventory");
 const files=[...new Set(paths.filter(p=>typeof p==="string"&&p.length<=180&&
  p.split("/").every(part=>/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(part))&&
  /\.(?:[cm]?[jt]s|jsx|tsx|json)$/.test(p)))].sort();
 const available=startupTools.filter(k=>capabilities[k]).join(", ");
 const absent=startupTools.filter(k=>!capabilities[k]).join(", ")||"none";
 const text="Verified startup facts (public workspace paths only): available commands: "+available+
  "; unavailable: "+absent+". Avoid retrying unavailable commands. Use direct targeted reads of known paths, not a broad discovery pass unless missing necessary information. Read the implementation before changing or depending on it; paths are not code evidence.\nExisting source/manifest paths (not exhaustive): ";
 let selected:string[]=[];
 for(const file of files){
  const next=[...selected,file];
  if(Buffer.byteLength(text+next.join(", ")+". Omitted: "+files.length+".")>startupByteLimit)break;
  selected=next;
 }
 return text+(selected.join(", ")||"none supplied")+". Omitted: "+(files.length-selected.length)+".";
}
