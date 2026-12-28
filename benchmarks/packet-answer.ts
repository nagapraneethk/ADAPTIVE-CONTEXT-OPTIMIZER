// Synthetic benchmark only. Retain diagnostics, not arbitrary model output.
import { codingReportMatches } from "./coding-fixture";
import { sha256 } from "./live-runner";
export function packetAnswerDiagnostics(answer:string, expected:Record<string,string>){
  const trimmed=answer.trim();
  let parsed:unknown;
  try{parsed=JSON.parse(trimmed.replace(/^\x60\x60\x60(?:json)?\s*\n([\s\S]*?)\n\x60\x60\x60$/i,"$1"));}catch{}
  const object=parsed!==null&&typeof parsed==="object"&&!Array.isArray(parsed)?parsed as Record<string,unknown>:null;
  const fields=Object.fromEntries(Object.keys(expected).map(k=>[k,object?.[k]===expected[k]]));
  return {answerBytes:Buffer.byteLength(answer),answerSha256:sha256(answer),jsonObject:!!object,
    exactKeys:!!object&&Object.keys(object).sort().join(",")===Object.keys(expected).sort().join(","),
    fields,passed:codingReportMatches(answer,expected)};
}
