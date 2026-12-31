import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { acoRelease } from "../aco";
import { options } from "../config";
import { Codex } from "../codex";
import { initialResult, settlePreflight } from "../execution";
import { cost } from "../pricing";
import { attempts, finalize, lock, manifest, newAttempt, register, rootDirectory, verifiesMeasurement } from "../records";
import { report } from "../report";
import { statistics } from "../statistics";
import { handoff, plan, prompt, tasks } from "../tasks";
import { Trace } from "../trace";
import { Usage } from "../usage";
import { gradeCases, groupsFor, prepare, verify } from "../verification";
import { observe } from "../probe";
import { inventory, snapshot, sourceChanges } from "../workspace";

const scratch = () => mkdtempSync(join(tmpdir(), "aco-rw-test-"));
const totals = (input: number, cached: number, output: number) => ({
  inputTokens: input, cachedInputTokens: cached, outputTokens: output, totalTokens: input + output,
});
const pricing = { model: "gpt-5.6-sol", currency: "USD" as const, effectiveDate: "2025-01-02",
  source: "https://example.org/rates", rates: { input: 4, cached: 1, output: 8 } };

test("pilot and extended plans are balanced, nested prefixes of the 80-run schedule", () => {
  const pilot = plan("pilot"), extended = plan("extended"), full = plan("full");
  expect([pilot.length, extended.length, full.length]).toEqual([4, 16, 80]);
  expect(extended.slice(0, 4)).toEqual(pilot);
  expect(full.slice(0, 16)).toEqual(extended);
  expect(new Set(full.map(slot => slot.id)).size).toBe(80);
  expect(full.filter((slot, index) => index % 2 === 0 && slot.arm === "A")).toHaveLength(20);
  for (const [index, a] of full.entries()) {
    if (index % 2) continue;
    const b = full[index + 1];
    expect(a.task).toBe(b.task);
    expect(a.pair).toBe(b.pair);
    expect(a.arm).not.toBe(b.arm);
    const task = tasks.find(entry => entry.id === a.task)!;
    for (let stage = 0; stage < task.stages.length; stage++) {
      const native = prompt(task, { ...a, arm: "A" }, stage);
      const aco = prompt(task, { ...b, arm: "B" }, stage);
      expect(aco.startsWith(native + "\n")).toBe(true);
      expect(native.includes(handoff(task, a.pair))).toBe(stage === 0 && task.compactBefore !== undefined);
    }
  }
});

test("all independently pinned snapshots reject the unmodified solution and retain passing regression behavior", async () => {
  const root = scratch();
  try {
    for (const task of tasks) {
      const workspace = join(root, task.id);
      const initial = prepare(workspace, task);
      const pkg = snapshot(task.source);
      expect(pkg.license).toBe("MIT");
      expect(pkg.commit).toHaveLength(40);
      expect(readFileSync(join(workspace, "public-check.ts"), "utf8")).not.toContain("hiddenCases");
      const groups = groupsFor(task);
      const [normal, , regressions] = groups;
      expect(gradeCases(normal[1], await observe(workspace, normal[1])).passed).toBeLessThan(normal[1].length);
      expect(gradeCases(regressions[1], await observe(workspace, regressions[1])).passed).toBe(regressions[1].length);
      expect(sourceChanges(initial, inventory(workspace), task).valid).toBe(false);
    }
  } finally { rmSync(root, { recursive: true }); }
});

test("behavioral grader accepts a functionally correct alternate and refuses changed tests", async () => {
  const root = scratch();
  const task = tasks[0];
  try {
    const workspace = join(root, "work");
    const before = prepare(workspace, task);
    // Exercise the verifier with an alternate implementation built from pinned, trusted source.
    const index = join(workspace, "index.js");
    const source = readFileSync(index, "utf8");
    writeFileSync(index, source.replace("start = size - end", "start = end > size ? 0 : size - end"));
    const publicRun = Bun.spawnSync([process.execPath, "run", "public-check.ts"], { cwd: workspace });
    expect(publicRun.exitCode).toBe(0);
    expect(publicRun.stdout.toString()).toContain("PASS range");
    const result = await verify(workspace, before, task, checks => observe(workspace, checks));
    expect(result.passed).toBe(true);
    expect(Object.keys(result.results)).toEqual(["public", "hidden", "regression"]);
    writeFileSync(join(workspace, "public-check.ts"), "process.exit(0)");
    const tamper = await verify(workspace, before, task, () => { throw Error("must not execute"); });
    expect(tamper).toMatchObject({ sourceValid: false, unexpectedCount: 1, passed: false });
    symlinkSync("/dev/null", join(workspace, "trap"));
    expect(() => inventory(workspace)).toThrow("Unsafe");
  } finally { rmSync(root, { recursive: true }); }
});

test("grading rejects malformed probe outputs and records failed cases", () => {
  const checks = [{ op: "segment", args: ["example"], expected: "example" }];
  expect(gradeCases(checks, null)).toEqual({ valid: false, passed: 0, total: 1 });
  expect(gradeCases(checks, [{ error: true }])).toEqual({ valid: true, passed: 0, total: 1 });
  expect(gradeCases(checks, [{ value: "example" }])).toEqual({ valid: true, passed: 1, total: 1 });
});

test("thread totals are cumulative, duplicate updates do not inflate, and a missing compaction turn invalidates usage", () => {
  const usage = new Usage();
  const first = { total: totals(100, 20, 5), last: totals(100, 20, 5) };
  usage.accept("turn-a", first);
  usage.accept("turn-a", first);
  usage.complete("turn-a");
  usage.accept("compact", { total: totals(125, 20, 8), last: totals(25, 0, 3) });
  usage.complete("compact");
  usage.accept("turn-b", { total: totals(175, 50, 18), last: totals(50, 30, 10) });
  usage.complete("turn-b");
  expect(usage.result(3)).toEqual({ valid: true, observed: { input: 175, cached: 50, output: 18, total: 193 },
    completedTurns: 3, missingTurns: 0, malformed: false });
  usage.complete("missing");
  expect(usage.result(4)).toMatchObject({ valid: false, missingTurns: 1 });
});

test("impossible, fractional, regressing or missing counters cannot pass", () => {
  for (const invalid of [{ ...totals(1, 0, 1), cachedInputTokens: 2 }, totals(1.5, 0, 2),
    { ...totals(2, 0, 1), totalTokens: 0 }, { inputTokens: 10 }, null]) {
    const usage = new Usage();
    usage.accept("a", { total: invalid, last: invalid });
    usage.complete("a");
    expect(usage.result(1)).toMatchObject({ valid: false, malformed: true });
  }
  const regression = new Usage();
  regression.accept("a", { total: totals(70, 20, 5), last: totals(70, 20, 5) });
  regression.accept("a", { total: totals(69, 20, 5), last: totals(69, 20, 5) });
  expect(regression.result(1).malformed).toBe(true);
});

const event = (item: object, method = "item/completed") => ({ method, params: { threadId: "thread", turnId: "turn", item } });
test("trace receipts exclude private payloads and capture repeats, failures, MCP timing, and exact packet bytes", () => {
  const trace = new Trace("B");
  trace.thread = "thread";
  const cat = { type: "commandExecution", command: "/bin/sh -c 'cat index.js'", cwd: "/work", exitCode: 0,
    aggregatedOutput: "Bearer FAKE_SECRET", status: "completed" };
  const receipts = [trace.ingest(event({ ...cat, id: "one" })),
    trace.ingest(event({ ...cat, id: "two" })),
    trace.ingest(event({ ...cat, id: "partial", command: "head -n 2 index.js" })),
    trace.ingest(event({ type: "mcpToolCall", id: "tool", tool: "retrieve", server: "adaptive_context",
      status: "completed", result: { content: [{ type: "text", text: "雪" }] }, durationMs: 7 })),
    trace.ingest(event({ type: "mcpToolCall", id: "bad", tool: "remember", server: "adaptive_context",
      status: "failed", error: { message: "FAKE_SECRET" }, durationMs: 1 })),
    trace.ingest(event({ type: "contextCompaction", id: "compact" })),
    trace.ingest({ method: "thread/compacted", params: { threadId: "thread", turnId: "turn" } }),
    trace.ingest(event({ type: "agentMessage", id: "answer", text: "FAKE_SECRET" })),
  ];
  const serialized = JSON.stringify(receipts);
  expect(serialized).not.toContain("FAKE_SECRET");
  expect(serialized).not.toContain("index.js");
  expect(serialized).not.toContain("雪");
  expect(trace.counts()).toMatchObject({ toolCalls: 5, toolFailures: 1, repeatedCommands: 1,
    repeatedFileReads: 1, reliableFileReads: 2, observedCompactions: 1, acoCalls: 2,
    acoFailures: 1, captureMs: 1, retrievalMs: 7, packetBytes: [3], successfulAcoTools: ["retrieve"] });
});

test("trace reports missing duration, unfinished tools, foreign activity and quota", () => {
  const trace = new Trace("A");
  trace.thread = "thread";
  trace.ingest(event({ type: "commandExecution", id: "not-finished" }, "item/started"));
  trace.ingest(event({ type: "mcpToolCall", id: "foreign", tool: "retrieve", server: "adaptive_context", status: "failed" }));
  trace.ingest(event({ type: "webSearch", id: "web" }));
  trace.ingest({ method: "error", params: { threadId: "thread", turnId: "turn", error: { message: "quota exhausted" } } });
  expect(trace.counts()).toMatchObject({ unfinishedTools: 1, unexpected: 2, retrievalMs: null, repeatedFileReads: null });
  expect(trace.quotaExhausted).toBe(true);
});

test("native RPC reader rejects malformed JSON and captures evidence without throwing provider strings", async () => {
  const child = Bun.spawn([process.execPath, "-e", 'await Bun.stdin.text();'], {
    stdin: "pipe", stdout: "pipe", stderr: "pipe",
  });
  const quiet = new Codex(child, new Trace("A"), 50, () => {});
  await expect(quiet.initialize()).rejects.toThrow("timeout");
  await quiet.close();
  const malformed = Bun.spawn([process.execPath, "-e", 'console.log("FAKE_PROVIDER_ERROR"); await Bun.sleep(90);'],
    { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  const evidence: object[] = [];
  const parser = new Codex(malformed, new Trace("A"), 500, value => evidence.push(value));
  await expect(parser.initialize()).rejects.toThrow("malformed-telemetry");
  await parser.close();
  expect(evidence).toEqual([{ event: "malformed" }]);
});

test("stdio client handles notifications before the RPC acknowledgement, including native compaction", async () => {
  const script = String.raw`
    import { createInterface } from "node:readline";
    let count = 0;
    const send = value => console.log(JSON.stringify(value));
    for await (const line of createInterface({ input: process.stdin })) {
      const request = JSON.parse(line);
      if (!request.id) continue;
      if (request.method === "initialize") { send({ id: request.id, result: {} }); continue; }
      const threadId = "thread", turnId = "turn-" + ++count;
      const turn = { id: turnId, status: "completed" };
      send({ method: "turn/started", params: { threadId, turn } });
      if (request.method === "thread/compact/start") {
        send({ method: "item/completed", params: { threadId, turnId, item: { id: "compact", type: "contextCompaction" } } });
      }
      const usage = n => ({ totalTokens: 12 * n, inputTokens: 10 * n, outputTokens: 2 * n, cachedInputTokens: 0 });
      send({ method: "thread/tokenUsage/updated", params: { threadId, turnId, tokenUsage: { total: usage(count), last: usage(1) } } });
      send({ method: "turn/completed", params: { threadId, turn } });
      send({ id: request.id, result: request.method === "turn/start" ? { turn } : {} });
    }
  `;
  const child = Bun.spawn([process.execPath, "-e", script], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  const trace = new Trace("A");
  const events: object[] = [];
  const client = new Codex(child, trace, 2_000, event => events.push(event));
  try {
    await client.initialize();
    trace.thread = "thread";
    expect(await client.execute(trace.thread, "sample", "medium")).toBe(true);
    expect(await client.compact(trace.thread)).toBe(true);
    expect(await client.execute(trace.thread, "continue", "medium")).toBe(true);
    expect(trace.usage.result(3)).toMatchObject({ valid: true, observed: { total: 36 } });
    expect(trace.counts().observedCompactions).toBe(1);
    expect(JSON.stringify(events)).not.toContain("sample");
  } finally { await client.close(); }
});

test("retained measurements must reproduce their token breakdown from sanitized JSONL", () => {
  const slot = plan("pilot")[0];
  const run = initialResult(slot, "experiment", 1);
  run.inferenceStarted = true;
  run.isolation = { effectiveSettings: true } as NonNullable<typeof run.isolation>;
  const trace = new Trace("A");
  trace.thread = "thread";
  const count = totals(18, 5, 2);
  const update = trace.ingest({ method: "thread/tokenUsage/updated", params: { threadId: "thread", turnId: "turn",
    tokenUsage: { total: count, last: count } } });
  const end = trace.ingest({ method: "turn/completed", params: { threadId: "thread", turn: { id: "turn", status: "completed" } } });
  const command = trace.ingest({ method: "item/completed", params: { threadId: "thread", turnId: "turn",
    item: { type: "commandExecution", id: "command", status: "completed", command: "cat index.js", exitCode: 0 } } });
  run.trace = trace.counts();
  run.tokens = trace.usage.result(1);
  run.measured = true;
  const header = { event: "attempt", scope: "live", fingerprint: "experiment", slot: slot.id, attempt: 1 };
  const encode = (...rows: object[]) => rows.map(row => JSON.stringify(row)).join("\n");
  const isolation = { event: "isolation", externalWorker: true, localCommandBlocked: true, privateReadDenied: true, externalNetworkDenied: true };
  const bound = { event: "workerBinding", stage: 0, verified: true };
  expect(verifiesMeasurement(run, encode(header, isolation, command, update, end, bound))).toBe(true);
  expect(verifiesMeasurement(run, encode(header, isolation, command, update, end))).toBe(false);
  expect(verifiesMeasurement(run, encode(header, isolation, update, end, bound))).toBe(false);
  expect(verifiesMeasurement(run, encode(header, end))).toBe(false);
  expect(verifiesMeasurement(run, encode({ ...header, scope: "offline" }, update, end))).toBe(false);
  expect(verifiesMeasurement(run, encode(header, { ...update, last: null }, end))).toBe(false);
});

test("fingerprints and evidence prevent incompatible or corrupted attempt reuse", () => {
  const root = scratch();
  const slot = plan("pilot")[0];
  try {
    const settings = options({});
    const pinned = manifest(settings, "sha256:" + "a".repeat(64), "offline-test");
    expect(acoRelease().digest["cli.ts"]).toHaveLength(64);
    register(root, pinned);
    expect(() => register(root, manifest({ ...settings, maxTools: 99 }, pinned.imageID, pinned.versions))).toThrow("Incompatible");
    const dispose = lock(root, false);
    expect(() => lock(root, false)).toThrow("locked");
    dispose();
    const draft = newAttempt(root, slot, pinned.fingerprint, 1, "aco-rw-test");
    draft.markInference();
    expect(attempts(root, slot, pinned.fingerprint)[0].result).toMatchObject({ status: "incomplete", inferenceStarted: true });
    finalize(draft.directory, draft.result);
    expect(attempts(root, slot, pinned.fingerprint)[0].pending).toBeNull();
    expect(() => attempts(root, slot, "other")).toThrow("verification");
    writeFileSync(join(draft.directory, "codex.sanitized.jsonl"), "{}\n");
    expect(() => attempts(root, slot, pinned.fingerprint)).toThrow("verification");
    expect(() => rootDirectory(import.meta.dir)).toThrow();
  } finally { rmSync(root, { recursive: true }); }
});

test("pricing distinguishes routed cache cost and zero-cache normalization", () => {
  expect(cost({ input: 100, cached: 60, output: 10, total: 110 }, pricing))
    .toEqual({ observed: .0003, normalized: .00048 });
  expect(cost({ input: 100, cached: 0, output: 10, total: 110 }, null))
    .toEqual({ observed: null, normalized: null });
  expect(() => options({ ACO_RW_MAX_TOOLS: "0" })).toThrow("budget");
  expect(() => options({ ACO_INPUT_USD_PER_MTOK: "3" })).toThrow("pricing");
});

test("statistics pair identical task inputs, keep failed attempts and reject unavailable cost per success", () => {
  const [a, b] = plan("pilot");
  const baseline = initialResult(a, "cohort", 1), treatment = initialResult(b, "cohort", 1);
  const measurement = (run: typeof baseline, input: number, passed: boolean) => ({ ...run, fixtureHash: "equal",
    measured: true, inferenceStarted: true, success: passed, wallMs: 100, status: passed ? "completed" as const : "failed" as const,
    tokens: { ...run.tokens, observed: { input, cached: 2, output: 10, total: input + 10 }, valid: true } });
  const control = measurement(baseline, 90, true);
  const failed = measurement(treatment, 140, false);
  const incomplete = { ...baseline, inferenceStarted: true };
  const [overall] = statistics([{ slot: a, attempts: [incomplete, control] }, { slot: b, attempts: [failed] }], pricing);
  expect(overall.pairs[0].percent.totalTokens).toBe(50);
  expect(overall.groups[0].costPerSuccessfulTask).toBeNull();
  expect(overall.groups[0]).toMatchObject({ attempts: 2, started: 2, successes: 1, failedAttempts: 1, retries: 1, finalSuccesses: 1, successRate: .5 });
  expect(overall.successfulPairs).toHaveLength(0);
  const [bothPass] = statistics([{ slot: a, attempts: [control] }, { slot: b, attempts: [{ ...failed, success: true, status: "completed" }] }], pricing);
  expect(bothPass.successfulPairs).toHaveLength(1);
  expect(bothPass.successfulDifferences.totalTokens?.median).toBe(50);
  expect(overall.groups[1].correctnessFailed).toBe(1);
  const [mismatch] = statistics([{ slot: a, attempts: [control] }, { slot: b, attempts: [{ ...failed, fixtureHash: "different" }] }], pricing);
  expect(mismatch.pairs).toHaveLength(0);
});

test("README generator refuses offline evidence and records empty slots in ordinary reports", () => {
  const root = scratch();
  try {
    const pinned = manifest(options({}), "sha256:" + "b".repeat(64), "offline-test");
    expect(report(root, "pilot", pinned).measuredLivePairs).toBe(0);
    expect(readFileSync(join(root, "reports", "pilot", "comparison.md"), "utf8")).toContain("unstarted");
    expect(() => report(root, "pilot", pinned, true)).toThrow("full 80-run cohort");
  } finally { rmSync(root, { recursive: true }); }
});

test("Docker external worker mounts only the public workspace and read-only treatment skill; controller uses HTTP MCP", async () => {
  const { workerArgs, externalConfig, turnOptions, bound, controllerEnv } = await import("../external");
  const paths = { home: "/private/benchmark/home", work: "/private/benchmark/work",
    state: "/private/benchmark/home/.codex", bundle: "/private/benchmark/aco", bun: process.execPath };
  const config = options({ ACO_RW_IMAGE: "sha256:" + "a".repeat(64) });
  for (const arm of ["A", "B"] as const) {
    const args = workerArgs(config, "aco-rw-test", paths, arm);
    expect(args).toContain("none");
    expect(args).toContain("--read-only");
    expect(args).toContain("no-new-privileges");
    expect(args).not.toContain("--privileged");
    expect(args.filter(arg => arg.startsWith("type=bind,")).length).toBe(arm === "A" ? 1 : 2);
    expect(args.join(" ")).not.toContain(paths.state);
    expect(args.join(" ")).not.toContain(paths.bundle);
    expect(args.join(" ")).not.toContain("OPENAI_API_KEY");
  }
  const configA = externalConfig("A", paths);
  const configB = externalConfig("B", paths, "http://127.0.0.1:12345/mcp");
  expect(configA).not.toContain("mcp_servers");
  expect(configB).toContain('bearer_token_env_var = "ACO_MCP_BEARER"');
  expect(configB).not.toContain("command =");
  expect(() => externalConfig("B", paths, "https://external.example/mcp")).toThrow();
  expect(controllerEnv(paths, false, true)).not.toHaveProperty("OPENAI_API_KEY");
  expect(bound({ environments: turnOptions.environments })).toBe(true);
  expect(bound({ environments: [] })).toBe(false);
  expect(turnOptions.sandboxPolicy).toEqual({ type: "externalSandbox", networkAccess: "restricted" });
});

test("MCP transport forwards unchanged release requests and rejects all non-default tools", async () => {
  const { createMcpTransport, allowedMcpRequest } = await import("../mcp-bridge");
  const { installAco } = await import("../aco");
  const root = scratch();
  const paths = { home: join(root, "home"), state: join(root, "home/.codex"), work: join(root, "work"),
    bundle: join(root, "aco"), bun: process.execPath };
  mkdirSync(paths.state, { recursive: true });
  mkdirSync(paths.work);
  installAco(acoRelease().files, paths.bundle, paths.home);
  const transport = createMcpTransport(paths);
  try {
    const request = (id: number, method: string, params?: object) => ({ jsonrpc: "2.0", id, method, params });
    const init = await transport.dispatch(request(1, "initialize", { protocolVersion: "2025-11-25" }));
    expect(init.result.serverInfo.version).toBe("1.0.0");
    expect(await transport.dispatch({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    const tools = await transport.dispatch(request(2, "tools/list"));
    expect(tools.result.tools.map((t: any) => t.name).sort()).toEqual(["checkpoint", "evidence_page", "remember", "retrieve"]);
    const forbidden = request(3, "tools/call", { name: "erase", arguments: {} });
    expect(allowedMcpRequest(forbidden)).toBe(false);
    await expect(transport.dispatch(forbidden)).rejects.toThrow("MCP request refused");
    const marker = "Benchmark transport preserves exact evidence";
    const remembered = await transport.dispatch(request(4, "tools/call", { name: "remember", arguments: {
      task: "transport", step: 1, category: "critical", finding: marker, source: "synthetic:1", importance: 10, verification: "verified" } }));
    expect(remembered.result.isError).not.toBe(true);
    const retrieved = await transport.dispatch(request(5, "tools/call", { name: "retrieve", arguments: { task: "transport", query: "transport", limit: 6000 } }));
    expect(JSON.stringify(retrieved.result.content)).toContain(marker);
  } finally { await transport.close(); rmSync(root, { recursive: true, force: true }); }
});

test("worker network boundary ignores sysfs control files but rejects active interfaces, addresses and routes", async () => {
  const { networkBoundary, boundaryFailure } = await import("../worker-boundary");
  // The successful standalone Docker probe reported down tunnel devices and bonding_masters.
  const files: Record<string, string> = {
    "/sys/class/net/lo/flags": "0x9\n",
    "/sys/class/net/gre0/flags": "0x80\n",
    "/sys/class/net/erspan0/flags": "0x1002\n",
    "/proc/net/route": "Iface\tDestination\tGateway\n",
    "/proc/net/ipv6_route": "000000000 00 000000000 00 000000000 00000000 00000000 00000000 00200002 lo\n",
  };
  const fs = {
    readdirSync: (_: string) => ["bonding_masters", "lo", "gre0", "erspan0"],
    statSync: (path: string) => ({ isDirectory: () => !path.endsWith("/bonding_masters") }),
    readFileSync: (path: string, _encoding: "utf8") => {
      if (!Object.hasOwn(files, path)) throw Object.assign(Error("missing"), { code: "ENOENT" });
      return files[path];
    },
  };
  const addresses = { lo: [{ address: "127.0.0.1", internal: true }, { address: "::1", internal: true }] };
  // Execute the exact serialized code that the Docker worker receives, not a second implementation.
  const check = new Function("return (" + networkBoundary.toString() + ")")() as typeof networkBoundary;
  expect(check(fs, addresses)).toBe(true);
  expect(check(fs, { ...addresses, gre0: [{ address: "192.0.2.1", internal: false }] })).toBe(false);
  files["/sys/class/net/gre0/flags"] = "0x81";
  expect(check(fs, addresses)).toBe(false);
  files["/sys/class/net/gre0/flags"] = "0x80";
  files["/proc/net/route"] += "gre0 00000000 00000000\n";
  expect(check(fs, addresses)).toBe(false);
  files["/proc/net/route"] = "Iface\tDestination\tGateway\n";
  files["/proc/net/ipv6_route"] += "000000000 00 gre0\n";
  expect(check(fs, addresses)).toBe(false);
  delete files["/proc/net/ipv6_route"];
  expect(check(fs, addresses)).toBe(true);
  files["/sys/class/net/lo/flags"] = "0x8";
  expect(check(fs, addresses)).toBe(false);
  files["/sys/class/net/lo/flags"] = "invalid";
  expect(() => check(fs, addresses)).toThrow("Invalid interface flags");
  expect(boundaryFailure(95, "", true)).toBe("worker-network-inventory");
  expect(boundaryFailure(96, "", true)).toBe("worker-network-policy");
  expect(boundaryFailure(0, "DOCKER_WORKER_OK\n", true)).toBeNull();
  expect(boundaryFailure(0, "DOCKER_WORKER_OK\n", false)).toBe("worker-write-receipt");
  expect(boundaryFailure(0, "", true)).toBe("worker-probe-receipt");
  expect(boundaryFailure(null, "", true)).toBe("worker-probe-timeout");
});

test("fresh preflight completes only after verified isolation; recovered pending runs remain interrupted", () => {
  const [a, b] = plan("pilot");
  const make = (slot: typeof a) => {
    const result = initialResult(slot, "fingerprint", 1);
    expect(result.reason).toBeNull();
    result.isolation = { effectiveSettings: true, configLayers: 2, skill: slot.arm === "B",
      mcpTools: slot.arm === "B" ? ["checkpoint", "evidence_page", "remember", "retrieve"] : [],
      privateReadDenied: true, workspaceWriteAllowed: true, externalNetworkDenied: true,
      loopbackAllowed: true, shellSecretEnvironmentExcluded: true, localCommandBlocked: true, externalWorker: true };
    return result;
  };
  const baseline = make(a);
  settlePreflight(baseline);
  expect(baseline.status).toBe("completed");
  expect(baseline.reason).toBeNull();
  const treatment = make(b);
  settlePreflight(treatment);
  expect(treatment.status).toBe("incomplete");
  expect(treatment.reason).toBe("isolation:aco-round-trip");
  const verified = make(b);
  verified.isolation!.acoRoundTrip = true;
  settlePreflight(verified);
  expect(verified.status).toBe("completed");
  const failed = make(a);
  failed.reason = "isolation:worker-cleanup";
  settlePreflight(failed);
  expect(failed.status).toBe("incomplete");
  expect(failed.reason).toBe("isolation:worker-cleanup");
  const root = scratch();
  try {
    const pending = newAttempt(root, a, "fingerprint", 1, "aco-rw-interrupted");
    expect(pending.result.reason).toBeNull();
    pending.markInference();
    const restored = attempts(root, a, "fingerprint")[0].result;
    expect(restored.reason).toBe("interrupted");
    expect(restored.status).toBe("incomplete");
    expect(restored.inferenceStarted).toBe(true);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("Codex compaction context estimates do not inflate usage or make a missing metered turn valid", () => {
  const measured = totals(100, 20, 5);
  const estimate = { ...totals(0, 0, 0), totalTokens: 7300, cacheWriteInputTokens: 0, reasoningOutputTokens: 0 };
  const usage = new Usage();
  usage.accept("stage-a", { total: measured, last: measured });
  usage.complete("stage-a");
  usage.accept("compact", { total: measured, last: estimate });
  expect(usage.malformed).toBe(false);
  expect(usage.observed).toEqual({ input: 100, cached: 20, output: 5, total: 105 });
  usage.accept("compact", { total: totals(125, 20, 8), last: totals(25, 0, 3) });
  usage.accept("compact", { total: totals(125, 20, 8), last: estimate });
  usage.complete("compact");
  usage.accept("stage-b", { total: totals(175, 50, 18), last: totals(50, 30, 10) });
  usage.complete("stage-b");
  expect(usage.result(3)).toMatchObject({ valid: true, missingTurns: 0,
    observed: { input: 175, cached: 50, output: 18, total: 193 } });

  const missing = new Usage();
  missing.accept("stage-a", { total: measured, last: measured });
  missing.complete("stage-a");
  missing.accept("compact", { total: measured, last: estimate });
  missing.complete("compact");
  expect(missing.result(2)).toMatchObject({ valid: false, missingTurns: 1, malformed: false });

  for (const [total, last] of [
    [totals(101, 20, 5), estimate], [measured, null],
    [measured, { ...estimate, outputTokens: 1 }], [measured, { ...estimate, cacheWriteInputTokens: undefined }],
    [totals(99, 20, 5), estimate]
  ]) {
    const invalid = new Usage();
    invalid.accept("stage-a", { total: measured, last: measured });
    invalid.accept("compact", { total, last });
    expect(invalid.malformed).toBe(true);
  }
  const trace = new Trace("A");
  trace.thread = "thread";
  trace.ingest({ method: "thread/tokenUsage/updated", params: { threadId: "thread", turnId: "stage-a",
    tokenUsage: { total: measured, last: measured } } });
  const receipt = trace.ingest({ method: "thread/tokenUsage/updated", params: { threadId: "thread", turnId: "compact",
    tokenUsage: { total: measured, last: estimate } } });
  expect(receipt).toMatchObject({ event: "thread/tokenUsage/updated", total: { input: 100, cached: 20, output: 5, total: 105 },
    last: null, contextEstimateTokens: 7300 });
  expect(trace.usage.malformed).toBe(false);
});

test("model override binds the native controller, manifest and pricing to one explicit model", async () => {
  const { externalConfig } = await import("../external");
  const env = { ACO_RW_MODEL: "gpt-6.2-sol", ACO_PRICE_MODEL: "gpt-6.2-sol",
    ACO_INPUT_USD_PER_MTOK: "2", ACO_CACHED_USD_PER_MTOK: "0.10", ACO_OUTPUT_USD_PER_MTOK: "10",
    ACO_PRICE_SOURCE: "https://developers.openai.com/api/docs/models/gpt-6.2-sol",
    ACO_PRICE_EFFECTIVE_DATE: "2026-12-29" };
  const settings = options(env);
  expect(settings.model).toBe("gpt-6.2-sol");
  expect(settings.pricing?.model).toBe(settings.model);
  expect(() => options({ ...env, ACO_PRICE_MODEL: "gpt-5.6-sol" })).toThrow("ACO_PRICE_MODEL");
  expect(() => options({ ...env, ACO_PRICE_MODEL: undefined })).toThrow("ACO_PRICE_MODEL");
  expect(() => options({ ACO_RW_MODEL: 'gpt-6.2-sol\n' })).toThrow("Invalid benchmark model");
  const paths = { home: "/private/home", state: "/private/home/.codex", work: "/private/work", bundle: "/private/aco", bun: process.execPath };
  expect(externalConfig("A", paths, undefined, settings.model)).toContain('model = "gpt-6.2-sol"');
  const image = "sha256:" + "c".repeat(64);
  const next = manifest(settings, image, "offline-test");
  expect(next.model).toBe(settings.model);
  expect(next.config.model).toBe(settings.model);
  expect(next.fingerprint).not.toBe(manifest(options({}), image, "offline-test").fingerprint);
  expect(() => manifest({ ...settings, model: "gpt-5.6-sol" }, image, "offline-test")).toThrow("Pricing model differs");
});

test("provider failures retain safe categories without persisting upstream messages or credentials", async () => {
  const { classifyProviderError } = await import("../trace");
  expect(classifyProviderError({ codexErrorInfo: "usageLimitExceeded" })).toBe("quota");
  expect(classifyProviderError({ codexErrorInfo: "modelNotFound" })).toBe("provider-model-unavailable");
  expect(classifyProviderError({ message: "The model is not supported when using Codex with a ChatGPT account." })).toBe("provider-model-unavailable");
  expect(classifyProviderError({ codexErrorInfo: "unauthorized" })).toBe("provider-authentication");
  const trace = new Trace("A"); trace.thread = "thread";
  const receipt = trace.ingest({ method: "error", params: { threadId: "thread", turnId: "turn", willRetry: false,
    error: { codexErrorInfo: "unauthorized", message: "Bearer FAKE_SECRET" } } });
  expect(trace.providerFailure).toBe("provider-authentication");
  expect(receipt).toMatchObject({ providerErrorKind: "provider-authentication" });
  expect(JSON.stringify(receipt)).not.toContain("FAKE_SECRET");
});
