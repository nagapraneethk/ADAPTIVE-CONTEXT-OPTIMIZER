import { features, model, effort, type Paths } from "./config";
import { toolNames } from "./trace";
import type { Arm } from "./tasks";
import type { Codex } from "./codex";

function requireCondition(value: unknown, reason: string): asserts value {
  if (!value) throw Error("isolation:" + reason);
}

export async function verifyIsolation(client: Codex, arm: Arm, paths: Paths, shell: boolean) {
  const response = await client.request("config/read", { cwd: paths.work, includeLayers: true });
  const config = response?.config;
  requireCondition(config?.model === model && config.model_reasoning_effort === effort &&
    config.web_search === "disabled" && config.approval_policy === "never" &&
    config.default_permissions === "benchmark", "effective-settings");
  requireCondition(Object.entries(features).every(([key, value]) => config.features?.[key] === value), "feature-settings");
  requireCondition(config.skills?.bundled?.enabled === false && config.memories?.generate_memories === false &&
    config.memories?.use_memories === false, "skill-memory-settings");
  requireCondition(Array.isArray(response.layers) && response.layers.every((layer: any) =>
    (layer?.name?.type === "user" && layer.name.file === paths.state + "/config.toml") ||
    (["system", "packagedDefaults"].includes(layer?.name?.type) && layer.config && Object.keys(layer.config).length === 0)), "config-layers");

  const skills = await client.request("skills/list", { cwds: [paths.work], forceReload: true });
  requireCondition(Array.isArray(skills?.data) && skills.data.length === 1 && skills.data[0].cwd === paths.work &&
    Array.isArray(skills.data[0].skills) && Array.isArray(skills.data[0].errors) && !skills.data[0].errors.length, "skill-inventory");
  const names = skills.data[0].skills.filter((skill: any) => skill.enabled !== false);
  requireCondition(arm === "A" ? !names.length : names.length === 1 &&
    names[0].name === "adaptive-context-optimizer" &&
    names[0].path === paths.home + "/.agents/skills/adaptive-context-optimizer/SKILL.md", "unexpected-skill");

  const started = await client.request("thread/start", { cwd: paths.work, model, allowProviderModelFallback: false,
    ephemeral: true, approvalPolicy: "never", permissions: "benchmark", runtimeWorkspaceRoots: [paths.work] });
  requireCondition(typeof started?.thread?.id === "string" && started.thread.id && started.model === model &&
    started.reasoningEffort === effort && started.modelProvider === "openai" && started.cwd === paths.work && started.approvalPolicy === "never" &&
    started.activePermissionProfile?.id === "benchmark" && Array.isArray(started.instructionSources) &&
    started.instructionSources.length === 0, "runtime-thread");
  client.trace.thread = started.thread.id;
  const servers = await client.request("mcpServerStatus/list", { threadId: client.trace.thread });
  requireCondition(Array.isArray(servers?.data) && !servers.nextCursor, "server-inventory");
  const tools = arm === "B" && servers.data.length === 1 && servers.data[0].name === "adaptive_context" &&
    !servers.data[0].toolsError ? Object.keys(servers.data[0].tools ?? {}).sort() : [];
  requireCondition(arm === "A" ? servers.data.length === 0 :
    JSON.stringify(tools) === JSON.stringify(toolNames), "unexpected-server-tools");

  if (shell) {
    // Check permissions without touching the credential file or emitting any environment data.
    const code = [
      'const {readFileSync,writeFileSync,unlinkSync}=require("node:fs");',
      'const {connect,createServer}=require("node:net");',
      'if (process.env.OPENAI_API_KEY || process.env.ACO_ISOLATION_ENV) process.exit(11);',
      'const [marker,path]=process.argv.slice(1);',
      'try { readFileSync(marker); process.exit(12); } catch (e) { if (!["EACCES","EPERM","ENOENT"].includes(e.code)) process.exit(13); }',
      'writeFileSync(path,"probe",{flag:"wx"}); unlinkSync(path);',
      'const local=createServer(socket=>socket.end()); local.on("error",()=>process.exit(17));',
      'local.listen(0,"127.0.0.1",()=>{const loop=connect(local.address().port,"127.0.0.1");',
      'loop.on("error",()=>process.exit(18)); loop.resume(); loop.on("end",()=>{local.close();',
      'const s=connect(443,"1.1.1.1"); s.on("connect",()=>process.exit(14));',
      's.on("error",e=>process.exit(["ENETUNREACH","EPERM","EACCES","EAFNOSUPPORT"].includes(e.code)?0:15));});});',
      'setTimeout(()=>process.exit(16),1500);',
    ].join(" ");
    const receipt = await client.request("command/exec", { command: [paths.bun, "-e", code,
      paths.state + "/isolation-marker", paths.work + "/.isolation-write"], cwd: paths.work,
      permissionProfile: "benchmark", timeoutMs: 5_000, outputBytesCap: 1024 });
    if (receipt?.exitCode !== 0) {
      console.error("SANDBOX_PROBE_DIAGNOSTIC:",
        JSON.stringify(receipt, null, 2));
    }
    requireCondition(receipt?.exitCode === 0, "sandbox-probe");
  }

  return { effectiveSettings: true, configLayers: response.layers.length, skill: arm === "B", mcpTools: tools,
    privateReadDenied: shell ? true : null, workspaceWriteAllowed: shell ? true : null,
    externalNetworkDenied: shell ? true : null, loopbackAllowed: shell ? true : null,
    shellSecretEnvironmentExcluded: shell ? true : null };
}

export async function probeAco(client: Codex,arm:Arm="B") {
  const task = "offline-audit";
  const call = (tool: string, args: object) => client.request("mcpServer/tool/call", {
    threadId: client.trace.thread, server: "adaptive_context", tool, arguments: { task, ...args },
  });
  const marker = "The sample exoplanet orbits the blue star.";
  if(arm==="C"){
    const save=await call("memory",{action:"save",objective:"Validate offline MCP",notes:[{text:marker,source:"offline-fixture:1",critical:true}]});
    const read=await call("memory",{action:"recall",boundary:true});
    requireCondition([save,read].every(r=>r?.isError!==true&&Array.isArray(r?.content))&&
      read.content.some((i:any)=>typeof i.text==="string"&&i.text.includes(marker)),"aco-round-trip");
    return true;
  }
  const finding = await call("remember", { step: 1, category: "critical", finding: marker,
    source: "offline-fixture:1", importance: 10, verification: "verified" });
  const checkpoint = await call("checkpoint", { revision: 0, state: { objective: "Validate offline MCP",
    requirements: [], phase: "validate", active: "memory round trip", completed: [], pending: [], modified: [],
    validation: [], next: "retrieve" } });
  const read = await call("retrieve", { query: "exoplanet blue star", limit: 6000 });
  requireCondition([finding, checkpoint, read].every(result =>
    result?.isError !== true && Array.isArray(result?.content) && result.content.length > 0) &&
    read.content.some((item: any) => typeof item.text === "string" && item.text.includes(marker)), "aco-round-trip");
  return true;
}
