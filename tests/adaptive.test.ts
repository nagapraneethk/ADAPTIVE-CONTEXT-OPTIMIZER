import { test, expect } from "bun:test";
import { Store, bytes } from "../store";
import { adaptiveBudget, adaptivePlan, expandPacket, extractEvidence } from "../adaptive";
const fields={task:"case",step:1,category:"episodic" as const,source:"fixture",importance:5,verification:"observed" as const};
test("adaptive budget distinguishes estimated tokens from exact packet byte constraints",()=>{
  expect(adaptiveBudget({windowTokens:10000,usedTokens:8000,reserveTokens:1000,maxBytes:5000}).packetBytes).toBe(2000);
  expect(adaptiveBudget({windowTokens:10000,usedTokens:11000,reserveTokens:1000}).packetBytes).toBe(0);
  expect(()=>adaptiveBudget({windowTokens:0,usedTokens:0,reserveTokens:0})).toThrow();
});
test("compact packet preserves full evidence and dependencies stay scoped",()=>{
  const store=new Store(import.meta.dir,":memory:");
  try {
    store.remember({...fields,category:"critical",finding:"pin requirement"});
    store.remember({...fields,finding:"ledger",dependsOn:["inventory"]});
    store.remember({...fields,finding:"inventory validation"});
    store.remember({...fields,task:"other",finding:"inventory private"});
    for(let i=0;i<15;i++)store.remember({...fields,finding:"ledger observation "+i});
    const args={task:"case",query:"ledger",windowTokens:10000,usedTokens:1000,reserveTokens:1000,maxBytes:6000,dependencyDepth:1};
    const result=adaptivePlan(store,args),plain=adaptivePlan(store,{...args,compact:false});
    expect(result.dependencyTerms).toBe(1);
    expect(expandPacket(result.packet)).toEqual(plain.packet);
    expect(result.savedBytes).toBeGreaterThan(0);
    const altered=adaptivePlan(store,args).packet as any;
    if(altered.format==="aco.packet.v1"){altered.columns[0]="tampered";expect(()=>expandPacket(altered)).toThrow();expect(expandPacket(adaptivePlan(store,args).packet)).toEqual(plain.packet);}
    expect(result.packetBytes).toBeLessThanOrEqual(6000);
    expect(expandPacket(result.packet).memories!.map(r=>r.finding)).toContain("inventory validation");
    expect(expandPacket(result.packet).memories!.map(r=>r.finding)).not.toContain("inventory private");
    const overflow=adaptivePlan(store,{...args,usedTokens:10000});
    expect(overflow.packet.status).toBe("overflow");
    expect(overflow.packet.criticalCount).toBe(1);
  }finally{store.close();}
});
test("specialized extraction keeps failure line references, bounds bytes, and does not implicitly retain",()=>{
  const store=new Store(import.meta.dir,":memory:");
  try{
    const text="pass 1\n"+"normal\n".repeat(100)+"error: failure detail\nwarning: review\n";
    const result=extractEvidence(store,{task:"case",text,kind:"test",limit:500});
    expect(bytes(result)).toBeLessThanOrEqual(500);
    expect(result.excerpts!.some(r=>r.kind==="failure"&&r.line===102)).toBe(true);
    expect(result.retained).toBe(false);
    expect(()=>store.evidencePage("case",result.hash)).toThrow();
    expect(extractEvidence(store,{task:"case",text,kind:"test",limit:1}).status).toBe("overflow");
  }finally{store.close();}
});
