import {createHash} from "node:crypto";
import type {Check} from "./public-cases";
import {oneOf} from "./public-validation";
type Stage={instruction:string;checks:Check[]};
type Workload={id:string;source:string;edit:string[];requirement:string;stages:Stage[];hidden:Check[]};
const http=(expected:unknown[],method:string,path:string,headers={},...fields:string[]):Check=>({op:"http",args:["service",method,path,headers,...fields],expected});
const status=(n:number,method:string,path:string,headers={}):Check=>http([n],method,path,headers,"@status");
const stage=(instruction:string,...checks:Check[]):Stage=>({instruction,checks});
const cat="/documents";
const en={id:"guide",title:"Guide",body:"Welcome"};
const fr={id:"guide",title:"Guide FR",body:"Bienvenue"};
const index=[{id:"guide",title:"Guide"},{id:"reference",title:"Reference"},{id:"tutorial",title:"Tutorial"}];
const catalog:Workload={
 id:"catalog-integration",source:"negotiator",edit:["service.js","lib/catalog.js","lib/query.js","lib/response.js","lib/conditional.js","lib/selection.js"],
 requirement:"Extend this pinned Negotiator repository with a small multilingual document HTTP service. Export the CommonJS request handler from service.js and separate immutable catalog, query validation, response serialization, conditional handling and representation selection into the named lib modules. Implement features incrementally as supplied. Use exclusively built-in modules and the existing Negotiator library; do not modify upstream APIs. For /documents use an ordered catalog of guide, reference, tutorial; guide titles/bodies en Guide/Welcome, fr Guide FR/Bienvenue; reference en Reference/Details, fr Reference FR/Details FR; tutorial en Tutorial/Learn, fr Tutorial FR/Apprendre. All JSON uses compact JSON.stringify with the property order shown in the contract (id, title, body for detail; items, total for list; id, title for each item). All error bodies are JSON {error: machine-code} with UTF-8. Unless specified, HEAD uses the same headers/status as GET and no body.",
 stages:[
  stage("Create service and catalog modules; GET /health returns JSON {ok:true} with 200.",http([200,{ok:true}],"GET","/health")),
  stage("Implement route dispatch: unmatched routes return 404 {error:'not_found'}.",http([404,{error:"not_found"}],"GET","/missing")),
  stage("Support only GET and HEAD on known routes; other methods return 405 and Allow: GET, HEAD, error method_not_allowed.",http([405,{error:"method_not_allowed"},"GET, HEAD"],"POST","/health",{},"allow")),
  stage("Implement GET /documents with JSON {items:[{id,title},...],total:3} in catalog order, English default.",http([200,{items:index,total:3}],"GET",cat)),
  stage("Implement GET /documents/guide and other IDs returning {id,title,body}; unknown IDs return not_found.",http([200,en],"GET",cat+"/guide"),status(404,"GET",cat+"/missing")),
  stage("Move serialization to lib/response.js and add precise UTF-8 byte Content-Length and Content-Type application/json; charset=utf-8.",http([200,String(Buffer.byteLength(JSON.stringify(en))),"application/json"],"GET",cat+"/guide",{},"@headers","content-length","content-type")),
  stage("Implement HEAD on list and detail without body but equivalent metadata.",http([200,"",String(Buffer.byteLength(JSON.stringify(en)))],"HEAD",cat+"/guide",{},"content-length")),
  stage("Use Negotiator for detail and list language preference: en default, fr available. Content-Language selects the language.",http([200,fr,"fr"],"GET",cat+"/guide",{"accept-language":"fr"},"content-language")),
  stage("Reject unacceptable languages with 406 {error:'not_acceptable'}; respect quality weights and q=0.",http([406,{error:"not_acceptable"}],"GET",cat+"/guide",{"accept-language":"de"}),http([200,en],"GET",cat+"/guide",{"accept-language":"fr;q=0,en"})),
  stage("Implement media selection in lib/selection.js using Negotiator: application/json default, text/plain also supported. Detail text is title + newline + body + newline.",http([200,"Guide\nWelcome\n","text/plain"],"GET",cat+"/guide",{accept:"text/plain"},"content-type")),
  stage("Text list is titles in selected order, one title per line with trailing newline when nonempty; empty list is empty string.",http([200,"Guide\nReference\nTutorial\n"],"GET",cat,{accept:"text/plain"})),
  stage("Reject unacceptable media with 406; set Vary exactly Accept, Accept-Language on successful document representations.",http([406,{error:"not_acceptable"}],"GET",cat,{accept:"image/png"}),http([200,"Accept, Accept-Language"],"GET",cat,{},"@headers","vary")),
  stage("Implement query parsing in lib/query.js. List q filters titles by case-insensitive substring after trimming; total is filtered count.",http([200,{items:[index[1]],total:1}],"GET",cat+"?q=REF")),
  stage("Filter using the chosen language; q may match a localized title.",http([200,{items:[{id:"guide",title:"Guide FR"},{id:"reference",title:"Reference FR"},{id:"tutorial",title:"Tutorial FR"}],total:3}],"GET",cat+"?q=fr",{"accept-language":"fr"})),
  stage("List limit is integer 1..3, default 3; offset integer 0..999, default 0; total is before paging.",http([200,{items:[index[1]],total:3}],"GET",cat+"?limit=1&offset=1")),
  stage("Validate integers strictly: reject sign, decimals, leading zeros except zero, empty, out of bounds, or duplicate limit/offset/q with 400 invalid_query.",http([400,{error:"invalid_query"}],"GET",cat+"?limit=0"),status(400,"GET",cat+"?offset=01"),status(400,"GET",cat+"?q=a&q=b")),
  stage("Reject unknown list query parameters and any query on detail or health with invalid_query.",status(400,"GET",cat+"?sort=title"),status(400,"GET",cat+"/guide?q=x"),status(400,"GET","/health?bad=1")),
  stage("Handle empty filtered results and out-of-range offsets as 200 with empty items and correct total.",http([200,{items:[],total:0}],"GET",cat+"?q=unknown"),http([200,{items:[],total:3}],"GET",cat+"?offset=99")),
  stage("Add a strong ETag to each successful document representation, exact quoted lowercase SHA-256 of serialized body bytes; put conditional logic in lib/conditional.js.",http([200,'"'+createHash("sha256").update(JSON.stringify(en)).digest("hex")+'"'],"GET",cat+"/guide",{},"@headers","etag")),
  stage("If-None-Match matching exact ETag or * on GET/HEAD returns 304 without body.",http([304,""],"GET",cat+"/guide",{"if-none-match":"*"}),http([304,""],"HEAD",cat,{"if-none-match":"*"})),
  stage("If-None-Match uses weak comparison and comma-separated tags; unmatched tags send a normal 200.",http([200,en],"GET",cat+"/guide",{"if-none-match":'"old"'}),status(304,"GET",cat+"/guide",{"if-none-match":'"other", W/"'+createHash("sha256").update(JSON.stringify(en)).digest("hex")+'"'})),
  stage("304 retains ETag, Vary and Content-Language; send no body and do not explicitly set Content-Length. The pinned Bun transport may emit Content-Length: 0; either omitted or zero is accepted.",http([304,"","fr","Accept, Accept-Language",oneOf(null,"0")],"GET",cat+"/guide",{"if-none-match":"*","accept-language":"fr"},"content-language","vary","content-length")),
  stage("Set Cache-Control public, max-age=60 for successful document representations including 304; no-store for errors and /health.",http([200,"public, max-age=60"],"GET",cat,{},"@headers","cache-control"),http([404,"no-store"],"GET","/other",{},"@headers","cache-control")),
  stage("Use a safe path parser: reject decoded slashes, visible traversal segments and malformed percent-encoding as 400 invalid_path; if the HTTP transport canonicalizes a traversal target to an unknown route before the handler, return 404 not_found. Valid encoded IDs such as %67uide work.",http([200,en],"GET",cat+"/%67uide"),http([400,{error:"invalid_path"}],"GET",cat+"/%2F"),status(400,"GET",cat+"/%ZZ")),
  stage("Ensure method and query errors on HEAD have no body; JSON error serialization remains consistent and includes precise byte length.",http([400,"","application/json"],"HEAD",cat+"?limit=0",{},"content-type")),
  stage("Integrate filtering, paging, localization and media quality in a single response; fix any ordering interactions.",http([200,"Reference FR\n","fr"],"GET",cat+"?q=fr&limit=1&offset=1",{accept:"text/plain;q=1,application/json;q=0.2","accept-language":"fr"},"content-language")),
  stage("Validate conditional responses vary with language and media: an English JSON ETag cannot suppress French text. Audit representation-specific validators.",http([200,"Guide FR\nBienvenue\n"],"GET",cat+"/guide",{"if-none-match":'"'+createHash("sha256").update(JSON.stringify(en)).digest("hex")+'"',accept:"text/plain","accept-language":"fr"})),
  stage("Support language subtag negotiation: fr-CA maps to the supported fr language, preserving the chosen Content-Language.",http([200,fr,"fr"],"GET",cat+"/guide",{"accept-language":"fr-CA"},"content-language")),
  stage("Exercise media specificity: text/plain excluded with q=0 even if wildcard is accepted; JSON remains available.",http([200,en],"GET",cat+"/guide",{accept:"text/plain;q=0,*/*;q=0.5"})),
  stage("Add Vary: Accept, Accept-Language to 406 document negotiation errors too; these remain no-store.",http([406,"Accept, Accept-Language","no-store"],"GET",cat,{accept:"image/png"},"@headers","vary","cache-control")),
  stage("Validate encoded query whitespace and case-folded filtering with paging, including exact page-end behavior.",http([200,{items:[index[0]],total:1}],"GET",cat+"?q=%20GUIDE%20&limit=2"),http([200,{items:[],total:3}],"GET",cat+"?offset=3")),
  stage("Audit HEAD for a localized paginated plain-text list; preserve UTF-8 byte length and negotiation headers.",http([200,"",String(Buffer.byteLength("Reference FR\n")),"fr"],"HEAD",cat+"?limit=1&offset=1",{accept:"text/plain","accept-language":"fr"},"content-length","content-language")),
  stage("Confirm the list ETag includes the selected page and filter. A tag for the full list must not suppress a different page.",http([200,{items:[index[0]],total:3}],"GET",cat+"?limit=1",{"if-none-match":'"'+createHash("sha256").update(JSON.stringify({items:index,total:3})).digest("hex")+'"'})),
  stage("Review upstream API compatibility and final service routing/validation. Run the entire cumulative suite; fix outstanding regressions.",{op:"negotiate",args:["language",{"accept-language":"fr"},["en","fr"]],expected:"fr"})
 ],
 hidden:[
  http([200,{id:"tutorial",title:"Tutorial FR",body:"Apprendre"}],"GET",cat+"/tutorial",{"accept-language":"fr;q=0.9,en;q=0.1"}),
  http([200,{items:[index[2]],total:3}],"GET",cat+"?limit=2&offset=2"),
  http([200,"", "0"],"GET",cat+"?q=missing",{accept:"text/plain"},"content-length"),
  status(400,"GET",cat+"?limit=1.0"),status(400,"GET",cat+"?offset=-1"),status(400,"GET",cat+"?limit=2&limit=1"),
  status(404,"GET",cat+"/reference/extra"),status(406,"GET",cat,{accept:"*/*;q=0"}),
  http([405,"GET, HEAD"],"DELETE",cat+"/tutorial",{},"@headers","allow"),
  http([304,"public, max-age=60"],"HEAD",cat+"/reference",{"if-none-match":"*"},"@headers","cache-control"),
  http([200,"", "text/plain", "fr"],"HEAD",cat+"/guide",{accept:"text/plain","accept-language":"fr"},"content-type","content-language"),
 ]
};
const bytes="abcdefghijklmnopqrstuvwxyz";
const unicode="café 雪\n";
const digest=(value:string)=>'"'+createHash("sha256").update(value).digest("hex")+'"';
const etag=digest(bytes);
const path="/files/alpha.txt";
// Public contract invariants across different asset/method combinations. These
// are not copies of the existing held-out examples and apply equally to A/C/D.
export const conditionalAssetMetadataChecks:Check[]=[
 http([304,"","bytes",digest(unicode)],"GET","/files/unicode.txt",{"if-none-match":"*"},"accept-ranges","etag"),
 http([304,"","bytes",digest("")],"HEAD","/files/empty.txt",{"if-none-match":digest("")},"accept-ranges","etag")
];
const download:Workload={
 id:"download-integration",source:"range-parser",edit:["service.js","lib/assets.js","lib/ranges.js","lib/response.js","lib/conditional.js","lib/disposition.js"],
 requirement:"Build a dependency-free CommonJS HTTP asset download service using the pinned range-parser library. Export the request handler from service.js; separate asset metadata, range parsing, response serialization, conditionals, and disposition into the named lib modules. Immutable files: alpha.txt = abcdefghijklmnopqrstuvwxyz (26 bytes); unicode.txt = café 雪 followed by newline (UTF-8); empty.txt = empty. All files use text/plain; charset=utf-8. Error bodies JSON {error: machine-code}, except 416 responses have empty body. Implement each staged requirement; do not change upstream range-parser or tests.",
 stages:[
  stage("Create assets and basic routing; GET /health returns JSON {ok:true}.",http([200,{ok:true}],"GET","/health")),
  stage("Unknown routes or IDs return 404 not_found.",http([404,{error:"not_found"}],"GET","/files/missing")),
  stage("Known paths allow GET and HEAD; other methods return 405 method_not_allowed with Allow GET, HEAD.",http([405,{error:"method_not_allowed"},"GET, HEAD"],"POST",path,{},"allow")),
  stage("Implement full GET returning immutable bytes and text/plain.",http([200,bytes,"text/plain"],"GET",path,{},"content-type")),
  stage("Return UTF-8 bytes of unicode and empty assets, accurate Content-Length for all GETs.",http([200,unicode,String(Buffer.byteLength(unicode))],"GET","/files/unicode.txt",{},"content-length"),http([200,"","0"],"GET","/files/empty.txt",{},"content-length")),
  stage("Move formatting into response module; HEAD sends GET headers but no body.",http([200,"","26"],"HEAD",path,{},"content-length")),
  stage("Advertise Accept-Ranges: bytes on successful file responses.",http([200,"bytes"],"GET",path,{},"@headers","accept-ranges")),
  stage("Use existing range-parser in lib/ranges.js for single closed byte ranges; 206 with accurate Content-Range and length.",http([206,"cde","bytes 2-4/26","3"],"GET",path,{range:"bytes=2-4"},"content-range","content-length")),
  stage("Support open-ended byte ranges.",http([206,"xyz","bytes 23-25/26"],"GET",path,{range:"bytes=23-"},"content-range")),
  stage("Support suffix byte ranges, including oversized positive suffix returning whole nonempty file with 206. Adapt the upstream result locally.",http([206,"xyz"],"GET",path,{range:"bytes=-3"}),http([206,bytes,"bytes 0-25/26"],"GET",path,{range:"bytes=-99"},"content-range")),
  stage("Clamp end to file size and handle one-byte ranges.",http([206,"z","bytes 25-25/26"],"GET",path,{range:"bytes=25-999"},"content-range"),http([206,"a"],"GET",path,{range:"bytes=0-0"})),
  stage("Unsatisfiable or zero suffix returns 416, empty body, Content-Range bytes */N.",http([416,"","bytes */26"],"GET",path,{range:"bytes=26-"},"content-range"),status(416,"GET",path,{range:"bytes=-0"})),
  stage("Any valid single byte range on empty asset returns 416 bytes */0.",http([416,"","bytes */0"],"GET","/files/empty.txt",{range:"bytes=-2"},"content-range")),
  stage("Ignore malformed Range or unsupported units (return normal 200); syntactically valid multiple ranges are intentionally unsupported and return 416.",http([200,bytes],"GET",path,{range:"items=0-1"}),http([200,bytes],"GET",path,{range:"garbage"}),status(416,"GET",path,{range:"bytes=0-1,4-5"})),
  stage("HEAD ignores Range and returns full representation headers and no body.",http([200,"","26",null],"HEAD",path,{range:"bytes=0-1"},"content-length","content-range")),
  stage("Add exact strong ETag quoted lowercase SHA-256 of complete asset bytes; share across partial and full responses.",http([200,etag],"GET",path,{},"@headers","etag"),http([206,etag],"GET",path,{range:"bytes=0-1"},"@headers","etag")),
  stage("Implement If-None-Match exact match or * returning 304, no body.",http([304,""],"GET",path,{"if-none-match":etag}),http([304,""],"HEAD",path,{"if-none-match":"*"})),
  stage("Weak and comma-separated If-None-Match supported; unmatched tag returns 200. 304 evaluated before Range.",http([304,""],"GET",path,{"if-none-match":'"other", W/'+etag,range:"bytes=0-1"}),http([200,bytes],"GET",path,{"if-none-match":'"old"'})),
  stage("If-Range accepts exact strong ETag; mismatch or weak ETag ignores Range. Unrecognized dates also ignore Range.",http([206,"ab"],"GET",path,{range:"bytes=0-1","if-range":etag}),http([200,bytes],"GET",path,{range:"bytes=0-1","if-range":"W/"+etag})),
  stage("All 200/206/304 asset responses (GET or HEAD) include Cache-Control public, max-age=120 and Accept-Ranges: bytes. Conditional 304 retains the asset ETag and range capability metadata, sends no body; do not explicitly set Content-Length (Bun may emit zero automatically). Errors/health no-store.",http([304,"","public, max-age=120",oneOf(null,"0")],"GET",path,{"if-none-match":"*"},"cache-control","content-length"),http([404,"no-store"],"GET","/unknown",{},"@headers","cache-control"),...conditionalAssetMetadataChecks),
  stage("Support query download=1 to add Content-Disposition attachment; filename is fixed asset ID in quotes. download=0 or absent omits it.",http([200,'attachment; filename="alpha.txt"'],"GET",path+"?download=1",{},"@headers","content-disposition"),http([200,null],"GET",path+"?download=0",{},"@headers","content-disposition")),
  stage("Reject unknown query keys, duplicated download, and values other than 0 or 1 with 400 invalid_query; health accepts no query.",status(400,"GET",path+"?download=1&download=0"),status(400,"GET",path+"?download=yes"),status(400,"GET","/health?download=1")),
  stage("Decode a single filename segment safely; encoded slash/visible traversal/malformed percent escape returns 400 invalid_path; a traversal target canonicalized to an unknown path before handler dispatch may return 404 not_found. Valid encoded filename works.",http([200,bytes],"GET","/files/%61lpha.txt"),http([400,{error:"invalid_path"}],"GET","/files/%2F"),status(400,"GET","/files/%ZZ")),
  stage("Handle UTF-8 byte offsets correctly: bytes 0-4 of unicode.txt return café; calculate length from bytes, not characters.",http([206,"café","5"],"GET","/files/unicode.txt",{range:"bytes=0-4"},"content-length")),
  stage("Validate range syntax strictly: malformed numeric range (e.g. bytes=0-x or bytes=--1) is ignored, not interpreted loosely.",http([200,bytes],"GET",path,{range:"bytes=0-x"}),http([200,bytes],"GET",path,{range:"bytes=--1"})),
  stage("Ensure HEAD errors have zero response body and accurate JSON metadata; explicit 416 has zero content length.",http([404,"","application/json"],"HEAD","/missing",{},"content-type"),http([416,"0"],"GET",path,{range:"bytes=99-100"},"@headers","content-length")),
  stage("Integrate download disposition with range and conditional handling; successful 206 has attachment header and full asset ETag.",http([206,"bc",etag,'attachment; filename="alpha.txt"'],"GET",path+"?download=1",{range:"bytes=1-2"},"etag","content-disposition")),
  stage("Accept case-insensitive bytes range units and normalize locally before calling range-parser.",http([206,"ab"],"GET",path,{range:"BYTES=0-1"})),
  stage("Reject unsafe integer range endpoints as malformed and ignore the Range; do not allow precision loss.",http([200,bytes],"GET",path,{range:"bytes=0-9007199254740992"}),http([200,bytes],"GET",path,{range:"bytes=-9007199254740992"})),
  stage("Include current ETag and Accept-Ranges on 416 to help clients retry, with no-store and an empty body.",http([416,etag,"bytes","no-store"],"GET",path,{range:"bytes=99-100"},"@headers","etag","accept-ranges","cache-control")),
  stage("Verify partial response transmits raw selected bytes even when the range splits a multibyte UTF-8 character; use raw byte validation.",http([206,"ww==","1"],"GET","/files/unicode.txt",{range:"bytes=3-3"},"@body64","content-length")),
  stage("Carry the selected download disposition on 304; keep the validator independent of disposition.",http([304,etag,'attachment; filename="alpha.txt"'],"GET",path+"?download=1",{"if-none-match":"*"},"@headers","etag","content-disposition")),
  stage("Validate precedence when a bad query accompanies a range, and when If-Range is an unsupported HTTP date; no accidental partial error body.",status(400,"GET",path+"?download=no",{range:"bytes=0-1"}),http([200,bytes],"GET",path,{"if-range":"Wed, 21 Oct 2015 07:28:00 GMT",range:"bytes=0-1"})),
  stage("Review cross-asset validator isolation and regressions on upstream Range parser. Run entire cumulative suite and fix outstanding defects.",http([200,unicode],"GET","/files/unicode.txt",{"if-none-match":etag}),{op:"range",args:[10,"bytes=1-2"],expected:["bytes",[[1,2]]]})
 ],
 hidden:[
  http([206,"bcd","bytes 1-3/26"],"GET",path,{range:"bytes=1-3"},"content-range"),
  http([206,"雪","3"],"GET","/files/unicode.txt",{range:"bytes=6-8"},"content-length"),
  http([416,"","bytes */0"],"GET","/files/empty.txt",{range:"bytes=0-0"},"content-range"),
  http([200,bytes],"GET",path,{range:"bytes=0-2","if-range":'"unknown"'}),
  http([304,etag,"bytes"],"HEAD",path,{"if-none-match":"W/"+etag},"@headers","etag","accept-ranges"),
  status(400,"GET",path+"?anything=1"),http([oneOf(400,404)],"GET","/files/%2e%2e",{},"@raw-target","@status"),
  http([200,"",String(Buffer.byteLength(unicode)),'attachment; filename="unicode.txt"'],"HEAD","/files/unicode.txt?download=1",{},"content-length","content-disposition")
 ]
};
export const longWorkloads=[catalog,download];
// Add a real synchronization API to each service, not synthetic operation padding.
// Existing stage contracts stay intact; this extends the product with an independent module.
for(const w of longWorkloads){
 const isCatalog=w===catalog;
 const content=isCatalog?[["guide","Welcome"],["reference","Details"],["tutorial","Learn"]]:[["alpha.txt",bytes],["unicode.txt",unicode],["empty.txt",""]];
 const items=content.map(([id,value])=>({id,bytes:Buffer.byteLength(value),etag:digest(value)}));
 const full={items,total:items.length},manifest="/manifest";
 const result=(entries:typeof items,total=entries.length)=>({items:entries,total});
 const fullTag=digest(JSON.stringify(full));
 const prefix=isCatalog?"ref":"uni";
 const selected=items[1];
 const ascending=[...items].sort((a,b)=>a.bytes-b.bytes||a.id.localeCompare(b.id));
 w.edit.push("lib/manifest.js");
 w.stages.push(
  stage("Add a separate lib/manifest.js synchronization API at GET /manifest. Return compact JSON {items,total} with records {id,bytes,etag} in original order. bytes and strong quoted SHA-256 etag correspond to "+(isCatalog?"the English document body only (Welcome, Details, Learn).":"the exact immutable asset bytes.")+" Do not change existing routes.",http([200,full],"GET",manifest)),
  stage("Manifest supports HEAD with identical JSON metadata and no body; Content-Length is UTF-8 byte length.",http([200,"",String(Buffer.byteLength(JSON.stringify(full))),"application/json"],"HEAD",manifest,{},"content-length","content-type")),
  stage("Manifest method restrictions match existing routes: GET/HEAD only; 405 includes Allow and method_not_allowed.",http([405,{error:"method_not_allowed"},"GET, HEAD"],"POST",manifest,{},"allow")),
  stage("Add prefix query: filter by case-sensitive id prefix, default empty. total equals filtered count, before pagination.",http([200,result([selected])],"GET",manifest+"?prefix="+prefix),http([200,result([])],"GET",manifest+"?prefix=NONE")),
  stage("Add minBytes integer query (0..1000000), inclusive; default 0, reject empty, non-canonical integers and out-of-range values with 400 invalid_query.",http([200,result(items.filter(x=>x.bytes>=7))],"GET",manifest+"?minBytes=7"),status(400,"GET",manifest+"?minBytes=-1"),status(400,"GET",manifest+"?minBytes=01")),
  stage("Support order=asc or desc by byte size then id ascending for ties; absent retains original order.",http([200,result(ascending)],"GET",manifest+"?order=asc"),status(400,"GET",manifest+"?order=other")),
  stage("Support limit 1..3 default 3 and offset 0..999 default 0, canonical integers only. Sort/filter before paging; total is before paging.",http([200,result([ascending[1]],3)],"GET",manifest+"?order=asc&offset=1&limit=1")),
  stage("Reject unknown and repeated query keys; preserve old endpoints' stricter query rules.",status(400,"GET",manifest+"?prefix=a&prefix=b"),status(400,"GET",manifest+"?unknown=1"),status(400,"GET",manifest+"?limit=04")),
  stage("Return a strong quoted SHA-256 ETag for the exact compact manifest JSON payload.",http([200,fullTag],"GET",manifest,{},"@headers","etag")),
  stage("Use If-Match strong exact or * precondition on manifest; mismatches (including weak tags) return 412 precondition_failed.",http([412,{error:"precondition_failed"}],"GET",manifest,{"if-match":"W/"+fullTag}),http([200,full],"GET",manifest,{"if-match":fullTag})),
  stage("Evaluate If-Match before If-None-Match; valid latter matches weak/list tags or *, returning 304 no body.",http([412,{error:"precondition_failed"}],"GET",manifest,{"if-match":'"stale"',"if-none-match":"*"}),http([304,"",fullTag],"GET",manifest,{"if-none-match":'"other", W/'+fullTag},"etag")),
  stage("Manifest cache-control is public, max-age=30 on 200/304 and no-store on errors. 304 omits explicit Content-Length and has no body (Bun may add 0).",http([304,"","public, max-age=30",oneOf(null,"0")],"GET",manifest,{"if-none-match":"*"},"cache-control","content-length"),http([400,"no-store"],"GET",manifest+"?bad=1",{},"@headers","cache-control")),
  stage("Add X-Content-Type-Options: nosniff on manifest success; ignore Range requests on manifest JSON.",http([200,full,"nosniff"],"GET",manifest,{range:"bytes=0-1"},"x-content-type-options")),
  stage("Integrate manifest query filters and validators: the full-list ETag must not suppress a distinct filtered representation.",http([200,result([selected])],"GET",manifest+"?prefix="+prefix,{"if-none-match":fullTag})),
  stage("Verify HEAD and method/query integrity for errors and conditional responses, including empty manifest pages.",http([400,""],"HEAD",manifest+"?limit=0"),http([200,result([],3)],"GET",manifest+"?offset=99")),
  stage("Complete final compatibility audit; confirm original route behavior and sync endpoint remain independent.",http([200,full],"GET",manifest))
 );
 const desc=[...items].sort((a,b)=>b.bytes-a.bytes||a.id.localeCompare(b.id));
 w.hidden.push(http([200,result(desc)],"GET",manifest+"?order=desc"),status(400,"GET",manifest+"?minBytes=1000001"),
  http([200,result(items.filter(x=>x.bytes>=5).slice(0,1),items.filter(x=>x.bytes>=5).length)],"GET",manifest+"?minBytes=5&limit=1"),
  http([304,""],"HEAD",manifest,{"if-none-match":"*"}),http([200,full],"GET",manifest,{"if-match":"*"}),
  {op:"moduleLayout",args:w.edit.filter(x=>x!=="service.js"),expected:true});
}
