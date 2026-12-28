import {test,expect} from "bun:test";
import {readEvidence,isPublicTest} from "../benchmarks/repository-evidence";
const completed=(command:string)=>({command,exitCode:0,status:"completed"});
test("separate and consolidated exact cat calls count, shell text and partial reads do not",()=>{
  expect(readEvidence([completed("cat core.ts service.ts public.test.ts")]).passed).toBe(true);
  expect(readEvidence([completed("/bin/zsh -lc 'cat ./core.ts'"),completed("cat service.ts"),completed("cat public.test.ts")]).passed).toBe(true);
  expect(readEvidence([completed("echo cat core.ts service.ts public.test.ts")]).passed).toBe(false);
  expect(readEvidence([completed("cat core.ts service.ts public.test.ts > /tmp/dummy")]).passed).toBe(false);
  expect(readEvidence([completed("cat core.ts"),completed("cat service.ts"),{...completed("cat public.test.ts"),exitCode:1}]).passed).toBe(false);
  expect(isPublicTest("/bin/bash -lc 'bun test public.test.ts'")).toBe(true);
  expect(isPublicTest("echo bun test public.test.ts")).toBe(false);
  expect(isPublicTest("bun test public.test.ts || true")).toBe(false);
});
