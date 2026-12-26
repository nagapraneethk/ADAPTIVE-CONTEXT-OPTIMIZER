import { test, expect } from "bun:test";
import { summarize, median, ratesFromEnvironment, compare } from "../benchmarks/metrics";
import { buildFixture, exactAnswer, expectedAnswers } from "../benchmarks/agent-fixture";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("cache-aware metrics retain outliers and reject invalid or incomplete usage", () => {
  const run = (inputTokens: number) => ({ strategy: "hybrid", measured: true, complete: true, passed: true, elapsedMs: 10,
    inputTokens, cachedTokens: 10, outputTokens: 5 });
  const [s] = summarize([run(100), run(100), run(30), {...run(100), complete: false}, {...run(1), cachedTokens: 2}], {input: 2, cached: 1, output: 4});
  expect(s.attempted).toBe(5);
  expect(s.measuredComplete).toBe(3);
  expect(s.input?.median).toBe(100);
  expect(s.input?.mean).toBeCloseTo(230/3);
  expect(s.unusualInputRuns).toEqual([3]);
  expect(s.uncached?.median).toBe(90);
  expect(s.estimatedCostUSD?.median).toBeCloseTo(.00021, 10);
  expect(median([1, 3])).toBe(2);
  expect(median([])).toBeNull();
  expect(ratesFromEnvironment({})).toBeNull();
  expect(() => ratesFromEnvironment({ ACO_INPUT_USD_PER_MTOK: "1" })).toThrow();
});
test("agent fixture actually executes the independent check and exact verifier rejects extra or incorrect fields", async () => {
  const root = mkdtempSync(join(tmpdir(), "aco-fixture-test-"));
  try {
    const dirs = buildFixture(root, "unit-ref");
    const expected = expectedAnswers("unit-ref");
    const child = Bun.spawn([process.execPath, "check.ts"], {cwd: dirs[1], stdout: "pipe", stderr: "pipe"});
    const [output, exit] = await Promise.all([new Response(child.stdout).text(), child.exited]);
    expect(exit).toBe(0);
    expect(exactAnswer(output, expected[1])).toBe(true);
    expect(exactAnswer(JSON.stringify({...expected[1], extra: true}), expected[1])).toBe(false);
    expect(exactAnswer(JSON.stringify({...expected[1], actual: "wrong"}), expected[1])).toBe(false);
    expect(exactAnswer("not json", expected[1])).toBe(false);
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test("comparison needs complete equal cohorts and detects median regressions", () => {
  const run = (strategy: string, inputTokens: number) => ({strategy, inputTokens, cachedTokens: 0, outputTokens: 10,
    elapsedMs: 10, measured: true, complete: true, passed: true});
  const before = run("old", 100), good = run("new", 99), bad = run("new", 120);
  expect(compare([before, good], "old", "new", null).evaluated).toBe(false);
  expect(compare([before, before, before, good, good, good], "old", "new", null).nonRegression).toBe(true);
  expect(compare([before, before, before, bad, bad, bad], "old", "new", null).nonRegression).toBe(false);
});
test("changed baseline source is refused before importing it", async () => {
  const { verifyBaseline } = await import("../benchmarks/baseline-source");
  const root = mkdtempSync(join(tmpdir(), "aco-invalid-baseline-"));
  try {
    buildFixture(root, "unit-ref");
    expect(() => verifyBaseline(root)).toThrow();
  } finally { rmSync(root, {recursive:true,force:true}); }
});

test("coding fixtures reject broken source and modified tests, then independently grade each approved repair", async () => {
  const { codingFixtures, prepareCodingFixture, gradeCodingFixture, applyReferenceFix, codingReportMatches,
    completed, unchangedFixture } = await import("../benchmarks/coding-fixture");
  const { writeFileSync, readFileSync } = await import("node:fs");
  const root=mkdtempSync(join(tmpdir(),"aco-coding-grader-"));
  try {
    for(const f of codingFixtures){
      const project=join(root,f.name),grade=join(root,f.name+"-grade");
      prepareCodingFixture(project,f);
      expect(unchangedFixture(project,f)).toBe(true);
      expect((await gradeCodingFixture(project,f,grade)).passed).toBe(false);
      applyReferenceFix(project,f);
      expect(unchangedFixture(project,f)).toBe(false);
      const result=await gradeCodingFixture(project,f,grade);
      expect(result.passed).toBe(true);
      expect(result.cases).toBe(f.publicCases.length+f.privateCases.length);
      expect(codingReportMatches(JSON.stringify(completed(f)),completed(f))).toBe(true);
      expect(codingReportMatches(String.fromCharCode(96).repeat(3)+"json\n"+JSON.stringify(completed(f))+"\n"+String.fromCharCode(96).repeat(3),completed(f))).toBe(true);
      expect(codingReportMatches(JSON.stringify({...completed(f),extra:true}),completed(f))).toBe(false);
      const testPath=join(project,"logic.test.ts"), original=readFileSync(testPath,"utf8");
      writeFileSync(testPath,"// removed checks\n");
      expect((await gradeCodingFixture(project,f,grade)).passed).toBe(false);
      writeFileSync(testPath,original);
      writeFileSync(join(project,"logic.ts"),"throw new Error('must not execute');\n");
      expect((await gradeCodingFixture(project,f,grade)).passed).toBe(false);
    }
  } finally {rmSync(root,{recursive:true,force:true});}
});

test("v0.2 baseline verifier rejects incomplete or modified dependencies", async () => {
  const { verifyV02 }=await import("../benchmarks/baseline-source");
  const root=mkdtempSync(join(tmpdir(),"aco-v02-invalid-"));
  try {
    buildFixture(root,"unit-ref");
    expect(()=>verifyV02(root)).toThrow();
  } finally {rmSync(root,{recursive:true,force:true});}
});
