import { Database } from "bun:sqlite";
import { hash, randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, realpathSync, mkdtempSync, chmodSync, linkSync, rmSync, fsyncSync } from "node:fs";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";

import { OptimizerError } from "./errors";
import { DATABASE_VERSION } from "./version";

export const digest = (data: string | Uint8Array) => hash("sha256", data, "hex");
export const bytes = (data: unknown) => Buffer.byteLength(JSON.stringify(data));
const safeText = (input: string, max = 4000) => {
  if (typeof input !== "string" || Buffer.byteLength(input) > max) throw new OptimizerError("INVALID_INPUT", "Invalid or oversized text");
  if (/-----BEGIN [^-]*PRIVATE KEY-----|\b(?:Bearer\s+\S+|(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-)[\w-]{8,})|\b(?:password|secret|api[_-]?key|token|authorization|cookie)["']?\s*[:=]\s*\S+|:\/\/[^\s/@]+:[^\s/@]+@/i.test(input)) {
    throw new OptimizerError("INVALID_INPUT", "Possible credential: input refused");
  }
  return input;
};
function identifier(value: string) {
  if (typeof value !== "string" || !/^[\w.-]{1,96}$/.test(value)) throw new OptimizerError("INVALID_INPUT", "Invalid identifier");
  return value;
}
function list(value: string[] = [], max = 64) {
  if (!Array.isArray(value) || value.length > max) throw new OptimizerError("INVALID_INPUT", "Invalid list");
  return [...new Set(value.map((entry) => safeText(entry, 500)))];
}
const categories = ["working", "episodic", "semantic", "critical"] as const;
type Category = typeof categories[number];
type Verification = "verified" | "hypothesis" | "observed";
export interface Finding {
  task: string; step: number; category: Category; finding: string; source: string;
  files?: string[]; symbols?: string[]; dependsOn?: string[];
  importance: number; verification: Verification; subject?: string; outstanding?: boolean;
}
interface Record extends Finding {
  id: string; timestamp: string; version: 1; contentHash: string;
  snapshot: [string, string][];
}
export interface TaskState {
  objective: string; requirements: string[]; phase: string; active: string; completed: string[];
  pending: string[]; modified: string[]; validation: string[]; next: string;
}
export interface Budget {
  window: number; instructions: number; generation: number; current: number; recent: number;
  pruneAt: number; compactAt: number; consolidateAt: number; continueAt: number; checkpointEvery: number;
}
export const defaults: Budget = {
  window: 32000, instructions: 5000, generation: 8000, current: 3000, recent: 2000,
  pruneAt: 0.65, compactAt: 0.75, consolidateAt: 0.8, continueAt: 0.9, checkpointEvery: 10,
};
export const defaultBudget = 6000;
const MAX_FILE = 16 * 1024 * 1024;
const MAX_EVIDENCE = 256 * 1024;
const tokens = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []);

type RecordRow = { id: string; task: string; category: Category; body: string; checksum: string };
type CachedRecord = { row: RecordRow; record: Record; terms?: Set<string>; lower?: string };
function lexicalText(record: Record) {
  // Most findings have no linked identifiers; avoid constructing a spread array.
  return record.files!.length || record.symbols!.length || record.dependsOn!.length
    ? [record.finding, ...record.files!, ...record.symbols!, ...record.dependsOn!].join(" ")
    : record.finding;
}
const CACHE_ROW_LIMIT = 20000;
const CACHE_BODY_LIMIT = 16 * 1024 * 1024;
// Empty fields plus the shortest possible freshness/conflict values. String lengths are
// a conservative UTF-8 JSON lower bound (escaping only increases encoded size).
const MIN_NORMAL_ITEM = bytes({id:"",kind:"",finding:"",source:"",files:[],symbols:[],verification:"",freshness:"stale",conflict:true});
function minimumItemBytes(record: Record) {
  if (typeof record.id !== "string" || typeof record.category !== "string" || typeof record.finding !== "string"
      || typeof record.source !== "string" || typeof record.verification !== "string"
      || !Array.isArray(record.files) || !Array.isArray(record.symbols)) return 0;
  return MIN_NORMAL_ITEM + record.id.length + record.category.length + record.finding.length
    + record.source.length + record.verification.length;
}

export class Store {
  readonly root: string;
  private db: Database;
  // Only the last retrieval scope is cached; row identity and serialized bytes are rechecked
  // on every retrieval. The database remains authoritative, including external writers.
  private recordCache = new Map<string, CachedRecord>();

  constructor(root: string, path: string) {
    this.root = realpathSync(root);
    if (path !== ":memory:") {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_NOFOLLOW, 0o600);
      closeSync(fd);
      const file = lstatSync(path);
      if (!file.isFile() || (file.mode & 0o077)) throw new OptimizerError("INVALID_INPUT", "Database requires a private regular file");
    }
    this.db = new Database(path, { strict: true });
    this.db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; PRAGMA synchronous=FULL");
    try {
      this.db.transaction(() => {
        const version = this.db.query("PRAGMA user_version").values()[0][0];
        if (version !== 0 && version !== 1 && version !== DATABASE_VERSION) throw new OptimizerError("INCOMPATIBLE_DATABASE", "Unsupported database version");
        if (version === 0) this.db.exec(`
          CREATE TABLE IF NOT EXISTS workspace(root TEXT NOT NULL UNIQUE);
          CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY, task TEXT NOT NULL, category TEXT NOT NULL,
            body TEXT NOT NULL, checksum TEXT NOT NULL, content_hash TEXT NOT NULL);
          CREATE INDEX IF NOT EXISTS records_scope ON records(task, category);
          CREATE INDEX IF NOT EXISTS records_dedup ON records(task, category, content_hash);
          CREATE TABLE IF NOT EXISTS checkpoints(task TEXT NOT NULL, revision INTEGER NOT NULL,
            body TEXT NOT NULL, checksum TEXT NOT NULL, PRIMARY KEY(task, revision));
          CREATE TABLE IF NOT EXISTS evidence(task TEXT NOT NULL, hash TEXT NOT NULL, body TEXT NOT NULL,
            PRIMARY KEY(task, hash));
          CREATE TABLE IF NOT EXISTS receipts(task TEXT NOT NULL, operation TEXT NOT NULL, snapshot TEXT NOT NULL,
            result TEXT NOT NULL, PRIMARY KEY(task, operation, snapshot));
          PRAGMA user_version=1;
        `);
        // Bind before migrating; a database belonging to another workspace is never upgraded.
        const row = this.db.query<{ root: string }, []>("SELECT root FROM workspace").get();
        if (!row) this.db.run("INSERT INTO workspace VALUES (?)", [this.root]);
        else if (row.root !== this.root) throw new OptimizerError("CONFLICT", "Database belongs to a different workspace");
        if (version < DATABASE_VERSION) this.db.exec(`
          CREATE TABLE IF NOT EXISTS critical_events(
            event_id INTEGER PRIMARY KEY, record_id TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
            body TEXT NOT NULL, checksum TEXT NOT NULL);
          CREATE INDEX IF NOT EXISTS critical_events_record ON critical_events(record_id, event_id);
          PRAGMA user_version=2;
        `);
        // Additive indexes only: v2 remains readable by older clients. The partial
        // index contains only explicitly shared semantic records.
        this.db.exec(`
          CREATE INDEX IF NOT EXISTS records_task_order ON records(task);
          CREATE INDEX IF NOT EXISTS records_shared ON records(category) WHERE category='semantic';
        `);
      }).immediate();
    } catch (error) { this.db.close(); throw error; }
  }

  close() { this.recordCache.clear(); this.db.close(); }
  backup(destination:string) {
    if(typeof destination!=="string"||!destination.trim()||destination.includes("\0"))throw new OptimizerError("INVALID_INPUT","Invalid backup destination");
    const target=resolve(destination),parent=realpathSync(dirname(target));
    const final=resolve(parent,basename(target));
    // VACUUM INTO writes a consistent snapshot into a private temporary directory.
    // A same-filesystem hard link publishes it without ever replacing an existing file.
    const directory=mkdtempSync(resolve(parent,".aco-backup-"));
    const temporary=resolve(directory,"snapshot.sqlite");
    try{
      this.db.run("VACUUM INTO ?",[temporary]);
      chmodSync(temporary,0o600);
      const fd=openSync(temporary,constants.O_RDONLY|constants.O_NOFOLLOW);
      try{fsyncSync(fd);}finally{closeSync(fd);}
      try{linkSync(temporary,final);}catch(error){if((error as NodeJS.ErrnoException).code==="EEXIST")throw new OptimizerError("CONFLICT","Backup destination already exists");throw error;}
      return {created:true,bytes:lstatSync(final).size};
    }finally{rmSync(directory,{recursive:true,force:true});}
  }

  diagnostics() {
    return this.db.transaction(()=>({
      records:this.db.query("SELECT CASE WHEN category IN ('working','episodic','semantic','critical') THEN category ELSE 'unknown' END AS category, count(*) AS count FROM records GROUP BY 1 ORDER BY 1").all(),
      checkpoints:this.db.query<{n:number},[]>("SELECT count(*) AS n FROM checkpoints").get()!.n,
      evidence:this.db.query<{n:number},[]>("SELECT count(*) AS n FROM evidence").get()!.n,
      receipts:this.db.query<{n:number},[]>("SELECT count(*) AS n FROM receipts").get()!.n,
      criticalEvents:this.db.query<{n:number},[]>("SELECT count(*) AS n FROM critical_events").get()!.n,
    }))();
  }

  private fileBytes(file: string): Buffer {
    const location = resolve(this.root, file);
    const inside = relative(this.root, location);
    if (!inside || inside === ".." || inside.startsWith("../") || isAbsolute(inside)
        || inside.split("/").some((part) => /^(?:\.git|\.env(?:\.|$)|\.ssh|\.aws|\.codex|.*\.(?:pem|key|sqlite|db)$)/i.test(part))) {
      throw new OptimizerError("INVALID_INPUT", "Unapproved evidence path");
    }
    if (realpathSync(location) !== location) throw new OptimizerError("INVALID_INPUT", "Evidence path uses a symlink");
    const stat = lstatSync(location);
    if (!stat.isFile() || stat.size > MAX_FILE) throw new OptimizerError("INVALID_INPUT", "Evidence requires a bounded regular file");
    const descriptor = openSync(location, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const opened = fstatSync(descriptor);
      if (opened.ino !== stat.ino || opened.dev !== stat.dev || opened.size !== stat.size) {
        throw new OptimizerError("INVALID_INPUT", "Evidence changed before read");
      }
      const data = Buffer.alloc(stat.size + 1);
      let count = 0;
      while (count < data.length) {
        const read = readSync(descriptor, data, count, data.length - count, null);
        if (!read) break;
        count += read;
      }
      if (count !== stat.size || fstatSync(descriptor).mtimeMs !== opened.mtimeMs) throw new OptimizerError("INVALID_INPUT", "Evidence changed during read");
      return data.subarray(0, count);
    } finally { closeSync(descriptor); }
  }

  private fingerprint(file: string) { return digest(this.fileBytes(file)); }

  source(file: string, start = 1, count = 30, knownHash?: string) {
    if (!Number.isSafeInteger(start) || start < 1 || !Number.isSafeInteger(count) || count < 1 || count > 80) {
      throw new OptimizerError("INVALID_INPUT", "Invalid source range");
    }
    const data = this.fileBytes(file);
    const hash = digest(data);
    // A file digest is provenance, not the identity of an excerpt.
    const pageHash = digest(JSON.stringify([file, hash, start, count]));
    if (knownHash === pageHash) return { unchanged: true, file, hash: pageHash, fileHash: hash };
    if (data.includes(0)) throw new OptimizerError("INVALID_INPUT", "Source preview requires a text file");
    const lines = data.toString().split(/\r?\n/);
    const excerpt: { line: number; text: string; clipped: boolean }[] = [];
    for (let index = start - 1; index < Math.min(start - 1 + count, lines.length); index++) {
      const text = safeText(lines[index], MAX_FILE);
      const entry = { line: index + 1, text: text.slice(0, 500), clipped: text.length > 500 };
      if (bytes([...excerpt, entry]) > 6000) break;
      excerpt.push(entry);
    }
    const next = start + excerpt.length;
    return { unchanged: false, file, hash: pageHash, fileHash: hash, lines: lines.length, excerpt, next: next <= lines.length ? next : null };
  }

  search(query: string, files: string[], knownHash?: string) {
    safeText(query, 200);
    const paths = list(files, 32).sort();
    if (!query.trim() || !paths.length) throw new OptimizerError("INVALID_INPUT", "A literal query and explicit source files are required");
    const hits: { file: string; line: number; text: string }[] = [];
    const versions: [string, string][] = [];
    let total = 0;
    for (const file of paths) {
      const data = this.fileBytes(file);
      if (data.includes(0)) throw new OptimizerError("INVALID_INPUT", "Source search requires text files");
      versions.push([file, digest(data)]);
      const lines = data.toString().split(/\r?\n/);
      for (const [index, line] of lines.entries()) {
        if (!line.includes(query)) continue;
        total++;
        if (hits.length >= 20) continue;
        safeText(line, MAX_FILE);
        const position = line.indexOf(query);
        const item = { file, line: index + 1, text: line.slice(Math.max(position - 45, 0), position + 200) };
        if (bytes([...hits, item]) <= 5000) hits.push(item);
      }
    }
    const hash = digest(JSON.stringify([query, versions]));
    return knownHash === hash ? { unchanged: true, hash, total } : { unchanged: false, hash, total, hits };
  }

  private snapshot(files: string[]): [string, string][] {
    return [...files].sort().map((file) => [file, this.fingerprint(file)]);
  }

  atomic<T>(operation: () => T): T { return this.db.transaction(operation).immediate(); }

  remember(input: Finding) {
    const { task, step, category, importance, verification } = input;
    identifier(task);
    if (!categories.includes(category) || !["verified", "hypothesis", "observed"].includes(verification)
        || !Number.isSafeInteger(step) || step < 0 || !Number.isInteger(importance) || importance < 0 || importance > 10) {
      throw new OptimizerError("INVALID_INPUT", "Invalid finding metadata");
    }
    const files = list(input.files);
    const content = {
      task, category, importance, verification, finding: safeText(input.finding), source: safeText(input.source, 500),
      files, symbols: list(input.symbols), dependsOn: list(input.dependsOn), subject: safeText(input.subject ?? "", 500),
      outstanding: input.outstanding === true, snapshot: this.snapshot(files),
    };
    if (!content.finding.trim() || !content.source.trim()) throw new OptimizerError("INVALID_INPUT", "Finding and source are required");
    const contentHash = digest(JSON.stringify(content));
    const record: Record = {
      ...content, id: randomUUID(), step, timestamp: new Date().toISOString(), version: 1, contentHash,
    };
    return this.db.transaction(() => {
      // A damaged record must not prevent rewriting an independently reverified fact.
      for (const row of this.db.query<{ id: string; body: string; checksum: string }, [string, string, string]>(
        "SELECT id, body, checksum FROM records WHERE task=? AND category=? AND content_hash=?",
      ).all(task, category, contentHash)) {
        if (digest(row.body) === row.checksum && JSON.parse(row.body).contentHash === contentHash) {
          const existing = JSON.parse(row.body) as Record;
          const resolved = category === "critical" && this.criticalStates(task).some(event => event.id === existing.id && event.state === "resolved");
          return { id: existing.id, duplicate: true, contentHash, ...(resolved ? { resolved: true } : {}) };
        }
      }
      const body = JSON.stringify(record);
      this.db.run("INSERT INTO records VALUES (?, ?, ?, ?, ?, ?)", [record.id, task, category, body, digest(body), contentHash]);
      return { id: record.id, duplicate: false, contentHash };
    }).immediate();
  }

  private scanRecords(task: string, includeSemantic: boolean, cache: boolean,
    visit: (record: Record, cached?: CachedRecord) => void) {
    identifier(task);
    const corrupt: { id: string; critical: boolean }[] = [];
    const columns = "rowid,id,task,category,body,checksum";
    // The task and shared-semantic indexes can each emit rows in recency order.
    // Merge disjoint branches without dropping locally scoped semantic rows.
    const scoped = `SELECT ${columns} FROM records WHERE task=?1`;
    const statement = this.db.query<RecordRow, [string]>(
      (includeSemantic ? scoped + ` UNION ALL SELECT ${columns} FROM records WHERE category='semantic' AND task<>?1` : scoped)
      + " ORDER BY rowid DESC");
    // A count avoids constructing a cache that would immediately be discarded at large scale.
    const count = cache ? this.db.query<{ n: number }, [string]>(
      "SELECT count(*) AS n FROM records WHERE task=?").get(task)!.n
      + (includeSemantic ? this.db.query<{ n: number }, [string]>(
        "SELECT count(*) AS n FROM records WHERE category='semantic' AND task<>?").get(task)!.n : 0) : 0;
    let eligible = cache && count <= CACHE_ROW_LIMIT;
    let retainedBytes = 0;
    const next = new Map<string, CachedRecord>();
    // Stream large scopes, avoiding a second full scope-sized collection of SQLite rows.
    const rows = cache && count > CACHE_ROW_LIMIT ? statement.iterate(task) : statement.all(task);
    for (const row of rows) {
      if (eligible) {
        retainedBytes += row.body.length * 2;
        if (retainedBytes > CACHE_BODY_LIMIT) { eligible = false; next.clear(); }
      }
      let item: Record;
      let cached: CachedRecord | undefined;
      try {
        const previous = eligible ? this.recordCache.get(row.id) : undefined;
        if (previous && previous.row.task === row.task && previous.row.category === row.category
            && previous.row.body === row.body && previous.row.checksum === row.checksum) {
          item = previous.record;
          cached = previous;
          next.set(row.id, previous);
        } else {
          if (digest(row.body) !== row.checksum) throw new Error();
          item = JSON.parse(row.body) as Record;
          if (item.id !== row.id || item.task !== row.task || item.category !== row.category || item.version !== 1
              || typeof item.finding !== "string" || !Array.isArray(item.snapshot)) throw new Error();
          if (eligible && Array.isArray(item.files) && Array.isArray(item.symbols) && Array.isArray(item.dependsOn)) {
            cached = { row, record: item };
            next.set(row.id, cached);
          }
        }
      } catch {
        corrupt.push({ id: row.id, critical: row.category === "critical" });
        continue;
      }
      // Ranking errors must not be misreported as checksum corruption.
      visit(item, cached);
    }
    if (cache) this.recordCache = next;
    return corrupt;
  }

  inspect(task: string, includeSemantic = false) {
    const records: Record[] = [];
    const corrupt = this.scanRecords(task, includeSemantic, false, record => records.push(record));
    return { records, corrupt };
  }

  criticalHistory(task: string) {
    identifier(task);
    const rows = this.db.query<{ id: string; body: string; checksum: string }, [string]>(
      "SELECT r.id, e.body, e.checksum FROM critical_events e JOIN records r ON r.id=e.record_id WHERE r.task=? ORDER BY e.event_id"
    ).all(task);
    const events: { id: string; state: "active" | "resolved"; reason: string; timestamp: string; corrupt?: true }[] = [];
    for (const row of rows) {
      try {
        if (digest(row.body) !== row.checksum) throw new Error();
        const event = JSON.parse(row.body);
        if (event.id !== row.id || !["active", "resolved"].includes(event.state) ||
          typeof event.reason !== "string" || typeof event.timestamp !== "string") throw new Error();
        events.push(event);
      } catch { events.push({ id: row.id, state: "active", reason: "Damaged lifecycle history; review required", timestamp: "", corrupt: true }); }
    }
    return events;
  }

  private criticalStates(task: string) {
    const events = this.criticalHistory(task);
    const latest = new Map<string, typeof events[number]>();
    for (const event of events) {
      if (!latest.get(event.id)?.corrupt) latest.set(event.id, event);
    }
    return [...latest.values()];
  }

  transitionCritical(task: string, id: string, state: "active" | "resolved", reason: string, confirm: string) {
    identifier(task); identifier(id);
    if (confirm !== id || !["active", "resolved"].includes(state) || !safeText(reason, 1000).trim())
      throw new OptimizerError("INVALID_INPUT", "Explicit record confirmation, valid state and reason required");
    return this.db.transaction(() => {
      const row = this.db.query<{ body: string; checksum: string }, [string, string]>(
        "SELECT body, checksum FROM records WHERE task=? AND id=? AND category='critical'"
      ).get(task, id);
      if (!row) throw new OptimizerError("NOT_FOUND", "Critical finding not found");
      if (digest(row.body) !== row.checksum) throw new OptimizerError("CONFLICT", "Critical finding requires repair");
      const current = this.criticalStates(task).find(event => event.id === id);
      if (current?.corrupt)
        throw new OptimizerError("CONFLICT", "Critical lifecycle history requires repair");
      const event = { id, state, reason, timestamp: new Date().toISOString() };
      const body = JSON.stringify(event);
      this.db.run("INSERT INTO critical_events(record_id,body,checksum) VALUES (?,?,?)", [id, body, digest(body)]);
      return event;
    }).immediate();
  }

  retrieve(task: string, query: string, limit = defaultBudget) {
    if (!Number.isSafeInteger(limit) || limit < 0 || limit > 1000000) throw new OptimizerError("INVALID_INPUT", "Invalid packet budget");
    const search = [...tokens(safeText(query, 8000))];
    // For uncached records and short lexical queries, test whole tokens directly.
    // Terms come from the Unicode token grammar, so no regex metacharacters occur.
    // The lowercasing and boundaries are identical to tokens(); longer queries
    // retain the Set path to avoid repeatedly scanning long findings.
    const shortMatchers = search.length <= 4
      ? search.map(term => ({ term, pattern: new RegExp(`(^|[^\\p{L}\\p{N}_])${term}(?![\\p{L}\\p{N}_])`, "u") })) : null;
    const sourceHashes = new Map<string, string | null>();
    const freshness = (record: Record) => {
      if (!record.snapshot.length) return "untracked";
      for (const [file, hash] of record.snapshot) {
        if (!sourceHashes.has(file)) {
          try { sourceHashes.set(file, this.fingerprint(file)); }
          catch { sourceHashes.set(file, null); }
        }
        if (sourceHashes.get(file) === null) return "unavailable";
        if (sourceHashes.get(file) !== hash) return "stale";
      }
      return "current";
    };
    const scores: { record: Record; score: number; minimumBytes: number }[] = [];
    let smallestMemory = Infinity;
    // A subject needs only its first finding and a conflict flag (null), not every claim.
    const subjects = new Map<string, string | null>();
    const { corrupt, checkpoint } = this.db.transaction(() => {
      const states = this.criticalStates(task);
      const checkpoint = this.resume(task);
      const inactive = new Set(states.filter(event => event.state === "resolved").map(event => event.id));
      let index = 0;
      const corrupt = this.scanRecords(task, true, true, (record, cached) => {
        if (inactive.has(record.id)) return;
        const recency = 1 / (++index);
        if (record.subject) {
          if (!subjects.has(record.subject)) subjects.set(record.subject, record.finding);
          else if (subjects.get(record.subject) !== record.finding) subjects.set(record.subject, null);
        }
        let matches = 0;
        if (search.length) {
          if (shortMatchers) {
            const lower = cached?.lower ?? lexicalText(record).toLowerCase();
            if (cached) cached.lower = lower;
            for (const {term, pattern} of shortMatchers)
              if (lower.includes(term) && pattern.test(lower)) matches++;
          } else {
            const terms = cached?.terms ?? tokens(lexicalText(record));
            if (cached) cached.terms = terms;
            for (const term of search) if (terms.has(term)) matches++;
          }
        }
        const exact = record.files!.some(term => query.includes(term)) || record.symbols!.some(term => query.includes(term));
        if (record.category !== "critical" && !matches && !exact && !record.outstanding) return;
        const minimumBytes = minimumItemBytes(record);
        if (record.category !== "critical") smallestMemory = Math.min(smallestMemory, minimumBytes);
        scores.push({ record, minimumBytes, score: matches * 4 + Number(exact) * 20 + Number(record.outstanding) * 8 + record.importance
          + Number(record.category === "working") * 4 + recency });
      });
      return { corrupt, checkpoint };
    })();
    scores.sort((a, b) => b.score - a.score);
    const select = (record: Record) => ({
      id: record.id, kind: record.category, finding: record.finding, source: record.source,
      files: record.files ? [...record.files] : undefined, symbols: record.symbols ? [...record.symbols] : undefined, verification: record.verification, freshness: freshness(record),
      conflict: !!record.subject && subjects.get(record.subject) === null,
    });
    const critical = scores.filter(({ record }) => record.category === "critical").map(({ record }) => select(record));
    const packet = { status: "ok", checkpoint, critical, memories: [] as ReturnType<typeof select>[], corrupt };
    let packetBytes = bytes(packet);
    if (packetBytes > limit) {
      // The budget bounds successful packet payloads; overflow is out-of-band metadata.
      return { status: "overflow", task, criticalCount: critical.length, corruptCount: corrupt.length,
        requiredBytes: packetBytes, budgetBytes: limit };
    }
    for (const { record, minimumBytes } of scores) {
      if (record.category === "critical") continue;
      const separator = Number(packet.memories.length > 0);
      // Do not fingerprint or serialize records that provably cannot fit any remaining budget.
      if (packetBytes + separator + smallestMemory > limit) break;
      if (packetBytes + separator + minimumBytes > limit) continue;
      const item = select(record);
      if (item.freshness === "stale" || item.freshness === "unavailable") continue;
      const additional = bytes(item) + Number(packet.memories.length > 0);
      if (packetBytes + additional > limit) continue;
      packet.memories.push(item);
      packetBytes += additional;
    }
    return packet;
  }

  checkpoint(task: string, state: TaskState, expectedRevision: number) {
    return this.writeCheckpoint(task, state, expectedRevision, false);
  }

  // Memory saves may establish a provisional objective/next step without inventing
  // an immutable task definition. Explicit checkpoints finalize the definition once.
  checkpointFromMemory(task: string, state: TaskState, expectedRevision: number, deferRequirements: boolean) {
    return this.writeCheckpoint(task, state, expectedRevision, deferRequirements);
  }

  private writeCheckpoint(task: string, state: TaskState, expectedRevision: number, deferRequirements: boolean) {
    identifier(task);
    const clean: TaskState = {
      objective: safeText(state.objective), requirements: list(state.requirements),
      phase: safeText(state.phase, 120), active: safeText(state.active, 500),
      completed: list(state.completed), pending: list(state.pending), modified: list(state.modified),
      validation: list(state.validation), next: safeText(state.next, 800),
    };
    if (!clean.objective.trim() || !clean.phase.trim()) throw new OptimizerError("INVALID_INPUT", "Objective and phase are required");
    return this.db.transaction(() => {
      const current = this.resume(task);
      if (current.latestRevision !== expectedRevision) throw new OptimizerError("CONFLICT", "Checkpoint revision conflict");
      const pending = current.requirementsPending === true;
      // A damaged history must never be used as proof that requirements were
      // not already finalized. A legacy empty checkpoint is not provisional.
      if ((pending || !current.state) && current.corrupt.length)
        throw new OptimizerError("CONFLICT", "Cannot initialize a task definition from damaged checkpoint history");
      if (current.state && (current.state.objective !== clean.objective ||
        (!pending && JSON.stringify(current.state.requirements) !== JSON.stringify(clean.requirements)))) {
        throw new OptimizerError("CONFLICT", "Task objective or requirements changed: create a new task ID");
      }
      if (deferRequirements && (clean.requirements.length || (current.state && !pending)))
        throw new OptimizerError("CONFLICT", "Cannot defer an initialized task definition");
      const body = JSON.stringify(deferRequirements ? {...clean, requirementsPending: true} : clean);
      const revision = expectedRevision + 1;
      this.db.run("INSERT INTO checkpoints VALUES (?, ?, ?, ?)", [task, revision, body, digest(body)]);
      return { revision };
    }).immediate();
  }

  resume(task: string) {
    identifier(task);
    const rows = this.db.query<{ revision: number; body: string; checksum: string }, [string]>(
      "SELECT revision, body, checksum FROM checkpoints WHERE task=? ORDER BY revision DESC",
    ).all(task);
    const corrupt: number[] = [];
    let state: TaskState | null = null;
    let revision = 0;
    let requirementsPending = false;
    for (const row of rows) {
      try {
        if (digest(row.body) !== row.checksum) throw new Error();
        const parsed = JSON.parse(row.body) as TaskState & {requirementsPending?: true};
        if (!parsed || typeof parsed.objective !== "string" || !Array.isArray(parsed.requirements)) throw new Error();
        if (Object.hasOwn(parsed,"requirementsPending") &&
            (parsed.requirementsPending !== true || parsed.requirements.length !== 0)) throw new Error();
        if (!state) {
          const {requirementsPending: deferred, ...clean} = parsed;
          state = clean; revision = row.revision; requirementsPending = deferred === true;
        }
      } catch { corrupt.push(row.revision); }
    }
    return { state, revision, latestRevision: rows[0]?.revision ?? 0, corrupt, ...(requirementsPending ? {requirementsPending: true as const} : {}) };
  }

  evidence(task: string, raw: string, retain = false) {
    identifier(task);
    const text = safeText(raw, MAX_FILE);
    const hash = digest(text);
    const lines = text.split(/\r?\n/);
    const relevant = lines.filter((line) => /\b(?:error|fail(?:ed|ure)?|panic|exception|warning|passed)\b/i.test(line));
    const clip = (line: string) => line.length > 240 ? `${line.slice(0, 155)} … ${line.slice(-80)}` : line;
    const excerpt = [...new Set([...relevant.slice(0, 5), ...relevant.slice(-5), ...lines.slice(-3)])].map(clip);
    const retained = retain && Buffer.byteLength(text) <= MAX_EVIDENCE;
    const duplicate = retained
      ? this.db.run("INSERT OR IGNORE INTO evidence VALUES (?, ?, ?)", [task, hash, text]).changes === 0
      : null;
    return { hash, characters: text.length, lines: lines.length, matchedLines: relevant.length, excerpt,
      retained, retentionLimitExceeded: retain && !retained, duplicate };
  }

  evidencePage(task: string, hash: string, offset = 0, size = 1500) {
    identifier(task);
    if (!/^[a-f0-9]{64}$/.test(hash) || !Number.isSafeInteger(offset) || offset < 0
        || !Number.isSafeInteger(size) || size < 1 || size > 4000) throw new OptimizerError("INVALID_INPUT", "Invalid evidence page");
    const row = this.db.query<{ body: string }, [string, string]>("SELECT body FROM evidence WHERE task=? AND hash=?").get(task, hash);
    if (!row || digest(row.body) !== hash) throw new OptimizerError("NOT_FOUND", "Evidence unavailable or corrupt");
    return { text: row.body.slice(offset, offset + size), next: offset + size < row.body.length ? offset + size : null };
  }

  receipt(task: string, operation: string, files: string[], environment: string, result?: string, fresh = false) {
    identifier(task);
    if (fresh) return { candidate: false, reason: "fresh verification requested" };
    const inputs = list(files);
    if (!inputs.length || !environment?.trim()) throw new OptimizerError("INVALID_INPUT", "Declared files and environment fingerprint are required");
    const identity = digest(JSON.stringify([safeText(operation), safeText(environment, 500)]));
    const snapshot = digest(JSON.stringify(this.snapshot(inputs)));
    if (result !== undefined) {
      safeText(result, 2000);
      this.db.run("INSERT OR REPLACE INTO receipts VALUES (?, ?, ?, ?)", [task, identity, snapshot, result]);
      return { recorded: true, snapshot };
    }
    const row = this.db.query<{ result: string }, [string, string, string]>(
      "SELECT result FROM receipts WHERE task=? AND operation=? AND snapshot=?",
    ).get(task, identity, snapshot);
    return { candidate: !!row, snapshot, result: row?.result ?? null, verificationRequired: true };
  }

  erase(task: string, confirm: string) {
    identifier(task);
    if (confirm !== task) throw new OptimizerError("INVALID_INPUT", "Repeat the exact task ID to confirm erasure");
    this.db.transaction(() => {
      this.db.run("DELETE FROM receipts WHERE task=?", [task]);
      this.db.run("DELETE FROM evidence WHERE task=?", [task]);
      this.db.run("DELETE FROM checkpoints WHERE task=?", [task]);
      this.db.run("DELETE FROM records WHERE task=?", [task]);
    }).immediate();
    this.recordCache.clear();
    return { erased: task };
  }
}

export function budget(overrides: Partial<Budget> = {}, used = 0, step = 0) {
  const limits = { ...defaults, ...overrides };
  const { window, instructions, generation, current, recent, pruneAt, compactAt, consolidateAt, continueAt, checkpointEvery } = limits;
  if (![window, instructions, generation, current, recent, checkpointEvery, used, step].every(Number.isSafeInteger)
      || [instructions, current, recent, used, step].some((value) => value < 0)
      || generation < 1 || checkpointEvery < 1 || !(0 < pruneAt && pruneAt <= compactAt && compactAt <= consolidateAt
      && consolidateAt <= continueAt && continueAt <= 1)) throw new OptimizerError("INVALID_INPUT", "Invalid context budget");
  const capacity = window - generation;
  const available = capacity - instructions - current - recent;
  if (available < 0) throw new OptimizerError("INVALID_INPUT", "Reserved context exceeds window");
  const utilization = used / capacity;
  const remaining = Math.max(0, capacity - used);
  return {
    availableBytes: Math.min(available, remaining), utilization,
    prune: utilization >= pruneAt, compact: utilization >= compactAt, consolidate: utilization >= consolidateAt,
    checkpoint: (step > 0 && step % checkpointEvery === 0) || utilization >= compactAt,
    continueInFreshSession: utilization >= continueAt,
  };
}
