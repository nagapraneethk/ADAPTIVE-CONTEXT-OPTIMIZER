import {startupTools,parseCapabilities,startupGuidance,type Capabilities} from "../../v1.2/bootstrap";
import {snapshot} from "./workspace";
import {capture,pathEnv} from "./container";
import type {Task} from "./tasks";
export async function workerCapabilities(name:string):Promise<Capabilities>{
 const command='for t in '+startupTools.join(" ")+'; do if command -v "$t" >/dev/null 2>&1; then printf "%s=1\\n" "$t"; else printf "%s=0\\n" "$t"; fi; done';
 const result=await capture(["docker","exec","--env","PATH="+pathEnv,name,"/bin/sh","-c",command],10_000);
 if(result.status!==0)throw Error("isolation:startup-tools");
 try{return parseCapabilities(result.text)}catch{throw Error("isolation:startup-tools")}
}
export const bootstrapFor=(task:Task,capabilities:Capabilities)=>startupGuidance(Object.keys(snapshot(task.source).files),capabilities);
