import { expect,test } from "bun:test";
import { packetAnswerDiagnostics as check } from "../benchmarks/packet-answer";
const expected={reference:"violet-742",ruleId:"keep-original-319"};
test("packet answer diagnostics distinguish formatting, missing fields and wrong identifiers",()=>{
  expect(check(JSON.stringify(expected),expected).passed).toBe(true);
  expect(check("not JSON",expected).jsonObject).toBe(false);
  expect(check(JSON.stringify({...expected,extra:"x"}),expected).exactKeys).toBe(false);
  const wrong=check(JSON.stringify({...expected,ruleId:"wrong"}),expected);
  expect(wrong.fields.reference).toBe(true);
  expect(wrong.fields.ruleId).toBe(false);
  expect(wrong.passed).toBe(false);
  expect("answer" in wrong).toBe(false);
});
