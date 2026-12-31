// Public library surface. Bun runtime required; no mandatory package dependencies.
export { Store, budget, defaults, defaultBudget, digest, bytes } from "./store";
export type { Finding, TaskState, Budget } from "./store";
export { adaptiveBudget, adaptivePlan, compactPacket, expandPacket, extractEvidence } from "./adaptive";
export type { AdaptiveRequest, ExtractRequest } from "./adaptive";
export { parseConfiguration, loadConfiguration, defaultConfiguration, toolNames } from "./configuration";
export type { Configuration, ToolName } from "./configuration";
export { verifyBackup } from "./backup";
export { OptimizerError, publicError } from "./errors";
export type { ErrorCode } from "./errors";
export { VERSION, DATABASE_VERSION } from "./version";
export { activation,retrievalWorthwhile } from "./policy";
export { memory } from "./memory";
export type { Activation } from "./policy";
export type { MemoryRequest,Note } from "./memory";

export { startupTools, parseCapabilities, startupGuidance, startupByteLimit } from "./bootstrap";
export type { Capabilities, StartupTool } from "./bootstrap";
