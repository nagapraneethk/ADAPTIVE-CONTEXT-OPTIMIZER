import { randomUUID } from "node:crypto";
import type { Options } from "./config";

export const imagePattern = /^(?:sha256:[a-f0-9]{64}|[a-zA-Z0-9_.:/-]+@sha256:[a-f0-9]{64})$/;
export const pathEnv = "/usr/local/bin:/usr/bin:/bin:/opt/bun/bin";
export function dockerEnv(withKey = false) {
  // Use the caller's Docker context, but do not pass provider credentials to non-inference subprocesses.
  const env: Record<string, string | undefined> = {};
  for (const name of ["PATH", "HOME", "USER", "LOGNAME", "DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG",
    "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH", "XDG_RUNTIME_DIR", "SSH_AUTH_SOCK"]) env[name] = process.env[name];
  if (withKey) env.OPENAI_API_KEY = process.env.OPENAI_API_KEY;
  return env;
}
export function mount(host: string, target: string, readOnly = false) {
  if (!host.startsWith("/") || /[,\r\n]/.test(host)) throw Error("Invalid container mount path");
  return ["--mount", `type=bind,src=${host},dst=${target}${readOnly ? ",readonly" : ""}`];
}
export const containerName = () => "aco-rw-" + randomUUID();
export function containerArgs(config: Options, name: string, network: "none" | "bridge") {
  if (!imagePattern.test(config.image)) throw Error("ACO_RW_IMAGE must pin a locally available image digest");
  return ["docker", "run", "--rm", "-i", "--pull=never", "--name", name,
    "--network", network, "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
    "--pids-limit", "256", "--memory", "2g", "--cpus", "2", "--tmpfs", "/tmp:rw,nosuid,nodev,size=128m",
    "--user", `${process.getuid?.() ?? 1000}:${process.getgid?.() ?? 1000}`,
    "--env", `PATH=${pathEnv}`, "--env", "LANG=C.UTF-8"];
}
export async function removeContainer(name: string) {
  if (!/^aco-rw-[a-f0-9-]{36}$/.test(name)) throw Error("Invalid retained container identity");
  const proc = Bun.spawn(["docker", "rm", "-f", name], { env: dockerEnv(), stdout: "ignore", stderr: "ignore" });
  const timer = setTimeout(() => proc.kill("SIGKILL"), 10_000);
  try { await proc.exited; } finally { clearTimeout(timer); }
}
export async function capture(args: string[], timeoutMs: number, env = dockerEnv(), payload?: string, name?: string) {
  const proc = Bun.spawn(args, { env, stdin: payload === undefined ? "ignore" : new Blob([payload]),
    stdout: "pipe", stderr: "ignore" });
  let expired = false;
  const timer = setTimeout(() => { expired = true; proc.kill("SIGKILL"); }, timeoutMs);
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for await (const chunk of proc.stdout) {
      bytes += chunk.length;
      if (bytes > 1_000_000) { expired = true; proc.kill("SIGKILL"); break; }
      chunks.push(chunk);
    }
    const status = await proc.exited;
    return { status: expired ? null : status, text: Buffer.concat(chunks).toString() };
  } finally {
    clearTimeout(timer);
    if (expired && name) await removeContainer(name);
  }
}

export async function inspect(config: Options) {
  if (!imagePattern.test(config.image)) throw Error("ACO_RW_IMAGE must pin a locally available image digest");
  if (!Bun.which("docker")) throw Error("Docker executable is unavailable");
  const image = await capture(["docker", "image", "inspect", "--format", "{{.Id}}", config.image], 15_000);
  const imageID = image.text.trim();
  if (image.status !== 0 || !imagePattern.test(imageID)) throw Error("Pinned runtime image is unavailable locally");
  const name = containerName();
  const base = containerArgs(config, name, "none");
  const versions = await capture([...base, "--entrypoint", "/bin/sh", config.image, "-c",
    "test -x /usr/bin/timeout && codex --version && bun --version"], 20_000, dockerEnv(), undefined, name);
  if (versions.status !== 0) throw Error("Runtime image version probe failed");
  return { imageID, versions: versions.text.trim() };
}
