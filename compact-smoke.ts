import { randomUUID, createHash } from "node:crypto";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

type Message = { id?: number; method?: string; params?: any; result?: any; error?: unknown };
const [model, entry = fileURLToPath(new URL("./cli.ts", import.meta.url))] = process.argv.slice(2);
if (!model || !/^[\w.-]+$/.test(model)) {
  console.error("Usage: bun compact-smoke.ts <pinned-model>");
  process.exit(2);
}
const cwd = mkdtempSync(join(tmpdir(), "optimizer-compaction-"));
const db = join(cwd, "fixture.sqlite");
const task = "compaction-fixture";
const reference = randomUUID();
const fixtureReferences = /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi;
const cli = resolve(entry);
const result = { model, candidateStoreSha256: createHash("sha256").update(readFileSync(join(dirname(cli), "store.ts"))).digest("hex"),
  cliSha256: createHash("sha256").update(readFileSync(cli)).digest("hex"), completedBefore: false, observedCompaction: false, completedAfter: false, usedMcp: false,
  exactEvidence: false, unexpectedToolCalls: 0 };

async function seed() {
  const encoded = JSON.stringify({ task, step: 12, category: "critical", source: "fixture:12",
    finding: `The accepted fixture reference is ${reference}.`, importance: 10, verification: "verified" });
  const child = Bun.spawn([process.execPath, cli, "remember"], { cwd, stdin: new Blob([encoded]),
    env: { ...process.env, CONTEXT_OPTIMIZER_ROOT: cwd, CONTEXT_OPTIMIZER_DB: db },
    stdout: "ignore", stderr: "ignore" });
  if (await child.exited !== 0) throw new Error("Could not seed fixture");
}

async function verify() {
  await seed();
  const child = Bun.spawn(["codex", "app-server", "--stdio",
    "-c", `mcp_servers.adaptive_context.cwd=${JSON.stringify(cwd)}`,
    "-c", `mcp_servers.adaptive_context.command=${JSON.stringify(process.execPath)}`,
    "-c", `mcp_servers.adaptive_context.args=${JSON.stringify([cli, "mcp"])}`,
    "-c", `mcp_servers.adaptive_context.env.CONTEXT_OPTIMIZER_ROOT=${JSON.stringify(cwd)}`,
    "-c", `mcp_servers.adaptive_context.env.CONTEXT_OPTIMIZER_DB=${JSON.stringify(db)}`,
  ], { cwd, stdin: "pipe", stdout: "pipe", stderr: "ignore" });
  const timer = setTimeout(() => child.kill(), 180000);
  try {
    const reader = child.stdout.pipeThrough(new TextDecoderStream()).getReader();
    let pending = "";
    let threadId = "";
    let sawCompaction = false;
    const send = (message: Message) => {
      child.stdin.write(JSON.stringify(message) + "\n");
      child.stdin.flush();
    };
    async function until(accept: (message: Message) => boolean): Promise<Message> {
      while (true) {
        const newline = pending.indexOf("\n");
        if (newline < 0) {
          const next = await reader.read();
          if (next.done) throw new Error("App server stopped before the expected event");
          pending += next.value;
          if (pending.length > 4_000_000) throw new Error("App server event exceeded the smoke-test limit");
          continue;
        }
        const line = pending.slice(0, newline).trim();
        pending = pending.slice(newline + 1);
        if (!line) continue;
        const message = JSON.parse(line) as Message;
        if (message.method === "mcpServer/startupStatus/updated" && message.params?.name === "adaptive_context") {
          console.error(`Optimizer MCP startup: ${message.params?.status}`);
        }
        if (message.params?.threadId === threadId && (message.method === "thread/compacted"
            || (message.method === "item/completed" && message.params?.item?.type === "contextCompaction"))) {
          sawCompaction = true;
        }
        if (message.id !== undefined && message.method) throw new Error("Unexpected app-server request; no approvals are granted");
        if (message.error || message.method === "error") {
          const diagnostic = String(message.params?.error?.message ?? "");
          const category = /credit|quota|rate.limit/i.test(diagnostic) ? "usage limit"
            : /timeout/i.test(diagnostic) ? "timeout" : "unclassified";
          throw new Error(`App server reported ${category} failure at event ${message.method ?? message.id}`);
        }
        if (accept(message)) return message;
      }
    }
    const request = (id: number, method: string, params: object) => {
      send({ id, method, params });
      return until((message) => message.id === id);
    };
    await request(1, "initialize", { clientInfo: { name: "adaptive_context_smoke", version: "0.1.0" } });
    send({ method: "initialized", params: {} });
    const opened = await request(2, "thread/start", { model, cwd, ephemeral: true, sandbox: "read-only", approvalPolicy: "never" });
    threadId = opened.result?.thread?.id;
    if (!threadId) throw new Error("App server did not return a thread ID");
    const turn = async (id: number, text: string, observe: (event: Message) => void, outputSchema?: object) => {
      const started = await request(id, "turn/start", { threadId, input: [{ type: "text", text }], effort: "low", outputSchema });
      const finished = await until((event) => {
        observe(event);
        return event.method === "turn/completed" && event.params?.threadId === threadId
          && event.params.turn?.id === started.result?.turn?.id;
      });
      return finished.params?.turn?.status === "completed";
    };
    result.completedBefore = await turn(3, "Synthetic continuity test. Reply READY without calling tools.", () => {});
    if (!result.completedBefore) throw new Error("Initial turn did not complete");
    await request(4, "thread/compact/start", { threadId });
    const compacted = await until((event) => event.method === "turn/completed" && event.params?.threadId === threadId);
    const items = compacted.params?.turn?.items ?? [];
    result.observedCompaction = compacted.params?.turn?.status === "completed"
      && (items.some((item: any) => item.type === "contextCompaction") || sawCompaction);
    if (!result.observedCompaction) throw new Error("Compaction finished without an observed compaction event");

    result.completedAfter = await turn(5,
      `Call the adaptive_context retrieve tool with task '${task}' and query 'accepted fixture reference'. Return the UUID in the critical finding in the reference field. Use no other tools.`,
      (event) => {
        if (event.method !== "item/completed" || event.params?.threadId !== threadId) return;
        const item = event.params.item;
        if (item?.type === "mcpToolCall") {
          const message = String(item.error?.message ?? "");
          const reason = /approv|denied|permission/i.test(message) ? "permission"
            : /timeout/i.test(message) ? "timeout" : /invalid|schema/i.test(message) ? "invalid input" : "unclassified";
          console.error(`MCP tool event: ${item.server}/${item.tool} (${item.status}), result=${!!item.result}${item.error ? `, error=${reason}` : ""}`);
        }
        if (item?.type === "mcpToolCall" && item.server === "adaptive_context" && item.tool === "retrieve"
            && JSON.stringify(item.result ?? {}).includes(reference)) result.usedMcp = true;
        else if (item?.type === "agentMessage") {
          const references = new Set<string>(String(item.text ?? "").match(fixtureReferences) ?? []);
          result.exactEvidence = references.size === 1 && references.has(reference);
        }
        else if (["commandExecution", "webSearch", "fileChange", "mcpToolCall"].includes(item?.type)) result.unexpectedToolCalls++;
      }, { type: "object", properties: { reference: { type: "string" } }, required: ["reference"], additionalProperties: false });
  } finally {
    clearTimeout(timer);
    child.stdin.end();
    child.kill();
    await child.exited;
  }
}

try {
  await verify();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Compaction smoke failed");
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
const passed = result.completedBefore && result.observedCompaction && result.completedAfter
  && result.usedMcp && result.exactEvidence && result.unexpectedToolCalls === 0;
console.log(JSON.stringify({ ...result, passed }, null, 2));
if (!passed) process.exitCode = 1;
