import { join } from "node:path";
import { existsSync, mkdirSync } from "node:fs";
import { acoRelease } from "./aco";
import { bunVersion, checkAuth, codexVersion, options, type Options } from "./config";
import { containerName, inspect, removeContainer } from "./container";
import { initialResult, isolatedCases, runSlot } from "./execution";
import { offline } from "./offline";
import { attempts, finalize, lock, manifest, newAttempt, read, register, rootDirectory } from "./records";
import { report, publishReadme } from "./report";
import { plan, tasks, type Cohort } from "./tasks";
import { gradeCases, groupsFor } from "./verification";

const usage = `Usage: bun benchmarks/real-world/main.ts <command>
  offline
  plan <pilot|extended|full>
  preflight
  run <pilot|extended|full> --approve-live [--recover] [--retry-incomplete]
  report <pilot|extended|full> [--readme] [--publish-readme]
`;
const [command, name, ...flags] = Bun.argv.slice(2);
const cohort = (): Cohort => {
  if (name === "pilot" || name === "extended" || name === "full") return name;
  throw Error(usage);
};
const emit = (value: any) => console.log(JSON.stringify(value, null, 2));

async function runtime(config: Options) {
  const controller = Bun.which("codex");
  if (!controller || Bun.spawnSync([controller, "--version"]).stdout.toString().trim() !== `codex-cli ${codexVersion}`)
    throw Error("Host controller must be Codex " + codexVersion);
  const value = await inspect(config);
  if (value.versions !== `codex-cli ${codexVersion}\n${bunVersion}`) throw Error("Runtime image must contain exactly the pinned Codex and Bun versions");
  return manifest(config, value.imageID, value.versions);
}

async function preflight(config: Options, root: string, pinned: ReturnType<typeof manifest>) {
    const fixtures = acoRelease().files;
    const slotPlan = plan("pilot").slice(0, 2);
    const preflight = [];
    for (const slot of slotPlan) {
      const task = tasks.find(entry => entry.id === slot.task)!;
      const container = containerName();
      const directory = join(root, "preflight", container);
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      const result = initialResult(slot, pinned.fingerprint, 1);
      await runSlot(config, slot, task, directory, container, result, fixtures, () => {}, false);
      const regression = groupsFor(task)[2][1];
      const grader = gradeCases(regression, await isolatedCases(config, join(directory, "work"), regression).catch(() => null));
      finalize(directory, result);
      preflight.push({ arm: slot.arm, status: result.status, isolation: result.isolation, reason: result.reason, grader });
    }
    emit(preflight);
    return preflight.every(row => row.status === "completed" && row.isolation && row.grader.valid && row.grader.passed === row.grader.total);
  }

async function main() {
  if (Bun.version !== bunVersion) throw Error("Use Bun " + bunVersion);
  if (command === "offline" && !name) {
    const result = await offline();
    emit(result);
    return result.passed ? 0 : 1;
  }
  if (command === "plan" && !flags.length) { emit(plan(cohort())); return 0; }
  if (command === "run" && !flags.includes("--approve-live")) throw Error("Live inference requires --approve-live");
  const config = options();
  if (command === "preflight" && !name) {
    const root = rootDirectory(config.output);
    const pinned = await runtime(config);
    const unlock = lock(root, false);
    try { return await preflight(config, root, pinned) ? 0 : 1; }
    finally { unlock(); }
  }
  if (command === "report" && flags.every(flag => ["--readme", "--publish-readme"].includes(flag))) {
    const selected = cohort();
    const root = rootDirectory(config.output);
    const stored = read(join(root, "manifest.json"));
    const current = manifest({ ...config, ...stored.config }, stored.imageID, stored.versions);
    if (JSON.stringify(current) !== JSON.stringify(stored)) throw Error("Report inputs differ from the retained experiment");
    const unlock = lock(root, false);
    try {
      const publish = flags.includes("--publish-readme");
      const summary = report(root, selected, stored, flags.includes("--readme") || publish);
      if (publish) publishReadme(root, summary);
      emit({ cohort: selected, paired: summary.measuredLivePairs, report: join(root, "reports", selected, "comparison.md") });
      return 0;
    } finally { unlock(); }
  }
  if (command !== "run" || flags.some(flag => !["--approve-live", "--recover", "--retry-incomplete"].includes(flag))) throw Error(usage);
  const selected = cohort();
  const slots = plan(selected);
  const root = rootDirectory(config.output);
  const pinned = await runtime(config);
  checkAuth(config);
  const unlock = lock(root, flags.includes("--recover"));
  let interrupted = false;
  const interrupt = () => { interrupted = true; };
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", interrupt);
  let status = 0;
  try {
    register(root, pinned);
    // Credential-free preflight must pass both arms before *any* new model requests.
    if (!await preflight(config, root, pinned)) throw Error("Docker external worker preflight failed; no live inference started");
    const bundled = acoRelease().files;
    // Verify every reusable attempt before starting inference on any remaining slot.
    const retained = slots.map(slot => attempts(root, slot, pinned.fingerprint));
    for (const [index, slot] of slots.entries()) {
      if (interrupted) { status = 130; break; }
      const history = retained[index];
      const prior = history.at(-1);
      if (prior && !existsSync(join(prior.directory, "result.json"))) {
        if (!flags.includes("--recover")) throw Error("Interrupted attempt found. Run with --recover.");
        if (prior.pending) await removeContainer(prior.pending.name);
        finalize(prior.directory, prior.result);
      }
      const retry = prior && (["quota", "incomplete"].includes(prior.result.status) ||
        (!prior.result.measured && prior.result.status === "completed")) && flags.includes("--retry-incomplete");
      if (prior?.result.status === "quota" && !retry) { status = 1; break; }
      if (prior && !retry) continue;
      const task = tasks.find(entry => entry.id === slot.task)!;
      const container = containerName();
      const { directory, result, markInference } = newAttempt(root, slot, pinned.fingerprint, (prior?.result.attempt ?? 0) + 1, container);
      try { await runSlot(config, slot, task, directory, container, result, bundled, markInference, true); }
      finally { finalize(directory, result); }
      console.error(`${index + 1}/${slots.length} ${slot.id} ${result.status} ${result.reason ?? ""}`);
      if (result.status === "quota" || result.reason?.startsWith("provider-") || (!result.inferenceStarted && result.reason)) { status = 1; break; }
      if (interrupted) { status = 130; break; }
    }
    const summary = report(root, selected, pinned);
    if (summary.rows.some(row => !row.attempts.length || !row.attempts.at(-1)?.measured ||
        row.attempts.at(-1)?.status !== "completed" || !row.attempts.at(-1)?.success)) status ||= 1;
    return status;
  } finally {
    process.removeListener("SIGINT", interrupt);
    process.removeListener("SIGTERM", interrupt);
    unlock();
  }
}
try { process.exitCode = await main(); }
catch (error) {
  // Lower-level model/provider text never crosses the live runner's sanitized error boundary.
  console.error(error instanceof Error ? error.message : "Benchmark command failed");
  process.exitCode = 1;
}
