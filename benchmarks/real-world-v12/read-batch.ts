// Public, deterministic helper. One command can return multiple exact line ranges.
// No hidden data, state, summaries, cache keys, or model calls.
import {lstatSync,readFileSync,realpathSync} from "node:fs";
import {resolve,relative,isAbsolute} from "node:path";
export const defaultReadByteLimit=6400;
export function readRanges(root:string,args:string[],byteLimit=defaultReadByteLimit){
 if(!Number.isSafeInteger(byteLimit)||byteLimit<256||byteLimit>defaultReadByteLimit)throw Error("Invalid read byte limit");
 if(args.length<1||args.length>12)throw Error("Use 1-12 path:start:end ranges");
 const base=realpathSync(root),seen=new Set<string>(),out:string[]=[];
 for(const arg of args){
  const m=/^([a-zA-Z0-9._/-]+):([1-9][0-9]*):([1-9][0-9]*)$/.exec(arg);
  if(!m||isAbsolute(m[1])||m[1].split("/").some(x=>!x||x==="."||x===".."))throw Error("Invalid path/range");
  const [start,end]=[Number(m[2]),Number(m[3])];
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end<start||end-start>=200)throw Error("Invalid range bounds");
  const path=resolve(base,m[1]),actual=realpathSync(path),rel=relative(base,actual);
  if(actual!==path||!rel||rel.startsWith("../")||isAbsolute(rel))throw Error("Unsafe path");
  const info=lstatSync(actual);if(!info.isFile()||info.size>1_000_000)throw Error("Invalid file");
  const key=actual+":"+start+":"+end;if(seen.has(key))continue;seen.add(key);
  const lines=readFileSync(actual,"utf8").split(/\r?\n/);
  if(start>lines.length)throw Error("Range starts after EOF");
  out.push(m[1]+":"+start+"-"+Math.min(end,lines.length)+" of "+lines.length+" lines\n"+lines.slice(start-1,end).map((line,i)=>(start+i)+": "+line).join("\n"));
 }
 const text=out.join("\n\n");
 if(Buffer.byteLength(text)>byteLimit)throw Error("Read batch exceeds "+byteLimit+" bytes; request narrower ranges (no data was returned)");
 return text;
}
export function parseReadArgs(args:string[]){
 const [first,...rest]=args;
 if(first?.startsWith("--max-bytes=")){
  const value=first.slice("--max-bytes=".length);
  if(!/^[1-9][0-9]*$/.test(value))throw Error("Invalid read byte limit");
  const byteLimit=Number(value);
  if(!Number.isSafeInteger(byteLimit)||byteLimit<256||byteLimit>defaultReadByteLimit)throw Error("Invalid read byte limit");
  return {ranges:rest,byteLimit};
 }
 return {ranges:args,byteLimit:defaultReadByteLimit};
}
if(import.meta.main){try{const {ranges,byteLimit}=parseReadArgs(process.argv.slice(2));console.log(readRanges(import.meta.dir,ranges,byteLimit))}catch(error){console.error(error instanceof Error?error.message:"Read failed");process.exitCode=1}}
