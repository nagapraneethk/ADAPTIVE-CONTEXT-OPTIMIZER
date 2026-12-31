import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configText, type Paths } from "./config";
import { installAco, acoRelease } from "./aco";
import { Codex } from "./codex";
import { Trace } from "./trace";
import { probeAco, verifyIsolation } from "./preflight";
import { tasks, plan, type Arm } from "./tasks";
import { prepare, gradeCases, groupsFor } from "./verification";
import { observe } from "./probe";

export async function nativeOfflineProbe(arm: Arm) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "aco-rw-config-")));
  const home = join(root, "home");
  const paths: Paths = { home, state: join(home, ".codex"), work: join(root, "work"),
    bundle: join(root, "aco"), bun: process.execPath };
  try {
    mkdirSync(paths.state, { recursive: true });
    mkdirSync(paths.work);
    writeFileSync(join(paths.state, "config.toml"), configText(arm, paths), { mode: 0o600 });
    if (arm === "B") installAco(acoRelease().files, paths.bundle, paths.home);
    const child = Bun.spawn(["codex", "app-server", "--stdio", "--strict-config"], {
      cwd: paths.work, env: { PATH: process.env.PATH, HOME: paths.home, CODEX_HOME: paths.state,
        TMPDIR: root, LANG: "C" }, stdin: "pipe", stdout: "pipe", stderr: "pipe",
    });
    const client = new Codex(child, new Trace(arm), 25_000, () => {});
    try {
      await client.initialize();
      const isolation = await verifyIsolation(client, arm, paths, false);
      return { ...isolation, nativeAcoRoundTrip: arm === "B" ? await probeAco(client) : null };
    } finally { await client.close(); }
  } finally { rmSync(root, { force: true, recursive: true }); }
}

export async function offline() {
  const root = mkdtempSync(join(tmpdir(), "aco-rw-offline-"));
  try {
    const sourceChecks = [];
    for (const task of tasks) {
      const work = join(root, task.id);
      prepare(work, task);
      // Only immutable and independently hash-verified upstream bytes are loaded on the host.
      const groups = [];
      for (const [name, checks] of groupsFor(task)) {
        groups.push({ name, ...gradeCases(checks, await observe(work, checks)) });
      }
      sourceChecks.push({ task: task.id, groups, pass: groups[0].passed < groups[0].total &&
        (task.id === "shared-ranking" || groups[1].passed < groups[1].total) && groups[2].passed === groups[2].total });
    }
    const isolation = await Promise.allSettled([nativeOfflineProbe("A"), nativeOfflineProbe("B")]);
    const configChecks = isolation.map((result, index) => ({ arm: index === 0 ? "A" : "B",
      status: result.status === "fulfilled" ? "verified" : "unavailable",
      ...(result.status === "fulfilled" ? result.value : { reason: String(result.reason?.message ?? "offline preflight failed") }) }));
    const schedules = { pilot: plan("pilot").length, extended: plan("extended").length, full: plan("full").length };
    return { evidence: "offline", sources: sourceChecks, schedules, isolation: configChecks,
      passed: sourceChecks.every(row => row.pass) && isolation.every(result => result.status === "fulfilled") };
  } finally { rmSync(root, { force: true, recursive: true }); }
}
