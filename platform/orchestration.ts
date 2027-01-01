// Model-independent advisory controller. Never starts an agent or estimates provider tokens.
import {agents,type Agent} from './adapters';
export type ContextSignals={agent:Agent;stages?:number;operations?:number;contextTokens?:number;windowTokens?:number;boundary?:boolean;packetBytes?:number;rereadBytes?:number;criticalEvidenceMissing?:boolean};
export function advise(s:ContextSignals){
  if(!s||!agents.includes(s.agent))throw new Error('Unknown agent');
  for(const k of ['stages','operations','contextTokens','windowTokens','packetBytes','rereadBytes'] as const){const v=s[k];if(v!==undefined&&(!Number.isSafeInteger(v)||v<0))throw new Error(`Invalid ${k}`)}
  for(const k of ['boundary','criticalEvidenceMissing'] as const)if(s[k]!==undefined&&typeof s[k]!=='boolean')throw new Error(`Invalid ${k}`);
  if((s.contextTokens===undefined)!==(s.windowTokens===undefined)||s.windowTokens===0)throw new Error('Supply measured context and a positive window together, or omit both');
  const pressure=s.contextTokens!==undefined?s.contextTokens/s.windowTokens!:null;
  const active=Boolean(s.boundary||s.criticalEvidenceMissing||(pressure!==null&&pressure>=.65)||(s.operations??0)>=40||(s.stages??0)>=4);
  const reason=s.criticalEvidenceMissing?'critical-evidence':s.boundary?'native-boundary':pressure!==null&&pressure>=.65?'context-pressure':active?'long-task':'native-only';
  // Recall economics only apply to noncritical, nonboundary calls; unknown bytes are not assumed cheap.
  const recall=active&&(s.boundary===true||s.criticalEvidenceMissing===true||(s.packetBytes!==undefined&&s.rereadBytes!==undefined&&s.rereadBytes>=s.packetBytes+512));
  return {agent:s.agent,profile:active?'bounded-memory':'native-only',reason,observedContextPressure:pressure,recall:recall?'request-bounded-evidence':'defer',maxRecallBytes:2400,retainRaw:false,required:'Preserve native client compaction and permission policies; verify exact current sources and all task requirements. Critical overflow or corruption requires explicit recovery, not silent dropping.'};
}
if(import.meta.main){try{const text=await Bun.stdin.text();if(Buffer.byteLength(text)>16384)throw new Error('Signal input too large');console.log(JSON.stringify(advise(JSON.parse(text)),null,2))}catch(e){console.error(e instanceof Error?e.message:'Invalid signals');process.exitCode=1;}}
