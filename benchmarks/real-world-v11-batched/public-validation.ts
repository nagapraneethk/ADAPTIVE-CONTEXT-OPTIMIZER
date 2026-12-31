import {isDeepStrictEqual} from "node:util";
import type {Check} from "./public-cases";
// Every ordinary expectation remains exact. Only explicitly marked fixture
// alternatives are permitted, and only in the field where they are declared.
export const oneOf=(...values:unknown[])=>({$acoOneOf:values});
export function matchesExpected(actual:unknown,expected:unknown):boolean{
 if(expected&&typeof expected==="object"&&!Array.isArray(expected)&&
    Object.keys(expected).length===1&&Object.hasOwn(expected,"$acoOneOf")){
  const choices=(expected as {$acoOneOf:unknown[]}).$acoOneOf;
  return Array.isArray(choices)&&choices.length>0&&choices.some(choice=>isDeepStrictEqual(actual,choice));
 }
 if(Array.isArray(expected))return Array.isArray(actual)&&actual.length===expected.length&&expected.every((value,i)=>matchesExpected(actual[i],value));
 return isDeepStrictEqual(actual,expected);
}
export function observationMatches(check:Check,item:{value?:unknown;error?:true}|undefined){
 if(!item||item.error||!Object.hasOwn(item,"value"))return false;
 const value=check.op==="http"&&Array.isArray(item.value)&&Array.isArray(check.expected)?item.value.slice(0,check.expected.length):item.value;
 return matchesExpected(value,check.expected);
}
export function renderPublic(checks:Check[],actual:{value?:unknown;error?:true;detail?:string}[],compact:boolean){
 const lines:string[]=[];let passed=0;
 for(const [i,check] of checks.entries()){
  const result=actual[i]??{error:true};
  const success=observationMatches(check,result);
  if(success)passed++;
  if(!compact||!success)lines.push([success?"PASS":"FAIL",i+1,check.op,...(!success?[JSON.stringify({args:check.args,expected:check.expected,actual:result})]:[])].join(" "));
 }
 lines.push(passed+"/"+checks.length+" passed");
 return {text:lines.join("\n"),exitCode:passed===checks.length&&actual.length===checks.length?0:1};
}
