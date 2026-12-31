// Opt-in planning. Token telemetry is caller-provided; packet bytes are enforced separately.
import { Store, bytes } from "./store";
import { OptimizerError } from "./errors";

export interface AdaptiveRequest {
  task:string; query:string; windowTokens:number; usedTokens:number; reserveTokens:number;
  maxBytes?:number; bytesPerToken?:number; dependencyDepth?:number; includeCheckpoint?:boolean; compact?:boolean;
}
const integer=(n:number,min:number,max:number)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const invalid=()=>{throw new OptimizerError("INVALID_INPUT","Invalid adaptive planning bounds");};
const columns=["id","kind","finding","source","files","symbols","verification","freshness","conflict"] as const;
type Packet=ReturnType<Store["retrieve"]>;
export function compactPacket(packet:Packet) {
  if(packet.status!=="ok")return packet;
  const items=[...packet.critical!,...packet.memories!];
  // Only encode known, complete packet records. Keep unusual or future fields verbatim.
  if(items.some(item=>Object.keys(item).length!==columns.length||columns.some(k=>!Object.hasOwn(item,k)||item[k]===undefined)))return packet;
  const encoded={status:"ok",format:"aco.packet.v1",checkpoint:packet.checkpoint,columns:[...columns],
    critical:packet.critical!.map(item=>columns.map(k=>item[k])),
    memories:packet.memories!.map(item=>columns.map(k=>item[k])),corrupt:packet.corrupt};
  return bytes(encoded)<bytes(packet)?encoded:packet;
}
export function expandPacket(packet:any):Packet {
  if(!packet||typeof packet!=="object")invalid();
  if(packet.format!=="aco.packet.v1")return packet;
  if(packet.status!=="ok"||JSON.stringify(packet.columns)!==JSON.stringify(columns)||
    !Array.isArray(packet.critical)||!Array.isArray(packet.memories)||!Array.isArray(packet.corrupt))invalid();
  const expand=(rows:unknown[][])=>rows.map(row=>{
    if(!Array.isArray(row)||row.length!==columns.length)invalid();
    return Object.fromEntries(columns.map((key,i)=>[key,row[i]]));
  });
  return {status:"ok",checkpoint:packet.checkpoint,critical:expand(packet.critical),memories:expand(packet.memories),corrupt:packet.corrupt} as Packet;
}
export function adaptiveBudget(args:Pick<AdaptiveRequest,"windowTokens"|"usedTokens"|"reserveTokens"|"maxBytes"|"bytesPerToken">) {
  const {windowTokens,usedTokens,reserveTokens,maxBytes=6000,bytesPerToken=2}=args;
  if(!integer(windowTokens,1,10000000)||!integer(usedTokens,0,100000000)||!integer(reserveTokens,0,windowTokens)||
    !integer(maxBytes,0,1000000)||!Number.isFinite(bytesPerToken)||bytesPerToken<0.25||bytesPerToken>8)invalid();
  const remainingTokens=Math.max(0,windowTokens-usedTokens-reserveTokens);
  const packetBytes=Math.min(maxBytes,Math.floor(remainingTokens*bytesPerToken));
  return {remainingTokens,packetBytes,bytesPerToken,estimated:true,
    action:remainingTokens===0?"continue":usedTokens/windowTokens>=.75?"compact":usedTokens/windowTokens>=.60?"prune":"retrieve"};
}
export function adaptivePlan(store:Store,args:AdaptiveRequest) {
  const policy=adaptiveBudget(args);
  const depth=args.dependencyDepth??0;
  if(!integer(depth,0,2)||typeof args.query!=="string"||Buffer.byteLength(args.query)>8000)invalid();
  let query=args.query;
  let packet=store.retrieve(args.task,query,policy.packetBytes);
  const included=new Set<string>();
  // Expand only explicit dependency identifiers from already-selected intact,
  // current/untracked evidence. The final packet is always a fresh ordinary retrieval,
  // preserving scope, lifecycle, conflicts, corruption and overflow behavior.
  if(packet.status==="ok"&&(depth||args.includeCheckpoint)){
    const records=depth?new Map(store.inspect(args.task,true).records.map(record=>[record.id,record])):new Map();
    const append=(value:string)=>{
      if(typeof value!=="string"||!value.trim()||included.has(value)||query.includes(value)||
        included.size>=16||Buffer.byteLength(query+" "+value)>Math.min(8000,Buffer.byteLength(args.query)+1000))return;
      included.add(value);query+=" "+value;
    };
    if(args.includeCheckpoint) {
      const state=packet.checkpoint?.state;
      if(state){append(state.active);append(state.next);for(const pending of state.pending.slice(0,4))append(pending);}
      if(query!==args.query)packet=store.retrieve(args.task,query,policy.packetBytes);
    }
    for(let i=0;i<depth&&packet.status==="ok";i++){
      const before=query;
      for(const item of [...packet.critical!,...packet.memories!]){
        if(item.freshness!=="current"&&item.freshness!=="untracked")continue;
        for(const dep of records.get(item.id)?.dependsOn??[])append(dep);
      }
      if(query===before)break;
      packet=store.retrieve(args.task,query,policy.packetBytes);
    }
  }
  const result=args.compact===false?packet:compactPacket(packet);
  return {policy,dependencyTerms:included.size,packet:result,packetBytes:bytes(result),
    plainBytes:bytes(packet),savedBytes:bytes(packet)-bytes(result)};
}
export interface ExtractRequest { task:string; text:string; kind:"test"|"compiler"|"generic"; limit?:number; retain?:boolean }
export function extractEvidence(store:Store,args:ExtractRequest) {
  const limit=args.limit??3000;
  if(!integer(limit,0,20000)||!["test","compiler","generic"].includes(args.kind))invalid();
  // Store performs credential checks and size validation before any excerpt is produced.
  const base=store.evidence(args.task,args.text,false);
  const lines=args.text.split(/\r?\n/);
  const hits:{line:number;kind:string;text:string}[]=[];
  let matched=0;
  for(let i=0;i<lines.length;i++){
    const line=lines[i];
    const category=/\b(?:fail(?:ed|ure)?|error|exception|panic|not ok)\b/i.test(line)?"failure":
      /\bwarning\b/i.test(line)?"warning":/\b(?:pass(?:ed)?|success|ok)\b/i.test(line)?"success":null;
    if(!category)continue;
    if(args.kind==="compiler"&&category==="success")continue;
    matched++;
    // Keep a bounded first/last sample; no raw tool log is retained by default.
    const record={line:i+1,kind:category,text:line.length>300?line.slice(0,200)+" … "+line.slice(-80):line};
    if(hits.length<40)hits.push(record);else{hits.splice(20,1);hits.push(record);}
  }
  hits.sort((a,b)=>Number(b.kind==="failure")-Number(a.kind==="failure")||a.line-b.line);
  const result={status:"ok",hash:base.hash,kind:args.kind,lines:lines.length,matched,omitted:matched,
    excerpts:[] as typeof hits,retained:false};
  if(bytes(result)>limit)return {status:"overflow",requiredBytes:bytes(result),budgetBytes:limit,hash:base.hash};
  for(const item of hits){
    result.excerpts.push(item);result.omitted--;
    if(bytes(result)>limit){result.excerpts.pop();result.omitted++;}
  }
  result.excerpts.sort((a,b)=>a.line-b.line);
  if(args.retain)result.retained=store.evidence(args.task,args.text,true).retained;
  return result;
}
