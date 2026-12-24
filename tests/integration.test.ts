import { expect, test } from "bun:test";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { Readable } from "node:stream";
import { benchmark, strategies, verifyAnswer } from "../benchmark";
import { usage } from "../codex";

test("standalone CLI starts MCP and builds a protected packet across processes", async () => {
  const root = mkdtempSync(join(tmpdir(), "optimizer-mcp-test-"));
  const run = async (command: string, input: string) => {
    const child = Bun.spawn(["bun", join(import.meta.dir, "../cli.ts"), ...command.split(" ")], {
      stdin: new Blob([input]), stdout: "pipe", stderr: "inherit",
      env: { ...process.env, CONTEXT_OPTIMIZER_ROOT: root, CONTEXT_OPTIMIZER_DB: join(root, "memory.sqlite") },
    });
    const [stdout, exit] = await Promise.all([new Response(child.stdout).text(), child.exited]);
    expect(exit).toBe(0);
    return stdout.trim().split("\n").map((line) => JSON.parse(line));
  };
  try {
    const requests = [
      { id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } },
      { method: "notifications/initialized" },
      { id: 2, method: "tools/list" },
      { id: 3, method: "tools/call", params: { name: "remember", arguments: {
        task: "retry", category: "critical", step: 12, finding: "Preserve the key", source: "fixture",
        importance: 9, verification: "observed",
      } } },
    ].map((request) => JSON.stringify({ jsonrpc: "2.0", ...request })).join("\n");
    const [handshake, toolList, written] = await run("mcp", requests);
    expect(handshake.result.protocolVersion).toBe("2025-03-26");
    expect(toolList.result.tools.map((tool: { name: string }) => tool.name)).toContain("checkpoint");
    const readOnly = toolList.result.tools
      .filter((tool: { annotations: { readOnlyHint: boolean } }) => tool.annotations.readOnlyHint)
      .map((tool: { name: string }) => tool.name);
    expect(readOnly).toEqual(["retrieve", "evidence_page"]);
    expect(written.result.isError).toBeUndefined();
    const [packet] = await run("retrieve", JSON.stringify({ task: "retry", query: "other" }));
    expect(packet.critical[0].finding).toBe("Preserve the key");
    const [large] = await run("capture retry --retain", "trace\n".repeat(60000) + "final failure");
    expect(large).toMatchObject({ retained: false, retentionLimitExceeded: true });
    expect(large.excerpt).toContain("final failure");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("usage only counts reported Codex tokens and marks failed or incomplete traces", async () => {
  const trace = [
    { type: "item.completed", item: { type: "command_execution" } },
    { type: "turn.completed", usage: { input_tokens: 90, cached_input_tokens: 30, output_tokens: 20 } },
    { type: "turn.completed" },
    { type: "error" },
  ];
  expect(await usage(Readable.from(trace.map((item) => JSON.stringify(item) + "\n")))).toMatchObject({
    measured: true, complete: false, inputTokens: 90, cachedTokens: 30, outputTokens: 20, tools: 1, missingUsage: 1, failures: 1,
  });
  expect((await usage(Readable.from([]))).measured).toBe(false);
});

test("six replay strategies expose context overflow, working retention, cost and duplication", () => {
  const entries = Object.fromEntries(strategies.map((strategy) => [strategy, benchmark(strategy).report.simulation]));
  expect(entries.full.peakUtilization).toBeGreaterThan(1);
  expect(entries.sliding.retainedAt100).toBe(false);
  expect(entries.hybrid.taskCompleted).toBe(true);
  expect(entries.hybrid.toolCalls).toBe(90);
  expect(entries.hybrid.inputTokens).toBeLessThan(entries.selective.inputTokens);
  expect(verifyAnswer("ledger/retry.ts::commitRetry resets the idempotency key. Preserve the original key. bun test retry-timeout.test.ts")).toBe(true);
  expect(verifyAnswer("UNKNOWN")).toBe(false);
});
