// Controller-side offline grader sanity fixture. Never mounted or copied into live workspaces.
const response=`module.exports=(req,res,status,value,headers={})=>{
 const body=Buffer.isBuffer(value)?value:Buffer.from(typeof value==="string"?value:JSON.stringify(value));
 if(status!==304)res.setHeader("Content-Length",String(body.length));
 for(const [k,v] of Object.entries(headers))res.setHeader(k,v);
 res.statusCode=status;res.end(req.method==="HEAD"||status===304?undefined:body);
};`;
const conditional=`const {createHash}=require("node:crypto");
exports.tag=body=>'"'+createHash("sha256").update(body).digest("hex")+'"';
exports.matches=(header,tag)=>String(header||"").split(",").some(x=>x.trim()==="*"||x.trim().replace(/^W\\//,"")===tag);`;
const route=`function location(req){
 const qpos=req.url.indexOf("?"),raw=qpos<0?req.url:req.url.slice(0,qpos),query=qpos<0?"":req.url.slice(qpos+1);
 const match=/^\\/(documents|files)\\/([^/]+)$/.exec(raw);
 let id=null;
 if(match){
  try{id=decodeURIComponent(match[2]);if(id==="."||id===".."||id.includes("/")||id.includes("\\\\")||id.includes("\\0"))return {invalid:true};}
  catch{return {invalid:true};}
 }
 return {raw,query:new URLSearchParams(query),id};
}`;
const common=`const send=require("./lib/response");const condition=require("./lib/conditional");
const json={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"};
const error=(req,res,status,code,headers={})=>send(req,res,status,{error:code},{...json,...headers});
`+route;
export const reference:Record<string,Record<string,string>>={
 "catalog-integration":{
 "lib/catalog.js":`module.exports=[
 ["guide","Guide","Welcome","Guide FR","Bienvenue"],
 ["reference","Reference","Details","Reference FR","Details FR"],
 ["tutorial","Tutorial","Learn","Tutorial FR","Apprendre"]
 ];`,
 "lib/query.js":`module.exports=q=>{
 let seen=new Set();
 for(const [k,v] of q){if(!["q","limit","offset"].includes(k)||seen.has(k))return null;seen.add(k);}
 const parse=(k,def,min,max)=>{const raw=q.get(k);if(raw===null)return def;
 return /^(0|[1-9][0-9]*)$/.test(raw)&&Number(raw)>=min&&Number(raw)<=max?Number(raw):null;};
 const limit=parse("limit",3,1,3),offset=parse("offset",0,0,999);
 return limit===null||offset===null?null:{limit,offset,q:(q.get("q")||"").trim().toLowerCase()};
 };`,
 "lib/selection.js":`const Negotiator=require("../index");
 module.exports=req=>{const n=new Negotiator(req);return {language:n.language(["en","fr"]),media:n.mediaType(["application/json","text/plain"])};};`,
 "lib/response.js":response,"lib/conditional.js":conditional,
 "service.js":common+`
 const catalog=require("./lib/catalog"),query=require("./lib/query"),select=require("./lib/selection");
 module.exports=(req,res)=>{
  const loc=location(req);if(loc.invalid)return error(req,res,400,"invalid_path");
  const {raw,id,query:q}=loc;
  if(raw==="/manifest")return require("./lib/manifest")(req,res,q);
  const health=raw==="/health",list=raw==="/documents",found=id&&raw.startsWith("/documents/")&&catalog.some(x=>x[0]===id);
  if(!health&&!list&&!found)return error(req,res,404,"not_found");
  if(!["GET","HEAD"].includes(req.method))return error(req,res,405,"method_not_allowed",{Allow:"GET, HEAD"});
  const filter=list?query(q):q.size?null:{};
  if(!filter)return error(req,res,400,"invalid_query");
  if(health)return send(req,res,200,{ok:true},json);
  const {language,media}=select(req);
  if(!language||!media)return error(req,res,406,"not_acceptable",{Vary:"Accept, Accept-Language"});
  const records=catalog.map(x=>({id:x[0],title:x[language==="fr"?3:1],body:x[language==="fr"?4:2]}));
  let body;
  if(list){
   const filtered=records.filter(x=>x.title.toLowerCase().includes(filter.q));
   const items=filtered.slice(filter.offset,filter.offset+filter.limit).map(({id,title})=>({id,title}));
   body=media==="application/json"?JSON.stringify({items,total:filtered.length}):items.map(x=>x.title+"\\n").join("");
  }else{
   const record=records.find(x=>x.id===id);
   body=media==="application/json"?JSON.stringify(record):record.title+"\\n"+record.body+"\\n";
  }
  const tag=condition.tag(body),headers={"Content-Type":media+"; charset=utf-8","Content-Language":language,Vary:"Accept, Accept-Language",ETag:tag,"Cache-Control":"public, max-age=60"};
  if(condition.matches(req.headers["if-none-match"],tag))return send(req,res,304,"",headers);
  return send(req,res,200,body,headers);
 };
 `},
 "download-integration":{
 "lib/assets.js":`module.exports={"alpha.txt":Buffer.from("abcdefghijklmnopqrstuvwxyz"),"unicode.txt":Buffer.from("café 雪\\n"),"empty.txt":Buffer.alloc(0)};`,
 "lib/ranges.js":`const parse=require("../index");
 module.exports=(header,size)=>{
  if(typeof header!=="string"||!/^bytes=(?:[0-9]+-[0-9]*|-[0-9]+)(?: *, *(?:[0-9]+-[0-9]*|-[0-9]+))*$/i.test(header))return null;
  if((header.match(/[0-9]+/g)||[]).some(n=>!Number.isSafeInteger(Number(n))))return null;
  header=header.toLowerCase();
  if(header.includes(",")||!size||header==="bytes=-0")return false;
  const suffix=/^bytes=-([0-9]+)$/.exec(header);
  if(suffix&&Number(suffix[1])>=size)return {start:0,end:size-1};
  const result=parse(size,header);
  return Array.isArray(result)&&result.length===1?result[0]:false;
 };`,
 "lib/disposition.js":`module.exports=(q,id)=>{
  if([...q].some(([k])=>k!=="download")||q.getAll("download").length>1||q.has("download")&&!["0","1"].includes(q.get("download")))return null;
  return q.get("download")==="1"?{"Content-Disposition":'attachment; filename="'+id+'"'}:{};
 };`,
 "lib/response.js":response,"lib/conditional.js":conditional,
 "service.js":common+`
 const assets=require("./lib/assets"),ranges=require("./lib/ranges"),disposition=require("./lib/disposition");
 module.exports=(req,res)=>{
  const loc=location(req);if(loc.invalid)return error(req,res,400,"invalid_path");
  const {raw,id,query:q}=loc;
  if(raw==="/manifest")return require("./lib/manifest")(req,res,q);
  const health=raw==="/health",found=raw.startsWith("/files/")&&id&&Object.hasOwn(assets,id);
  if(!health&&!found)return error(req,res,404,"not_found");
  if(!["GET","HEAD"].includes(req.method))return error(req,res,405,"method_not_allowed",{Allow:"GET, HEAD"});
  const disp=health?q.size?null:{}:disposition(q,id);
  if(!disp)return error(req,res,400,"invalid_query");
  if(health)return send(req,res,200,{ok:true},json);
  const data=assets[id],tag=condition.tag(data);
  const headers={"Content-Type":"text/plain; charset=utf-8","Cache-Control":"public, max-age=120","Accept-Ranges":"bytes",ETag:tag,...disp};
  if(condition.matches(req.headers["if-none-match"],tag))return send(req,res,304,"",headers);
  const range=req.method==="HEAD"||req.headers["if-range"]&&req.headers["if-range"]!==tag?null:ranges(req.headers.range,data.length);
  if(range===false)return send(req,res,416,"",{"Content-Range":"bytes */"+data.length,"Cache-Control":"no-store",ETag:tag,"Accept-Ranges":"bytes"});
  if(range)return send(req,res,206,data.subarray(range.start,range.end+1),{...headers,"Content-Range":"bytes "+range.start+"-"+range.end+"/"+data.length});
  return send(req,res,200,data,headers);
 };
 `}
};

// Separate reference module, never materialized in a live workspace.
function manifestSource(entries:[string,string][]){
 return `const send=require("./response"),condition=require("./conditional");
 const items=${JSON.stringify(entries)}.map(([id,value])=>({id,bytes:Buffer.byteLength(value),etag:condition.tag(value)}));
 const json={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"};
 const fail=(req,res,status,code,extra={})=>send(req,res,status,{error:code},{...json,...extra});
 module.exports=(req,res,q)=>{
 if(!["GET","HEAD"].includes(req.method))return fail(req,res,405,"method_not_allowed",{Allow:"GET, HEAD"});
 const keys=[...q.keys()];if(keys.some(k=>!["prefix","minBytes","order","limit","offset"].includes(k))||new Set(keys).size!==keys.length)return fail(req,res,400,"invalid_query");
 const num=(k,d,min,max)=>{const raw=q.get(k);if(raw===null)return d;return /^(0|[1-9][0-9]*)$/.test(raw)&&Number(raw)>=min&&Number(raw)<=max?Number(raw):null;};
 const min=num("minBytes",0,0,1000000),limit=num("limit",3,1,3),offset=num("offset",0,0,999),order=q.get("order");
 if(min===null||limit===null||offset===null||order!==null&&!["asc","desc"].includes(order))return fail(req,res,400,"invalid_query");
 let found=items.filter(i=>i.id.startsWith(q.get("prefix")||"")&&i.bytes>=min);
 if(order)found.sort((a,b)=>(order==="asc"?a.bytes-b.bytes:b.bytes-a.bytes)||a.id.localeCompare(b.id));
 const body=JSON.stringify({items:found.slice(offset,offset+limit),total:found.length}),tag=condition.tag(body);
 const match=req.headers["if-match"];
 if(match!==undefined&&!match.split(",").some(v=>v.trim()===tag||v.trim()==="*"))return fail(req,res,412,"precondition_failed");
 const headers={...json,"Cache-Control":"public, max-age=30",ETag:tag,"X-Content-Type-Options":"nosniff"};
 if(condition.matches(req.headers["if-none-match"],tag))return send(req,res,304,"",headers);
 return send(req,res,200,body,headers);
 };`;
}
reference["catalog-integration"]["lib/manifest.js"]=manifestSource([["guide","Welcome"],["reference","Details"],["tutorial","Learn"]]);
reference["download-integration"]["lib/manifest.js"]=manifestSource([["alpha.txt","abcdefghijklmnopqrstuvwxyz"],["unicode.txt","café 雪\n"],["empty.txt",""]]);
