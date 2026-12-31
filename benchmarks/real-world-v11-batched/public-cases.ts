import {longWorkloads} from "./workloads";
export type Check={op:string;args:unknown[];expected:unknown};
export const check=(op:string,expected:unknown,...args:unknown[]):Check=>({op,args,expected});
export const publicCases=Object.fromEntries(longWorkloads.map(w=>[w.id,w.stages.flatMap(s=>s.checks)]));
