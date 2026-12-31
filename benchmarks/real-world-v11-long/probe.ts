// This executable accepts cases without their expected values. Only the controller compares results.
import { createServer, request } from "node:http";
import { connect } from "node:net";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Check } from "./public-cases";

export type HttpAdapter=(handler:any,method:string,path:string,headers:any,fields:string[])=>Promise<unknown>;
export function httpObservation(status:number,rawBody:Buffer,headers:Record<string,any>,fields:string[]){
 const body=rawBody.toString("utf8");
 let value:unknown=body;
 if(body&&headers["content-type"]?.includes("application/json"))value=JSON.parse(body);
 const keys=fields.filter(name=>!name.startsWith("@"));
 const payload=fields.includes("@body64")?[rawBody.toString("base64")]:fields.some(name=>name.startsWith("@"))?[]:[value];
 const selected=keys.map(name=>name==="content-type"?headers[name]?.split(";")[0].trim().toLowerCase()??null:headers[name]??null);
 return [status,...payload,...selected];
}
// Some clients normalize encoded dot segments through their URL parser. This
// status-only probe writes the ASCII origin-form target verbatim on a loopback socket.
export function rawRequest(port:number,method:string,target:string,headers:Record<string,unknown>){
 if(!Number.isInteger(port)||port<1||port>65535||method!=="GET"||
    !/^\/[\x21-\x7e]*$/.test(target)||/[\r\n]/.test(target)||target.includes("#"))throw Error("Invalid raw target");
 const lines=[method+" "+target+" HTTP/1.1","Host: 127.0.0.1:"+port,"Connection: close"];
 for(const [key,value] of Object.entries(headers)){
  if(!/^[a-zA-Z0-9-]+$/.test(key)||typeof value!=="string"||/[\r\n]/.test(value)||/^(host|connection|content-length|transfer-encoding)$/i.test(key))throw Error("Invalid raw header");
  lines.push(key+": "+value);
 }
 return lines.join("\r\n")+"\r\n\r\n";
}
export function parseStatusLine(line:string){
 const match=/^HTTP\/1\.[01] ([1-5][0-9]{2})(?: .*)?$/.exec(line);
 if(!match)throw Error("Invalid raw HTTP status line");
 return Number(match[1]);
}
async function rawStatus(port:number,method:string,path:string,headers:Record<string,unknown>){
 const wire=rawRequest(port,method,path,headers);
 return new Promise<number>((resolve,reject)=>{
  const socket=connect({host:"127.0.0.1",port});
  let data="",settled=false;
  const done=(error:Error|null,status?:number)=>{
   if(settled)return;settled=true;clearTimeout(timer);socket.destroy();
   if(error)reject(error);else resolve(status!);
  };
  const timer=setTimeout(()=>done(Error("Raw probe timeout")),2000);
  socket.on("connect",()=>socket.write(wire,"ascii"));
  socket.on("error",error=>done(error));
  socket.on("end",()=>done(Error("Raw probe ended without status")));
  socket.on("close",()=>done(Error("Raw probe closed without status")));
  socket.on("data",chunk=>{
   data+=chunk.toString("latin1");
   const end=data.indexOf("\r\n");
   if(end<0){if(data.length>8192)done(Error("Raw status too long"));return;}
   try{done(null,parseStatusLine(data.slice(0,end)));}catch(error){done(error as Error);}
  });
 });
}
export async function exercise(root: string, op: string, args: any[],adapter?:HttpAdapter): Promise<unknown> {
  const require = createRequire(join(root, "package.json"));
  const load = () => require("./index.js");
  switch (op) {
    case "range": {
      const result = load()(...args);
      return Array.isArray(result) ? [(result as any).type, result.map(({ start, end }) => [start, end])] : result;
    }
    case "negotiate": {
      const [method, headers, ...rest] = args;
      return new (load())({ headers })[method](...rest) ?? null;
    }
    case "media": return load().format(load().parse(args[0]));
    case "strict": {
      const parser = load().parseStrict;
      if (typeof parser !== "function") return { missing: true };
      try { return parser(args[0]); } catch (error) { return (error as Error).name; }
    }
    case "encode": return load()(args[0]);
    case "segment": return load().segment(args[0]);
    case "report": return new (load())({ headers: args[0] }).report(args[1]);
    case "invalidReport": {
      const negotiator = new (load())({ headers: {} });
      if (typeof negotiator.report !== "function") return { missing: true };
      try { return negotiator.report(args[0]); } catch (error) { return (error as Error).name; }
    }
    case "sharedRank": {
      const shared = require("./lib/priority.js");
      const compare = typeof shared === "function" ? shared : shared.compareSpecs;
      load();
      const paths = ["charset", "encoding", "language", "mediaType"].map(name => join(root, "lib", name + ".js"));
      return typeof compare === "function" && paths.every(path => !/function\s+compareSpecs\s*\(/.test(require("node:fs").readFileSync(path, "utf8")));
    }
    case "moduleLayout": {
      require("./service.js");
      return args.every((name:string)=>Object.hasOwn(require.cache,require.resolve("./"+name)));
    }
    case "http": {
      const [module, method, path, headers, ...fields]: string[] = args;
      if (!["endpoint", "service"].includes(module)) throw Error("Invalid probe module");
      const handler=require("./"+module+".js");
      if(adapter)return adapter(handler,method,path,headers,fields);
      const server = createServer(handler);
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
      });
      try {
        const address = server.address();
        if (!address || typeof address === "string") throw Error("Probe address unavailable");
        if(fields.includes("@raw-target")){
          if(fields.length!==2||!fields.includes("@status"))throw Error("Raw target probe is status-only");
          return [await rawStatus(address.port,method,path,headers as any)];
        }
        return await new Promise((resolve, reject) => {
          const req = request({ host: "127.0.0.1", port: address.port, method, path, headers: headers as any }, res => {
            const chunks:Buffer[]=[];let size=0;
            res.on("data", chunk => {
              const data=Buffer.from(chunk);chunks.push(data);size+=data.length;
              if (size > 32_768) req.destroy(Error("Probe response exceeded the cap"));
            });
            res.on("error", reject);
            res.on("end", () => {
              try{resolve(httpObservation(res.statusCode!,Buffer.concat(chunks),res.headers,fields));}
              catch{reject(Error("Invalid HTTP response"));}

            });
          });
          req.setTimeout(2_000, () => req.destroy(Error("Probe timeout")));
          req.on("error", reject);
          req.end();
        });
      } finally { server.closeAllConnections(); server.close(); }
    }
    default: throw Error("Unknown probe operation");
  }
}
export async function observe(root: string, checks: Pick<Check, "op" | "args">[],adapter?:HttpAdapter) {
  const values = [];
  for (const { op, args } of checks) {
    try { values.push({ value: await exercise(root, op, args,adapter) }); }
    catch(error) { const detail=error instanceof Error?error.name+": "+error.message:"Unknown observation error";values.push({error:true,detail:detail.length<=1024?detail:detail.slice(0,1024)+" [truncated]"}); }
  }
  return values;
}
if (import.meta.main) {
  const payload = await new Response(Bun.stdin.stream()).json();
  process.stdout.write(JSON.stringify(await observe(process.argv[2], payload)) + "\n");
}
