import { test, expect } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Readable } from "node:stream";
import { Store, bytes } from "../store";
import { usage, serve } from "../codex";
import { schemas, validate } from "../validation";
import { VERSION } from "../version";

const critical = { task: "task", step: 12, category: "critical" as const, finding: "Preserve the original key",
  source: "fixture:12", importance: 10, verification: "verified" as const };
const state = { objective: "Fix retries", requirements: ["Preserve key"], phase: "test", active: "test",
  completed: [], pending: [], modified: [], validation: [], next: "Run test" };
async function fixture(fn: (root: string, path: string, store: Store) => unknown) {
  const root = mkdtempSync(join(tmpdir(), "aco-reliability-"));
  const path = join(root, "db.sqlite");
  const store = new Store(root, path);
  try { await fn(root, path, store); }
  finally { try { store.close(); } finally { rmSync(root, { recursive: true, force: true }); } }
}

test("source identity binds range, file and revision; old content hashes never suppress an excerpt", async () => {
  await fixture((root, _, store) => {
    writeFileSync(join(root, "fixture.txt"), "one\ntwo\nthree\nfour");
    const first = store.source("fixture.txt", 1, 2);
    expect(first.unchanged).toBe(false);
    expect(store.source("fixture.txt", 1, 2, first.hash).unchanged).toBe(true);
    const second = store.source("fixture.txt", 3, 2, first.hash);
    expect(second.unchanged).toBe(false);
    expect(second).toMatchObject({ excerpt: [{ line: 3, text: "three" }, { line: 4, text: "four" }] });
    expect(second.fileHash).toBe(first.fileHash);
    expect(second.hash).not.toBe(first.hash);
    expect(store.source("fixture.txt", 1, 2, first.fileHash).unchanged).toBe(false);
    expect(store.source("fixture.txt", 1, 3, first.hash).unchanged).toBe(false);
    writeFileSync(join(root, "fixture.txt"), "changed");
    expect(store.source("fixture.txt", 1, 2, first.hash).unchanged).toBe(false);
  });
});

test("successful packets respect exact UTF-8 budgets; tiny-budget overflow has explicit metadata", async () => {
  await fixture((_, __, store) => {
    store.remember(critical);
    for (let i = 0; i < 40; i++) store.remember({ ...critical, category: "episodic",
      finding: `fixture ${i} नमस्ते 中文 😀`, step: i, importance: 1 });
    const overflow = store.retrieve("task", "fixture", 0);
    expect(overflow).toMatchObject({ status: "overflow", budgetBytes: 0, criticalCount: 1 });
    expect(overflow.requiredBytes).toBeGreaterThan(0);
    for (let i = 0; i <= 6000; i += 23) {
      const result = store.retrieve("task", "fixture", i);
      if (result.status === "ok") {
        expect(bytes(result)).toBeLessThanOrEqual(i);
        expect(result.critical).toHaveLength(1);
      } else expect(result.requiredBytes).toBeGreaterThan(i);
    }
  });
});

test("critical resolution is explicit, scoped, reversible and durable", async () => {
  await fixture((root, path, store) => {
    const { id } = store.remember(critical);
    expect(() => store.transitionCritical("other", id, "resolved", "Confirmed complete", id)).toThrow("not found");
    expect(() => store.transitionCritical("task", id, "resolved", "Confirmed complete", "wrong")).toThrow("confirmation");
    store.transitionCritical("task", id, "resolved", "Confirmed complete", id);
    expect(store.retrieve("task", "").critical).toHaveLength(0);
    expect(store.inspect("task").records[0].id).toBe(id);
    expect(store.remember(critical)).toMatchObject({ id, duplicate: true, resolved: true });
    const reopened = new Store(root, path);
    try {
      expect(reopened.criticalHistory("task")).toMatchObject([{ state: "resolved" }]);
      reopened.transitionCritical("task", id, "active", "Required again", id);
      expect(reopened.retrieve("task", "").critical).toHaveLength(1);
      expect(reopened.criticalHistory("task").map(x => x.state)).toEqual(["resolved", "active"]);
      reopened.erase("task", "task");
      expect(reopened.criticalHistory("task")).toEqual([]);
    } finally { reopened.close(); }
  });
});

test("damaged lifecycle history never silently suppresses critical evidence", async () => {
  await fixture((_, path, store) => {
    const { id } = store.remember(critical);
    store.transitionCritical("task", id, "resolved", "Verified resolution", id);
    const db = new Database(path);
    try { db.run("UPDATE critical_events SET body='damaged'"); } finally { db.close(); }
    expect(store.retrieve("task", "").critical).toHaveLength(1);
    expect(store.criticalHistory("task")).toMatchObject([{ corrupt: true, state: "active" }]);
    expect(() => store.transitionCritical("task", id, "resolved", "Confirmed", id)).toThrow("requires repair");
  });
});

test("schema v1 migrates without losing findings, checkpoint, evidence or receipts", async () => {
  await fixture((root, path, store) => {
    writeFileSync(join(root,"a.ts"), "fixture");
    const { id } = store.remember(critical);
    store.checkpoint("task", state, 0);
    const evidence = store.evidence("task", "fixture text", true);
    store.receipt("task", "inspect fixture", ["a.ts"], "test", "fixture result");
    // The schema changes are additive; remove the empty journal and performance indexes for the v1 layout.
    const db = new Database(path);
    db.exec("DROP TABLE critical_events; DROP INDEX records_task_order; DROP INDEX records_shared; PRAGMA user_version=1;");
    db.close();
    const migrated = new Store(root, path);
    try {
      expect(migrated.inspect("task").records[0].id).toBe(id);
      expect(migrated.resume("task").state).toEqual(state);
      expect(migrated.evidencePage("task", evidence.hash).text).toBe("fixture text");
      expect(migrated.receipt("task", "inspect fixture", ["a.ts"], "test")).toMatchObject({ candidate: true, result: "fixture result" });
      expect(migrated.criticalHistory("task")).toEqual([]);
      const verify = new Database(path);
      try { expect(verify.query("PRAGMA user_version").values()[0][0]).toBe(2); }
      finally { verify.close(); }
    } finally { migrated.close(); }
  });
});

test("foreign workspace and future schema are refused without upgrading", async () => {
  await fixture((root, path) => {
    const db = new Database(path);
    db.exec("DROP TABLE critical_events; DROP INDEX records_task_order; DROP INDEX records_shared; PRAGMA user_version=1;");
    const other = mkdtempSync(join(tmpdir(), "aco-other-"));
    try {
      expect(() => new Store(other, path)).toThrow("different workspace");
      expect(db.query("PRAGMA user_version").values()[0][0]).toBe(1);
      expect(db.query("SELECT name FROM sqlite_master WHERE name IN ('records_task_order','records_shared')").values()).toEqual([]);
      db.exec("PRAGMA user_version=99");
      expect(() => new Store(root, path)).toThrow("Unsupported database version");
      expect(db.query("PRAGMA user_version").values()[0][0]).toBe(99);
    } finally { db.close(); rmSync(other, { recursive: true, force: true }); }
  });
});

const trace = (...events: object[]) => Readable.from(events.map(event => JSON.stringify(event) + "\n"));
const started = { type: "turn.started" };
const done = { type: "turn.completed", usage: { input_tokens: 10, output_tokens: 2 } };
test("truncated traces cannot claim completion after a previous completed turn", async () => {
  expect(await usage(trace(started, done, started))).toMatchObject({ pendingTurns: 1, complete: false, inputTokens: 10 });
  expect(await usage(trace(started, done, started, done))).toMatchObject({ pendingTurns: 0, complete: true, inputTokens: 20 });
  expect(await usage(trace(started, done, done))).toMatchObject({ unmatchedCompletions: 1, complete: false });
  expect(await usage(trace(done))).toMatchObject({ complete: true }); // Backward-compatible completion-only exports.
});

test("shared validation enforces required fields, supported types and unknown fields", () => {
  expect(() => validate(schemas.retrieve, { task: "task", query: "", limit: 1 })).not.toThrow();
  expect(() => validate(schemas.retrieve, { task: "task", query: "" , limit: "1" })).toThrow();
  expect(() => validate(schemas.retrieve, { task: "task", extra: true })).toThrow();
  expect(() => validate(schemas.checkpoint, { task: "task", revision: 0, state: { objective: "x" } })).toThrow();
  expect(() => validate(schemas.remember, { ...critical, outstanding: "yes" })).toThrow();
});

test("MCP rejects bad inputs and returns typed errors while preserving the wire contract", async () => {
  await fixture(async (_, __, store) => {
    const replies: any[] = [];
    await serve(store, trace(
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "retrieve", arguments: { task: "task", query: "", limit: "bad" } } },
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "retrieve", arguments: { task: "task", query: "" } } },
    ), result => replies.push(result));
    expect(replies[0].result.serverInfo.version).toBe(VERSION);
    expect(replies[1].result.isError).toBe(true);
    expect(JSON.parse(replies[1].result.content[0].text).code).toBe("INVALID_INPUT");
    expect(JSON.parse(replies[2].result.content[0].text).status).toBe("ok");
  });
});
