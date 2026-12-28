// Deterministic local 100-step packet-byte comparison; not provider token usage.
import { Store, bytes, digest } from "../store";
import { adaptivePlan, expandPacket } from "../adaptive";
import { describe } from "./metrics";
const store=new Store(import.meta.dir,":memory:");
const plainMs:number[]=[],compactMs:number[]=[];
let legacyBytes=0,compactBytes=0,legacyWire=0,adaptiveWire=0,checks=0;
try{
  store.remember({task:"case",step:0,category:"critical",finding:"Preserve original receipt",source:"fixture",importance:10,verification:"verified"});
  for(let step=1;step<=100;step++){
    store.remember({task:"case",step,category:"episodic",finding:"ledger observation "+step,source:"fixture "+step,importance:5,verification:"observed"});
    const args={task:"case",query:"ledger receipt",windowTokens:32000,usedTokens:10000+step*80,reserveTokens:8000,maxBytes:6000};
    const runs:any[]=[];
    for(const compact of step%2?[false,true]:[true,false]){
      const start=performance.now(),result=adaptivePlan(store,{...args,compact});
      (compact?compactMs:plainMs).push(performance.now()-start);
      runs[Number(compact)]=result;
    }
    const [plain,compact]=runs;
    if(JSON.stringify(expandPacket(compact.packet))!==JSON.stringify(plain.packet)||
      compact.packet.status!=="ok"||compact.packetBytes>compact.policy.packetBytes)throw new Error("Packet parity or bound failed");
    legacyBytes+=bytes(plain.packet);compactBytes+=bytes(compact.packet);
    legacyWire+=bytes(plain);adaptiveWire+=bytes(compact);checks++;
  }
  console.log(JSON.stringify({scope:"100-step deterministic local byte comparison, not model tokens",checks,
    legacyBytes,compactBytes,packetReductionPercent:100*(1-compactBytes/legacyBytes),legacyWire,adaptiveWire,
    wireReductionPercent:100*(1-adaptiveWire/legacyWire),plainMs:describe(plainMs),compactMs:describe(compactMs),passed:compactBytes<legacyBytes&&checks===100},null,2));
}finally{store.close();}
