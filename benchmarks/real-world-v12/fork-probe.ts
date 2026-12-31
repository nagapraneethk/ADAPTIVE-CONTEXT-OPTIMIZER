// Credential-free native thread-fork capability probe. No turns or inference.
// Not a shared executed-prefix benchmark and never contributes release evidence.
import {rmSync} from "node:fs";
import {join} from "node:path";
import {options} from "./config";
import {acoRelease} from "./aco";
import {containerName,inspect} from "./container";
import {createStage,prepareController,spawnController,stopWorker,verifyExternalIsolation,bound,threadEnvironments,startController} from "./external";
import {Codex} from "./codex";
import {Trace} from "./trace";
import {tasks} from "./tasks";
import {prepare} from "./verification";
import {inventory} from "./workspace";
import {sha256} from "../live-runner";
const settings=options(),name=containerName();
let stage:string|undefined,client:Codex|undefined;
let supported=false,reason="unverified";
try{
 await inspect(settings);
 stage=createStage();prepare(join(stage,"work"),tasks[0]);
 const paths=prepareController(settings,stage,name,"A",acoRelease().files,false);
 startController(settings,paths,"A");
 const trace=new Trace("A");
 client=new Codex(spawnController(settings,paths,false),trace,60_000,()=>{});
 await client.initialize();
 await verifyExternalIsolation(client,settings,paths,"A",name);
 const start=await client.request("thread/start",{cwd:"/work",model:settings.model,allowProviderModelFallback:false,ephemeral:false,approvalPolicy:"never",sandbox:"read-only",environments:threadEnvironments});
 if(!start?.thread?.id||!bound(start.thread))throw Error("parent-binding");
 trace.thread=start.thread.id;
 const before=sha256(JSON.stringify(inventory(paths.work)));
 const fork=await client.request("thread/fork",{threadId:trace.thread,ephemeral:true,excludeTurns:true,cwd:"/work",model:settings.model,approvalPolicy:"never",sandbox:"read-only"});
 if(!fork?.thread?.id||fork.thread.id===trace.thread)throw Error("fork-identity");
 trace.thread=fork.thread.id;
 const current=await client.request("thread/read",{threadId:trace.thread,includeTurns:false});
 if(!bound(current?.thread)||!bound(fork.thread))throw Error("fork-worker-binding");
 if(before!==sha256(JSON.stringify(inventory(paths.work))))throw Error("fork-workspace-changed");
 supported=true;reason="empty-thread-fork-and-binding-verified";
}catch(e){reason=e instanceof Error&&/^(parent-binding|fork-identity|fork-worker-binding|fork-workspace-changed|rpc:[a-zA-Z/]+|timeout|server-closed)$/.test(e.message)?e.message:"fork-capability-unverified";}
finally{
 await client?.close();
 if(stage){await stopWorker(name);rmSync(stage,{recursive:true,force:true});}
}
console.log(JSON.stringify({inferenceStarted:false,supported,reason,scope:"Empty-thread transport and workspace binding only; no shared model history or cost measurement."},null,2));
process.exitCode=supported?0:1;
