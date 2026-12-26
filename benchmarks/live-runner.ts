import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { usage } from "../codex";
export const sha256 = (text: string | Uint8Array) => createHash("sha256").update(text).digest("hex");
export async function infer(model: string, prompt: string, cwd: string, mode: "read-only" | "workspace-write" = "read-only") {
  const start = performance.now();
  const child = Bun.spawn(["codex", "-a", "never", "exec", "--ignore-user-config", "--no-read-memories",
    "--no-subagents", "--web-search", "disabled", "--effort", "low", "--ephemeral", "--json",
    "--sandbox", mode, "--skip-git-repo-check", "--model", model, "-"], {
    cwd, stdin: new Blob([prompt]), stdout: "pipe", stderr: "pipe",
  });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; child.kill(); }, 120000);
  try {
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
    ]);
    const result = await usage(Readable.from([stdout]));
    let answer = "";
    const commands: { command: string; exitCode: number | null; status: string }[] = [];
    let unexpectedTools = 0;
    let fileChanges = 0;
    for (const line of stdout.split("\n")) {
      try {
        const event = JSON.parse(line);
        if (event.type !== "item.completed") continue;
        const item = event.item;
        if (item?.type === "agent_message") answer = item.text;
        if (item?.type === "command_execution") commands.push({command: item.command, exitCode: item.exit_code, status: item.status});
        if (item?.type === "file_change") fileChanges++;
        if (["mcp_tool_call", "web_search", "collab_tool_call", "dynamic_tool_call"].includes(item?.type)
          || (item?.type === "file_change" && mode === "read-only")) unexpectedTools++;
      } catch { /* usage marks invalid JSON */ }
    }
    return { ...result, exitCode, elapsedMs: performance.now() - start, timedOut,
      promptBytes: Buffer.byteLength(prompt), promptSha256: sha256(prompt), answer, commands, unexpectedTools, fileChanges,
      initializationRefused: /operation not permitted|permission denied/i.test(stderr) };
  } finally { clearTimeout(timer); }
}
export function publicRun(run: Awaited<ReturnType<typeof infer>>) {
  const { answer, commands, ...metrics } = run;
  return { ...metrics, commandCount: commands.length, commandFailures: commands.filter(c => c.exitCode !== 0 || c.status !== "completed").length };
}
