import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { finalPrompt, verifyAnswer, type Strategy } from "./benchmark";
import { usage } from "./codex";

const [model, control = "selective", rawRepeats = "1"] = process.argv.slice(2);
const repeats = Number(rawRepeats);
if (!model || !/^[\w.-]+$/.test(model) || !["selective", "retrieval"].includes(control)
    || !Number.isInteger(repeats) || repeats < 1 || repeats > 10) {
  console.error("Usage: bun live-benchmark.ts <pinned-model> [selective|retrieval] [1-10 repeats]");
  process.exit(2);
}

async function run(strategy: Strategy, cwd: string) {
  const start = performance.now();
  const child = Bun.spawn(["codex", "exec", "--ephemeral", "--json", "--sandbox", "read-only",
    "--skip-git-repo-check", "--model", model, "-"], {
    cwd, stdin: new Blob([finalPrompt(strategy)]), stdout: "pipe", stderr: "pipe",
  });
  const timer = setTimeout(() => child.kill(), 120000);
  try {
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
    ]);
    const result = await usage(Readable.from([stdout]));
    let answer = "";
    for (const line of stdout.split("\n")) {
      try {
        const event = JSON.parse(line);
        if (event.type === "item.completed" && event.item?.type === "agent_message") answer = event.item.text;
      } catch { /* Usage reports invalid event lines. */ }
    }
    return { strategy, exitCode, elapsedMs: performance.now() - start, ...result,
      passed: exitCode === 0 && result.complete && result.tools === 0 && verifyAnswer(answer),
      initializationRefused: /operation not permitted|permission denied/i.test(stderr) };
  } finally { clearTimeout(timer); }
}

const cwd = mkdtempSync(join(tmpdir(), "adaptive-context-live-"));
try {
  const runs = [];
  for (let index = 0; index < repeats; index++) {
    const order = index % 2 ? ["hybrid", control] : [control, "hybrid"];
    for (const strategy of order) runs.push(await run(strategy as Strategy, cwd));
    if (runs.some((result) => !result.measured)) break;
  }
  console.log(JSON.stringify({ model, scope: "final inference after 100 synthetic operations", runs }, null, 2));
  if (runs.some((result) => !result.passed)) process.exitCode = 1;
} finally { rmSync(cwd, { recursive: true, force: true }); }
