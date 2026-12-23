import { afterEach, beforeEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { budget, bytes, Store } from "../store";

let root: string;
let db: string;
let store: Store;
const task = "retry";
const state = { objective: "Fix retries", requirements: ["Preserve idempotency"], active: "test",
  phase: "implement", completed: ["reproduce"], pending: ["test"], modified: ["retry.ts"], validation: [], next: "Run test" };
const critical = {
  task, step: 12, category: "critical" as const, finding: "commitRetry resets the key",
  source: "retry.ts:1", files: ["retry.ts"], symbols: ["commitRetry"], verification: "verified" as const,
  importance: 10, subject: "retry-key",
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "context-optimizer-test-"));
  db = join(root, "store.sqlite");
  writeFileSync(join(root, "retry.ts"), "let retry = 0");
  store = new Store(root, db);
});
afterEach(() => { store.close(); rmSync(root, { recursive: true, force: true }); });

test("continuity through 200 operations, checkpoint CAS, compaction and task isolation", () => {
  store.remember(critical);
  store.checkpoint(task, state, 0);
  for (let step = 1; step <= 200; step++) {
    store.remember({ ...critical, category: "episodic", step, files: [], finding: `unrelated result ${step}` });
  }
  store.remember({ ...critical, task: "other", finding: "private subtask evidence" });
  expect(() => store.checkpoint(task, state, 0)).toThrow("revision conflict");
  expect(() => store.checkpoint(task, { ...state, requirements: [] }, 1)).toThrow("requirements changed");
  store.close();
  store = new Store(root, db);
  const packet = store.retrieve(task, "new session");
  expect(JSON.stringify(packet)).toContain(critical.finding);
  expect(JSON.stringify(packet)).not.toContain("private subtask evidence");
  expect(store.resume(task).state).toEqual(state);
  expect(budget({}, 22500, 200).continueInFreshSession).toBe(true);
});

test("retrieval distinguishes stale critical files, conflicting hypotheses and unavailable paths", () => {
  store.remember(critical);
  store.remember({ ...critical, finding: "commitRetry preserves the key", verification: "hypothesis", files: [] });
  const packet = store.retrieve(task, "commitRetry", 5000);
  expect(JSON.stringify(packet)).toContain('"conflict":true');
  expect(JSON.stringify(packet)).toContain('"verification":"hypothesis"');
  writeFileSync(join(root, "retry.ts"), "let retry = 1");
  expect(JSON.stringify(store.retrieve(task, "retry.ts"))).toContain('"freshness":"stale"');
  rmSync(join(root, "retry.ts"));
  expect(JSON.stringify(store.retrieve(task, "retry.ts"))).toContain('"freshness":"unavailable"');
  expect(store.retrieve(task, "retry.ts", 100).status).toBe("overflow");
  expect(bytes(store.retrieve(task, "retry.ts", 1500))).toBeLessThanOrEqual(1500);
});

test("retrieval falls back to its prior intact checkpoint and reports damaged critical records", () => {
  const { id } = store.remember(critical);
  store.checkpoint(task, state, 0);
  store.checkpoint(task, { ...state, next: "Recheck" }, 1);
  const edit = new Database(db);
  edit.run("UPDATE checkpoints SET body='bad' WHERE revision=2");
  edit.run("UPDATE records SET body='bad' WHERE id=?", [id]);
  edit.close();
  expect(store.resume(task)).toMatchObject({ revision: 1, latestRevision: 2, corrupt: [2] });
  expect(store.inspect(task).corrupt).toEqual([{ id, critical: true }]);
  expect(store.retrieve(task, "retry")).toMatchObject({ corrupt: [{ id, critical: true }] });
  expect(store.remember(critical).duplicate).toBe(false);
});

test("evidence preserves terminal failures and only offers reuse against declared unchanged inputs", () => {
  const log = "test fixture repeated\n".repeat(5000) + "FAIL: urgent terminal failure";
  expect(store.evidence(task, log).retained).toBe(false);
  const record = store.evidence(task, log, true);
  expect(record.excerpt.join(" ")).toContain("urgent terminal failure");
  expect(store.evidence(task, log, true).duplicate).toBe(true);
  expect(store.evidencePage(task, record.hash, log.length - 30).text).toContain("urgent terminal failure");
  expect(store.remember(critical).duplicate).toBe(false);
  expect(store.remember({ ...critical, step: 15 }).duplicate).toBe(true);
  const files = ["retry.ts"];
  store.receipt(task, "search retry", files, "fixture-v1", "line 1");
  expect(store.receipt(task, "search retry", files, "fixture-v1")).toMatchObject({ candidate: true, verificationRequired: true });
  expect(store.receipt(task, "search retry", files, "fixture-v1", undefined, true)).toMatchObject({ candidate: false });
  const first = store.source("retry.ts");
  const search = store.search("retry", files);
  expect(search).toMatchObject({ unchanged: false, total: 1 });
  expect(store.search("retry", files, search.hash).unchanged).toBe(true);
  expect(store.source("retry.ts", 1, 30, first.hash).unchanged).toBe(true);
  writeFileSync(join(root, "retry.ts"), "let retry = 1");
  expect(store.source("retry.ts", 1, 30, first.hash).unchanged).toBe(false);
  expect(store.search("retry", files, search.hash).unchanged).toBe(false);
  expect(store.receipt(task, "search retry", files, "fixture-v1")).toMatchObject({ candidate: false });
});

test("privacy refuses likely credentials, private paths and implicit deletion", () => {
  expect(() => store.evidence(task, "password=plausible", true)).toThrow("credential");
  expect(() => store.evidence(task, '{"password":"plausible"}', true)).toThrow("credential");
  writeFileSync(join(root, ".env"), "fixture");
  symlinkSync(join(root, ".env"), join(root, "alias.txt"));
  expect(() => store.source(".env")).toThrow("Unapproved");
  expect(() => store.source("alias.txt")).toThrow("symlink");
  store.remember(critical);
  store.checkpoint(task, state, 0);
  const evidence = store.evidence(task, "test passed", true);
  expect(() => store.erase(task, "other")).toThrow("confirm");
  store.erase(task, task);
  expect(store.inspect(task).records).toEqual([]);
  expect(store.resume(task).state).toBeNull();
  expect(() => store.evidencePage(task, evidence.hash)).toThrow("unavailable");
});
