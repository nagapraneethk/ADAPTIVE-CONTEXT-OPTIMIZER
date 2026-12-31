import {queuedOutputTokenLimit} from "../../v1.1/batching";
import { networkBoundary, boundaryFailure } from "./worker-boundary";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { installAco } from "./aco";
import { bunVersion, codexVersion, configText, effort, features, model, type Options, type Paths } from "./config";
import { capture, containerArgs, dockerEnv, mount, removeContainer } from "./container";
import { startBridge } from "./mcp-bridge";
import { inventory } from "./workspace";
import { toolsFor } from "./trace";
import type { Arm } from "./tasks";
import type { Codex } from "./codex";

export const workerId = "bench-worker";
export const workerWork = "/work";
export const threadEnvironments = [{ environmentId: workerId, cwd: workerWork, runtimeWorkspaceRoots: [workerWork] }];
export const turnOptions = { environments: threadEnvironments, cwd: workerWork, approvalPolicy: "never",
  sandboxPolicy: { type: "externalSandbox", networkAccess: "restricted" } };
const workerSkill = "/session/.agents/skills/adaptive-context-optimizer";
export function stageRoot() {
  const path = join(homedir(), "ACO-Benchmark-Temp");
  mkdirSync(path, { recursive: true, mode: 0o700 });
  const stat = lstatSync(path);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || stat.mode & 0o077)
    throw Error("External worker staging root must be private (0700)");
  return realpathSync(path);
}
export function createStage() { return mkdtempSync(join(stageRoot(), "aco-stage-")); }
export function copyTree(source: string, target: string) {
  const before = inventory(source);
  cpSync(source, target, { recursive: true, errorOnExist: true, force: false });
  if (JSON.stringify(before) !== JSON.stringify(inventory(target))) throw Error("Staged worktree mismatch");
  return before;
}
export function workerArgs(settings: Options, name: string, paths: Paths, arm: Arm) {
  return [...containerArgs(settings, name, "none").slice(1),
    "--tmpfs", "/session:rw,nosuid,nodev,size=64m,mode=1777",
    ...mount(paths.work, workerWork),
    ...(arm !== "A" ? mount(join(paths.home, ".agents/skills/adaptive-context-optimizer"), workerSkill, true) : []),
    "--workdir", workerWork, "--env", "HOME=/session", "--env", "CODEX_HOME=/session/.codex",
    "--entrypoint", "/usr/local/bin/codex", settings.image, "exec-server", "--listen", "stdio"];
}
export function externalConfig(arm: Arm, paths: Paths, mcpUrl?: string, selectedModel = model,candidate=false) {
  const original = configText(arm, paths, selectedModel);
  const base = (candidate?"tool_output_token_limit = "+queuedOutputTokenLimit+"\n":"")+original.replace('default_permissions = "benchmark"', 'sandbox_mode = "read-only"\ncli_auth_credentials_store = "file"')
    .replace(/\[permissions\.benchmark\.filesystem\][\s\S]*?(?=\[shell_environment_policy\])/, "")
    .split("[mcp_servers.adaptive_context]")[0];
  if (arm === "A") return base;
  if (!mcpUrl || !/^http:\/\/127\.0\.0\.1:\d+\/mcp$/.test(mcpUrl)) throw Error("Private MCP bridge required");
  return base + '[mcp_servers.adaptive_context]\nurl = ' + JSON.stringify(mcpUrl) +
    '\nbearer_token_env_var = "ACO_MCP_BEARER"\nrequired = true\nenabled = true\n';

}
export function controllerEnv(paths: Paths, live: boolean, api: boolean) {
  const env: Record<string, string | undefined> = { ...dockerEnv(), HOME: paths.home, CODEX_HOME: paths.state, LANG: "C.UTF-8",
    DOCKER_CONFIG: process.env.DOCKER_CONFIG ?? join(homedir(), ".docker") };
  delete env.SSH_AUTH_SOCK;
  delete env.USER; delete env.LOGNAME;
  return { ...env, ...(live && api ? { OPENAI_API_KEY: process.env.OPENAI_API_KEY } : {}) };
}
export function prepareController(settings: Options, stage: string, name: string, arm: Arm,
  aco: Record<string, Buffer>, live: boolean) {
  const paths: Paths = { work: join(stage, "work"), home: join(stage, "home"),
    state: join(stage, "home/.codex"), bundle: join(stage, "aco"), bun: process.execPath };
  mkdirSync(paths.state, { recursive: true, mode: 0o700 });
  
  if (arm !== "A") installAco(aco, paths.bundle, paths.home);
  // Only controller sees credentials. Never bind its home, state or bundle into Docker.
  if (live && settings.authFile) writeFileSync(join(paths.state, "auth.json"), readFileSync(settings.authFile), { mode: 0o600, flag: "wx" });
  const worker = Bun.which("docker");
  if (!worker) throw Error("Docker unavailable");
  writeFileSync(join(paths.state, "environments.toml"), [
    'default = "bench-worker"', 'include_local = false', '[[environments]]', 'id = "bench-worker"',
    'program = ' + JSON.stringify(worker), 'args = ' + JSON.stringify(workerArgs(settings, name, paths, arm))
  ].join("\n"), { mode: 0o600, flag: "wx" });
  writeFileSync(join(paths.state, "isolation-marker"), "synthetic-controller-private", { mode: 0o600 });
  return paths;
}
export function startController(settings: Options, paths: Paths, arm: Arm,candidate=false) {
  const bridge = arm !== "A" ? startBridge(paths,arm) : undefined;
  try { writeFileSync(join(paths.state, "config.toml"), externalConfig(arm, paths, bridge?.url, settings.model,candidate), { mode: 0o600, flag: "wx" }); }
  catch (error) { void bridge?.close(); throw error; }
  return bridge;
}
export function spawnController(settings: Options, paths: Paths, live: boolean, bridge?: ReturnType<typeof startBridge>) {
  const codex = Bun.which("codex");
  if (!codex || Bun.version !== bunVersion || Bun.spawnSync([codex, "--version"]).stdout.toString().trim() !== "codex-cli " + codexVersion)
    throw Error("Pinned native Codex controller unavailable");
  return Bun.spawn([codex, "app-server", "--stdio", "--strict-config", ...(live ? ["--forced-login-method", settings.authMode] : [])],
    { cwd: paths.work, env: { ...controllerEnv(paths, live, settings.authMode === "api"), ...(bridge ? { ACO_MCP_BEARER: bridge.token } : {}) }, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
}
function requireCondition(value: unknown, reason: string): asserts value {
  if (!value) throw Error("isolation:" + reason);
}
export function bound(thread: any) {
  const rows = thread?.environments;
  return Array.isArray(rows) && rows.length === 1 && rows[0].environmentId === workerId &&
    rows[0].cwd === workerWork && JSON.stringify(rows[0].runtimeWorkspaceRoots) === JSON.stringify([workerWork]);
}
export async function stopWorker(name: string) {
  await removeContainer(name);
  const remaining = await capture(["docker", "ps", "-a", "--filter", "name=^/" + name + "$", "--format", "{{.Names}}"], 10000);
  if (remaining.status !== 0 || remaining.text.trim()) throw Error("isolation:worker-cleanup");
}
export async function verifyWorker(settings: Options, name: string, paths: Paths, arm: Arm) {
  const inspected = await capture(["docker", "inspect", name], 10_000);
  requireCondition(inspected.status === 0, "worker-inspect");
  const state = JSON.parse(inspected.text)[0];
  const h = state.HostConfig;
  const binds = state.Mounts.filter((m: any) => m.Type === "bind");
  const expected = [{ Destination: workerWork, Source: paths.work, RW: true },
    ...(arm !== "A" ? [{ Destination: workerSkill, Source: join(paths.home, ".agents/skills/adaptive-context-optimizer"), RW: false }] : [])];
  requireCondition(h.NetworkMode === "none" && h.ReadonlyRootfs && h.CapDrop?.includes("ALL") &&
    h.SecurityOpt?.some((v: string) => /^no-new-privileges(=true)?$/.test(v)) && !h.Privileged &&
    !h.CapAdd?.length && h.SecurityOpt.every((v: string) => /^no-new-privileges(=true)?$/.test(v)) &&
    (state.Image === settings.image || settings.image.endsWith("@" + state.Image)) && h.PidsLimit === 256 && h.Memory === 2147483648 &&
    binds.length === expected.length && expected.every(e => binds.some((b: any) =>
      b.Destination === e.Destination && b.RW === e.RW && (b.Source === e.Source || b.Source === "/host_mnt" + e.Source))), "worker-policy");
  // Same boundary conditions as the successful standalone probe, including inactive tunnel devices.
  const marker = join(paths.work, ".aco-isolation-write");
  const code = [
    'const fs=require("node:fs"),os=require("node:os"),net=require("node:net");',
    'if(os.platform()!=="linux"||!fs.existsSync("/.dockerenv")||fs.existsSync("/var/run/docker.sock")||fs.existsSync(process.argv[1]))process.exit(91);',
    'if(process.env.OPENAI_API_KEY||process.env.CODEX_API_KEY||process.env.ACO_CONTROLLER_CANARY||process.env.ACO_MCP_BEARER)process.exit(92);',
    'try{fs.writeFileSync("/work/.aco-isolation-write","probe",{flag:"wx"})}catch{process.exit(104)};',
    'try{fs.writeFileSync("/aco-probe-root-write","bad",{flag:"wx"});process.exit(93)}catch(e){if(!["EROFS","EACCES","EPERM"].includes(e.code))process.exit(94)}',
    'const networkBoundary = (' + networkBoundary.toString() + ');',
    'try{if(!networkBoundary(fs,os.networkInterfaces()))process.exit(96)}catch{process.exit(95)};',
    'const srv=net.createServer(s=>s.end());srv.on("error",()=>process.exit(99));',
    'srv.listen(0,"127.0.0.1",()=>{const loop=net.connect(srv.address().port,"127.0.0.1");loop.on("error",()=>process.exit(100));loop.resume();loop.on("end",()=>{srv.close();',
    'const s=net.connect(443,"1.1.1.1");s.on("connect",()=>process.exit(101));s.on("error",e=>{if(["ENETUNREACH","EPERM","EACCES","EAFNOSUPPORT","ECONNREFUSED","EHOSTUNREACH"].includes(e.code)){console.log("DOCKER_WORKER_OK");process.exit(0)}process.exit(102)});});});',
    'setTimeout(()=>process.exit(103),2500);'
  ].join(" ");
  const receipt = await capture(["docker", "exec", name, "/usr/local/bin/bun", "-e", code,
    join(paths.state, "isolation-marker")], 10_000);
  const markerValid = existsSync(marker) && readFileSync(marker, "utf8") === "probe";
  const failure = boundaryFailure(receipt.status, receipt.text, markerValid);
  requireCondition(!failure, failure ?? "worker-boundary");
  rmSync(marker);
}
export async function verifyExternalIsolation(client: Codex, settings: Options, paths: Paths, arm: Arm, name: string,candidate=false) {
  const response = await client.request("config/read", { cwd: paths.work, includeLayers: true });
  const config = response?.config;
  requireCondition(!candidate||config?.tool_output_token_limit===queuedOutputTokenLimit,"output-budget");
  requireCondition(config?.model === settings.model && config.model_reasoning_effort === effort && config.web_search === "disabled" &&
    config.approval_policy === "never" && config.sandbox_mode === "read-only", "effective-settings");
  requireCondition(Object.entries(features).every(([key, value]) => config.features?.[key] === value), "feature-settings");
  requireCondition(config.skills?.bundled?.enabled === false && config.memories?.generate_memories === false &&
    config.memories?.use_memories === false, "skill-memory-settings");
  requireCondition(Array.isArray(response.layers) && response.layers.every((layer: any) =>
    (layer?.name?.type === "user" && layer.name.file === paths.state + "/config.toml") ||
    (["system", "packagedDefaults"].includes(layer?.name?.type) && layer.config && Object.keys(layer.config).length === 0) ||
    (layer?.name?.type === "sessionFlags" && layer.config &&
      Object.keys(layer.config).every(key => key === "forced_login_method") &&
      layer.config.forced_login_method === settings.authMode)), "config-layers");
  const info = await client.request("environment/info", { environmentId: workerId });
  requireCondition(info?.cwd === "file:///work", "worker-info");
  const skills = await client.request("skills/list", { cwds: [paths.work], forceReload: true });
  requireCondition(Array.isArray(skills?.data) && skills.data.length === 1 && skills.data[0].cwd === paths.work && Array.isArray(skills.data[0].skills) &&
    Array.isArray(skills.data[0].errors) && !skills.data[0].errors.length, "skill-inventory");
  const names = skills.data[0].skills.filter((s: any) => s.enabled !== false);
  const hostSkill = join(paths.home, ".agents/skills/adaptive-context-optimizer/SKILL.md");
  requireCondition(arm === "A" ? !names.length : names.length === 1 && names[0].name === "adaptive-context-optimizer" &&
    [hostSkill, workerSkill + "/SKILL.md"].includes(names[0].path), "unexpected-skill");
  const started = await client.request("thread/start", { cwd: workerWork, model: settings.model, allowProviderModelFallback: false,
    ephemeral: true, approvalPolicy: "never", sandbox: "read-only", environments: threadEnvironments });
  requireCondition(typeof started?.thread?.id === "string" && started.thread.id && bound(started.thread) &&
    started.model === settings.model && started.reasoningEffort === effort && started.modelProvider === "openai" &&
    started.cwd === workerWork && started.approvalPolicy === "never" && Array.isArray(started.instructionSources) &&
    started.instructionSources.length === 0, "runtime-thread");
  client.trace.thread = started.thread.id;
  await client.expectError("command/exec", { command: ["/bin/true"], cwd: workerWork, timeoutMs: 5000,
    outputBytesCap: 1024, sandboxPolicy: turnOptions.sandboxPolicy }, "local environment is not configured");
  await verifyWorker(settings, name, paths, arm);
  const servers = await client.request("mcpServerStatus/list", { threadId: client.trace.thread });
  requireCondition(Array.isArray(servers?.data) && !servers.nextCursor, "server-inventory");
  const tools = arm !== "A" && servers.data.length === 1 && servers.data[0].name === "adaptive_context" &&
    !servers.data[0].toolsError ? Object.keys(servers.data[0].tools ?? {}).sort() : [];
  requireCondition(arm === "A" ? servers.data.length === 0 : JSON.stringify(tools) === JSON.stringify(toolsFor(arm)), "unexpected-server-tools");
  return { isolation: { effectiveSettings: true, configLayers: response.layers.length, skill: arm !== "A", mcpTools: tools,
    privateReadDenied: true, workspaceWriteAllowed: true, externalNetworkDenied: true, loopbackAllowed: true,
    shellSecretEnvironmentExcluded: true, localCommandBlocked: true, externalWorker: true,
    ...(candidate?{outputTokenLimit:config.tool_output_token_limit}:{}) },
    skill: arm !== "A" ? names[0].path : undefined };
}
