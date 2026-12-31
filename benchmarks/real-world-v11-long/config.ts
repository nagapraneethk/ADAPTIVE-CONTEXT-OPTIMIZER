import { statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { ratesFromEnvironment, type Rates } from "../metrics";
import type { Arm } from "./tasks";

export const model = "gpt-6.2-sol";
export const effort = "medium";
export const codexVersion = "0.180.0";
export const bunVersion = "1.2.22";
export const release = "87c0f56124f185f5ea5b4a1b51dc1499e3569cfa";
export const repo = resolve(import.meta.dir, "../..");
export const features = { apps: false, plugins: false, memories: false, multi_agent: false, multi_agent_v2: false,
  hooks: false, browser_use: false, browser_use_external: false, computer_use: false,
  mcp_lazy_stdio_startup: false, auth_elicitation: false, skill_mcp_dependency_install: false };
export type Pricing = { model: string; currency: "USD"; effectiveDate: string; source: string; rates: Rates };
export type Options = {
  model: string; image: string; output: string; authFile: string | null; authMode: "api" | "chatgpt";
  pricing: Pricing | null; runMs: number; gradeMs: number; maxTokens: number; maxTools: number;
};
export const defaults = { runMs: 3_600_000, gradeMs: 90_000, maxTokens: 24_000_000, maxTools: 450 };
export function options(env = process.env): Options {
  const selectedModel = env.ACO_RW_MODEL ?? model;
  if (!/^gpt-[a-z0-9][a-z0-9.-]{0,63}$/.test(selectedModel)) throw Error("Invalid benchmark model");
  const rates = ratesFromEnvironment(env);
  if (rates && ((env.ACO_PRICE_MODEL && env.ACO_PRICE_MODEL !== selectedModel) ||
      (selectedModel !== model && env.ACO_PRICE_MODEL !== selectedModel)))
    throw Error("Set ACO_PRICE_MODEL to match the selected benchmark model and use its verified rate card");
  const source = env.ACO_PRICE_SOURCE ?? "";
  const effectiveDate = env.ACO_PRICE_EFFECTIVE_DATE ?? "";
  if (rates && (!/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[\w./%~-]*)?$/i.test(source) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) ||
      !Number.isFinite(Date.parse(effectiveDate)) ||
      new Date(effectiveDate).toISOString().slice(0, 10) !== effectiveDate)) {
    throw Error("Rates require a public HTTPS pricing source and a valid ISO effective date");
  }
  const limit = (name: string, fallback: number) => {
    const value = Number(env[name] ?? fallback);
    if (!Number.isSafeInteger(value) || value <= 0 || value > 2_147_483_647) throw Error("Invalid budget: " + name);
    return value;
  };
  const output = resolve(env.ACO_RW_OUTPUT ?? join(tmpdir(), "aco-real-world"));
  const authFile = env.ACO_RW_AUTH_FILE || null;
  if (authFile && (!isAbsolute(authFile) || /[\n,]/.test(authFile))) throw Error("Use an absolute path to a dedicated account file");
  return {
    model: selectedModel, image: env.ACO_RW_IMAGE ?? "", output, authFile, authMode: authFile ? "chatgpt" : "api",
    pricing: rates ? { model: selectedModel, currency: "USD", effectiveDate, source, rates } : null,
    runMs: limit("ACO_RW_RUN_MS", defaults.runMs), gradeMs: limit("ACO_RW_GRADE_MS", defaults.gradeMs),
    maxTokens: limit("ACO_RW_MAX_TOKENS", defaults.maxTokens), maxTools: limit("ACO_RW_MAX_TOOLS", defaults.maxTools),
  };
}

export type Paths = { home: string; state: string; work: string; bundle: string; bun: string };
const quote = (text: string) => JSON.stringify(text);
export function configText(arm: Arm, paths: Paths, selectedModel = model) {
  return [
    `model = ${quote(selectedModel)}`, `model_reasoning_effort = ${quote(effort)}`,
    'approval_policy = "never"', 'web_search = "disabled"', 'default_permissions = "benchmark"',
    'project_doc_max_bytes = 0', 'allow_login_shell = false',
    '[permissions.benchmark.filesystem]', '":minimal" = "read"', '"/tmp" = "write"',
    `${quote(paths.work)} = "write"`,
    ...(arm !== "A" ? [`${quote(join(paths.home, ".agents", "skills"))} = "read"`] : []),
    '[permissions.benchmark.network]', 'enabled = false',
    '[shell_environment_policy]', 'inherit = "none"',
    '[shell_environment_policy.set]', 'PATH = "/usr/local/bin:/usr/bin:/bin:/opt/bun/bin"', 'HOME = "/tmp"',
    '[skills.bundled]', 'enabled = false', '[analytics]', 'enabled = false',
    '[memories]', 'generate_memories = false', 'use_memories = false',
    '[features]', ...Object.entries(features).map(([name, enabled]) => `${name} = ${enabled}`),
    ...(arm !== "A" ? ['[mcp_servers.adaptive_context]', `command = ${quote(paths.bun)}`,
      `args = [${quote(join(paths.bundle, "cli.ts"))}, "mcp"]`, `cwd = ${quote(paths.work)}`,
      'required = true', 'enabled = true', '[mcp_servers.adaptive_context.env]',
      `CONTEXT_OPTIMIZER_ROOT = ${quote(paths.work)}`,
      `CONTEXT_OPTIMIZER_DB = ${quote(join(paths.state, "optimizer.sqlite"))}`] : []),
  ].join("\n") + "\n";
}

export function checkAuth(config: Options) {
  if (!config.authFile && !process.env.OPENAI_API_KEY) throw Error("Dedicated native Codex credentials are required");
  if (config.authFile) {
    const stat = statSync(config.authFile);
    if (!stat.isFile() || (stat.mode & 0o077) !== 0) throw Error("Dedicated auth file must be private (0600)");
    if (config.authFile === join(homedir(), ".codex", "auth.json")) throw Error("Use a separately provisioned auth file");
  }
}
