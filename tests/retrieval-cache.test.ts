import { test, expect } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Store, digest } from "../store";

const finding = { task: "cache", step: 1, category: "episodic" as const, finding: "original ledger evidence",
  source: "fixture", importance: 5, verification: "observed" as const };
test("warm retrieval observes external mutation, corruption, deletion and source freshness", () => {
  const root = mkdtempSync(join(tmpdir(), "aco-cache-"));
  const path = join(root, "data.sqlite");
  const store = new Store(root, path), peer = new Store(root, path);
  const db = new Database(path);
  try {
    writeFileSync(join(root, "fixture.ts"), "before");
    const { id } = store.remember({...finding, files:["fixture.ts"], symbols:["ledger"], category:"critical"});
    const warm = store.retrieve("cache", "ledger");
    expect(store.retrieve("cache", "ledger")).toEqual(warm);
    // Public results must not expose references to cached arrays.
    warm.critical![0].files!.push("tamper");
    warm.critical![0].symbols!.push("tamper");
    expect(store.retrieve("cache", "ledger").critical![0].files).toEqual(["fixture.ts"]);
    expect(store.retrieve("cache", "ledger").critical![0].symbols).toEqual(["ledger"]);
    writeFileSync(join(root, "fixture.ts"), "after");
    expect(store.retrieve("cache", "ledger").critical![0].freshness).toBe("stale");
    peer.transitionCritical("cache", id, "resolved", "Reviewed", id);
    expect(store.retrieve("cache", "ledger").critical).toHaveLength(0);
    peer.transitionCritical("cache", id, "active", "Required", id);
    expect(store.retrieve("cache", "ledger").critical).toHaveLength(1);
    peer.remember({...finding, finding:"new ledger evidence", step:2});
    expect(store.retrieve("cache", "ledger").memories!.map(r => r.finding)).toContain("new ledger evidence");
    const row = db.query<{body:string},[string]>("SELECT body FROM records WHERE id=?").get(id)!;
    db.run("UPDATE records SET body='damaged' WHERE id=?", [id]);
    expect(store.retrieve("cache", "ledger")).toMatchObject({critical:[], corrupt:[{id,critical:true}]});
    // Repair with a changed, correctly checksummed body must be reflected on the next read.
    const repaired = JSON.stringify({...JSON.parse(row.body), finding:"repaired ledger evidence"});
    db.run("UPDATE records SET body=?,checksum=? WHERE id=?", [repaired,digest(repaired),id]);
    expect(store.retrieve("cache", "ledger").critical![0].finding).toBe("repaired ledger evidence");
    peer.erase("cache","cache");
    expect(store.retrieve("cache","ledger")).toMatchObject({critical:[],memories:[],corrupt:[]});
  } finally { db.close(); peer.close(); store.close(); rmSync(root,{recursive:true,force:true}); }
});

test("filtered ranking preserves recency, exact matching, cross-task semantic scope and conflicts", () => {
  const store = new Store(import.meta.dir, ":memory:");
  try {
    store.remember({...finding, finding:"ledger first",subject:"choice"});
    store.remember({...finding, finding:"unrelated competing claim",subject:"choice"});
    store.remember({...finding, finding:"ledger newer"});
    store.remember({...finding, task:"other", finding:"ledger private"});
    store.remember({...finding, task:"other", category:"semantic", finding:"ledger shared"});
    store.remember({...finding, finding:"no lexical match",symbols:["special"],outstanding:true});
    const first = store.retrieve("cache","ledger");
    expect(first.memories!.map(r=>r.finding)).not.toContain("ledger private");
    expect(first.memories!.map(r=>r.finding)).toContain("ledger shared");
    expect(first.memories!.map(r=>r.finding)).toContain("no lexical match");
    expect(first.memories!.find(r=>r.finding==="ledger first")?.conflict).toBe(true);
    expect(first.memories!.findIndex(r=>r.finding==="ledger newer")).toBeLessThan(first.memories!.findIndex(r=>r.finding==="ledger first"));
    expect(store.retrieve("cache","ledger")).toEqual(first);
    expect(store.retrieve("other","ledger").memories!.map(r=>r.finding)).toContain("ledger private");
    expect(store.retrieve("cache","ledger")).toEqual(first);
    // Direct inspection is independent: mutating its return does not alter cached retrieval.
    store.inspect("cache").records[0].finding = "modified outside store";
    expect(store.retrieve("cache","ledger")).toEqual(first);
    store.erase("cache","cache");
    expect(store.retrieve("cache","ledger").memories!.map(r=>r.finding)).toEqual(["ledger shared"]);
  } finally { store.close(); }
});
