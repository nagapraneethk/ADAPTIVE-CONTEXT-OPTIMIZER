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

test("large streamed scope preserves ranking, corruption reporting and shared semantic order", () => {
  const root = mkdtempSync(join(tmpdir(), "aco-stream-"));
  const path = join(root, "data.sqlite");
  const store = new Store(root, path), db = new Database(path);
  try {
    const original = store.remember({...finding, finding:"old ledger", subject:"decision"});
    const seed = store.inspect("cache").records[0];
    const insert = db.query("INSERT INTO records VALUES (?,?,?,?,?,?)");
    db.transaction(() => {
      for (let i=0; i<20001; i++) {
        const id = "fixture-" + i;
        const item = {...seed, id, finding:"background " + i, subject:"", step:i};
        const body = JSON.stringify(item);
        insert.run(id, item.task, item.category, body, digest(body), item.contentHash);
      }
    })();
    store.remember({...finding, task:"other", category:"semantic", finding:"ledger shared"});
    store.remember({...finding, finding:"unrelated competing decision", subject:"decision"});
    const recent = store.remember({...finding, finding:"new ledger"});
    db.run("UPDATE records SET body='damaged' WHERE id='fixture-10000'");
    const result = store.retrieve("cache", "ledger");
    expect(result.memories!.map(r=>r.finding)).toEqual(["new ledger","ledger shared","old ledger"]);
    expect(result.memories!.find(r=>r.id===original.id)?.conflict).toBe(true);
    expect(result.corrupt).toEqual([{id:"fixture-10000",critical:false}]);
    expect(store.retrieve("cache", "ledger")).toEqual(result);
    store.remember({...finding, finding:"cat 中文 𐐀"});
    store.remember({...finding, finding:"bobcat cat_1 中文字 𐐀𐐨"});
    expect(store.retrieve("cache", "cat").memories!.map(r=>r.finding)).toEqual(["cat 中文 𐐀"]);
    expect(store.retrieve("cache", "中文").memories!.map(r=>r.finding)).toEqual(["cat 中文 𐐀"]);
    expect(store.retrieve("cache", "𐐨").memories!.map(r=>r.finding)).toEqual(["cat 中文 𐐀"]);
    expect(store.retrieve("cache", "cat 中文 𐐨 foo bar").memories!.map(r=>r.finding)).toEqual(["cat 中文 𐐀"]);
    db.run("DELETE FROM records WHERE id LIKE 'fixture-%'");
    expect(store.retrieve("cache","ledger").memories![0].id).toBe(recent.id);
    expect(store.retrieve("cache","ledger").corrupt).toEqual([]);
  } finally { db.close(); store.close(); rmSync(root,{recursive:true,force:true}); }
});

test("additive scope indexes install on an existing v2 database without changing schema version", () => {
  const root=mkdtempSync(join(tmpdir(),"aco-index-"));
  const path=join(root,"data.sqlite");
  try {
    const original=new Store(root,path);
    original.remember(finding);
    const packet=original.retrieve("cache","ledger");
    original.close();
    const db=new Database(path);
    try {
      db.exec("DROP INDEX records_task_order; DROP INDEX records_shared");
    } finally { db.close(); }
    const reopened=new Store(root,path);
    try { expect(reopened.retrieve("cache","ledger")).toEqual(packet); }
    finally { reopened.close(); }
    const verify=new Database(path);
    try {
      expect(verify.query("PRAGMA user_version").values()[0][0]).toBe(2);
      expect(verify.query("SELECT name FROM sqlite_master WHERE type='index' AND name IN ('records_task_order','records_shared') ORDER BY name").values())
        .toEqual([["records_shared"],["records_task_order"]]);
    } finally { verify.close(); }
  } finally { rmSync(root,{recursive:true,force:true}); }
});
