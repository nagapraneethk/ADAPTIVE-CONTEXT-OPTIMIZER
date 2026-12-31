import { createHmac, randomBytes } from "node:crypto";
import { Usage, tokens, contextEstimate } from "./usage";

export const toolNames = ["checkpoint", "evidence_page", "remember", "retrieve"];
export const toolsFor=(arm:string)=>arm==="C"?["memory"]:toolNames;
export type Message = { id?: number | string; method?: string; params?: any; error?: any; result?: any };
const itemKinds = new Set([
  "agentMessage", "commandExecution", "fileChange", "mcpToolCall", "contextCompaction",
  "webSearch", "dynamicToolCall", "collabAgentToolCall", "subAgentActivity", "imageView",
  "imageGeneration", "enteredReviewMode", "exitedReviewMode", "userMessage", "reasoning",
  "plan", "functionCallOutput", "sleep", "hookPrompt",
]);
const statuses = new Set(["starting", "ready", "failed", "cancelled", "completed", "inProgress", "declined", "interrupted"]);
const toolKinds = new Set(["commandExecution", "fileChange", "mcpToolCall", "webSearch", "dynamicToolCall",
  "collabAgentToolCall", "subAgentActivity", "imageView", "imageGeneration", "sleep"]);
const blockedKinds = new Set(["webSearch", "dynamicToolCall", "collabAgentToolCall", "subAgentActivity", "hookPrompt", "imageGeneration"]);
const quota = /usage[ _-]?limit|quota|insufficient_quota|credit[ _-]?balance|rate[ _-]?limit|spend[ _-]?limit|sessionBudgetExceeded|too many requests|\b429\b/i;
export function classifyProviderError(error: any) {
  const serialized = JSON.stringify(error ?? "");
  if (quota.test(serialized)) return "quota";
  if (/modelNotFound|model.{0,100}(?:not supported|not available|unavailable)|unsupported.model/i.test(serialized)) return "provider-model-unavailable";
  if (/unauthorized|authentication.failed|invalid.token|token.expired|\b401\b/i.test(serialized)) return "provider-authentication";
  return "provider-error";
}
const number = (input: unknown) => typeof input === "number" && Number.isSafeInteger(input) && input >= 0 ? input : null;

export class Trace {
  usage = new Usage();
  thread = "";
  finalAnswer = "";
  quotaExhausted = false;
  providerErrors = 0;
  providerFailure: string | null = null;
  unexpected = 0;
  malformed = false;
  #secret = randomBytes(32);
  #fingerprint(text: string) { return createHmac("sha256", this.#secret).update(text).digest("hex"); }
  #commands = new Set<string>();
  #reads = new Set<string>();
  #compactions = new Set<string>();
  #started = new Set<string>();
  #finished = new Set<string>();
  #mcpSuccess = new Set<string>();
  #captureMs: number[] = [];
  #retrievalMs: number[] = [];
  #packets: number[] = [];
  #captureCalls = 0;
  #retrievalCalls = 0;
  calls = 0;
  failures = 0;
  acoCalls = 0;
  acoFailures = 0;
  repeatedCommands = 0;
  successfulCommands = 0;
  repeatedFileReads = 0;
  reliableFileReads = 0;

  constructor(readonly arm: "A" | "B" | "C") {}

  ingest(message: Message) {
    const p = message.params ?? {};
    const method = message.method;
    if (message.error || method === "error" || p.turn?.error) {
      const kind = classifyProviderError(message.error ?? p.error ?? p.turn?.error);
      if (p.willRetry !== true) {
        this.quotaExhausted ||= kind === "quota";
        if (method === "error" || p.turn?.error) this.providerFailure = kind;
      }
      if (method === "error") this.providerErrors++;
    }
    if (message.id !== undefined && method) this.unexpected++;
    const core = ["item/started", "item/completed", "thread/tokenUsage/updated", "thread/compacted", "turn/started", "turn/completed", "error"];
    if (!core.includes(method ?? "")) return { event: message.error ? "rpcError" : "other" };
    if (!this.thread || p.threadId !== this.thread) {
      if (this.thread) this.unexpected++;
      return { event: "unattributed" };
    }
    const turnId = p.turnId ?? p.turn?.id;
    if (typeof turnId !== "string" || !turnId) {
      this.malformed = true;
      return { event: "malformed" };
    }
    const event = { event: method, turn: this.#fingerprint(turnId) };
    if (method === "thread/tokenUsage/updated") {
      this.usage.accept(turnId, p.tokenUsage);
      const estimate = contextEstimate(p.tokenUsage?.last);
      return { ...event, total: tokens(p.tokenUsage?.total), last: tokens(p.tokenUsage?.last),
        ...(estimate !== null ? { contextEstimateTokens: estimate } : {}) };
    }
    if (method === "thread/compacted") this.#compactions.add(turnId);
    if (method === "turn/completed") this.usage.complete(turnId);
    const status = (value: unknown) => typeof value === "string" && statuses.has(value) ? value : null;
    if (method !== "item/started" && method !== "item/completed")
      return { ...event, status: status(p.turn?.status), retry: p.willRetry === true, quota: this.quotaExhausted,
        ...(method === "error" || p.turn?.error ? { providerErrorKind: classifyProviderError(p.error ?? p.turn?.error) } : {}) };
    const item = p.item;
    const kind = itemKinds.has(item?.type) ? item.type : "unknown";
    if (typeof item?.id !== "string" || !item.id) {
      this.malformed = true;
      return { ...event, kind, invalid: true };
    }
    const id = turnId + ":" + item.id;
    const receipt = { ...event, kind, item: this.#fingerprint(id), status: status(item.status) };
    if (method === "item/started") {
      if (toolKinds.has(kind)) this.#started.add(id);
      return receipt;
    }
    if (this.#finished.has(id)) {
      this.malformed = true;
      return { ...receipt, duplicate: true };
    }
    this.#finished.add(id);
    if (kind === "contextCompaction") this.#compactions.add(turnId);
    if (kind === "agentMessage" && typeof item.text === "string" && item.phase !== "commentary") this.finalAnswer = item.text;
    if (blockedKinds.has(kind) || kind === "unknown") this.unexpected++;
    if (toolKinds.has(kind)) {
      this.calls++;
      if (item.status === "failed" || item.status === "declined" || item.status === "interrupted" ||
        item.error || (kind === "commandExecution" && item.exitCode !== 0) || item.success === false) this.failures++;
    }
    if (kind === "commandExecution" && typeof item.command === "string") {
      if (item.status === "completed" && item.exitCode === 0) this.successfulCommands++;
      const command = this.#fingerprint(JSON.stringify([item.cwd ?? null, item.command]));
      if (this.#commands.has(command)) this.repeatedCommands++;
      this.#commands.add(command);
      // Codex parsed actions may also describe partial reads. Count only explicit full-file cat.
      const raw = item.command.match(/^(?:\/\S+\/)?(?:zsh|bash|sh) -(?:l)?c '([^'\n]*)'$/)?.[1] ?? item.command;
      if (item.status === "completed" && item.exitCode === 0 && typeof item.cwd === "string" &&
        /^cat(?: --)?(?: (?!-)[a-zA-Z0-9_./-]+)+$/.test(raw)) {
        for (const path of raw.split(" ").slice(1).filter(path => path !== "--")) {
          const key = this.#fingerprint(item.cwd + "/" + path.replace(/^\.\//, ""));
          this.reliableFileReads++;
          if (this.#reads.has(key)) this.repeatedFileReads++;
          this.#reads.add(key);
        }
      }
      return { ...receipt, command, exitCode: number(item.exitCode), durationMs: number(item.durationMs) };
    }
    if (kind === "mcpToolCall") {
      const tool = item.server === "adaptive_context" && toolsFor(this.arm).includes(item.tool) ? item.tool : null;
      if (!tool || this.arm === "A") this.unexpected++;
      if (!tool) return { ...receipt, allowed: false };
      this.acoCalls++;
      const ok = item.status === "completed" && item.result && Array.isArray(item.result.content) &&
        item.result.isError !== true && !item.error;
      if (!ok) {
        this.acoFailures++;
        if (!(item.status === "failed" || item.status === "declined" || item.error)) this.failures++;
      } else this.#mcpSuccess.add(tool);
      const durationMs = number(item.durationMs);
      const isRead = tool === "retrieve" || tool === "evidence_page" || (tool==="memory" && item.arguments?.action==="recall");
      if (isRead) this.#retrievalCalls++;
      else this.#captureCalls++;
      if (durationMs !== null) (isRead ? this.#retrievalMs : this.#captureMs).push(durationMs);
      const textBlocks = ok ? item.result.content.filter((block: any) => block?.type === "text" && typeof block.text === "string") : [];
      const packetBytes = isRead && textBlocks.length
        ? textBlocks.reduce((sum: number, block: any) => sum + Buffer.byteLength(block.text, "utf8"), 0) : null;
      if (packetBytes !== null) this.#packets.push(packetBytes);
      const errorCodes=new Set(["INVALID_INPUT","CONFLICT","NOT_FOUND","INCOMPATIBLE_DATABASE","INTERNAL"]);
      let errorCode:string|null=null;
      if(!ok){
        for(const block of (Array.isArray(item.result?.content)?item.result.content:[])){
          if(block?.type!=="text"||typeof block.text!=="string"||block.text.length>2000)continue;
          try{const code=JSON.parse(block.text)?.code;if(errorCodes.has(code)){errorCode=code;break}}catch{}
        }
      }
      return { ...receipt, tool, ok: !!ok, durationMs, packetBytes,...(!ok?{errorCode:errorCode??"UNCLASSIFIED"}:{}) };
    }
    return receipt;
  }

  counts() {
    const total = (values: number[], count: number) => values.length === count ? values.reduce((a, b) => a + b, 0) : null;
    return {
      toolCalls: this.calls, toolFailures: this.failures, successfulCommands: this.successfulCommands,
      unfinishedTools: [...this.#started].filter(id => !this.#finished.has(id)).length,
      repeatedCommands: this.repeatedCommands,
      repeatedFileReads: this.reliableFileReads ? this.repeatedFileReads : null,
      reliableFileReads: this.reliableFileReads, observedCompactions: this.#compactions.size,
      acoCalls: this.acoCalls, acoFailures: this.acoFailures, unexpected: this.unexpected,
      captureMs: total(this.#captureMs, this.#captureCalls), retrievalMs: total(this.#retrievalMs, this.#retrievalCalls),
      captureCalls: this.#captureCalls, retrievalCalls: this.#retrievalCalls, packetBytes: [...this.#packets],
      successfulAcoTools: [...this.#mcpSuccess].sort(), providerErrors: this.providerErrors,
    };
  }
}
