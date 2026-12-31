import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import type { Subprocess } from "bun";
import { Trace, maxProviderRetryNotices, type Message } from "./trace";

type Child = Subprocess<"pipe", "pipe", "pipe">;
export class Codex {
  #mail: Message[] = [];
  #id = 0;
  #expectedError: { id: number; text: string } | null = null;
  #notify: (() => void) | undefined;
  #failure: string | null = null;
  #timer: ReturnType<typeof setTimeout>;
  #reader: Promise<void>;
  #stderr: Promise<void>;
  #bytes = 0;
  constructor(private child: Child, readonly trace: Trace, timeout: number,
    evidence: (event: object) => void, budget?: { maxTokens: number; maxTools: number }) {
    this.#timer = setTimeout(() => this.stop("timeout"), timeout);
    this.#reader = (async () => {
      const input = createInterface({ input: Readable.fromWeb(child.stdout as any), crlfDelay: Infinity });
      try {
        for await (const line of input) {
          this.#bytes += Buffer.byteLength(line);
          if (line.length > 8_000_000 || this.#bytes > 256_000_000) return this.stop("trace-budget");
          let message: Message;
          try {
            message = JSON.parse(line);
            if (!message || typeof message !== "object" || Array.isArray(message) ||
                (typeof message.method !== "string" && message.id === undefined)) throw Error();
          } catch { trace.malformed = true; evidence({ event: "malformed" }); return this.stop("malformed-telemetry"); }
          const expected = this.#expectedError;
          const receipt = expected && message.id === expected.id && message.error &&
            JSON.stringify(message.error).includes(expected.text) ? { event: "expectedLocalCommandRejection" } : trace.ingest(message);
          if (receipt.event !== "other") evidence(receipt);
          if (message.id !== undefined && message.method) return this.stop("unexpected-server-request");
          if (trace.quotaExhausted) return this.stop("quota");
          if (trace.providerFailure) return this.stop(trace.providerFailure);
          if (trace.providerErrors > maxProviderRetryNotices) return this.stop("provider-retry-budget");
          if (trace.unexpected > 0 || trace.malformed || trace.usage.malformed) return this.stop("invalid-telemetry");
          if (budget && (trace.usage.observed.total > budget.maxTokens || trace.calls > budget.maxTools)) return this.stop("execution-budget");
          if (message.id !== undefined || message.method === "turn/started" || message.method === "turn/completed") {
            if (this.#mail.length >= 512) return this.stop("protocol-backlog");
            this.#mail.push(message);
            this.#notify?.();
          }
        }
      } catch { this.stop("stream-failure"); }
      finally { this.stop("server-closed"); }
    })();
    this.#stderr = (async () => {
      for await (const _ of child.stderr) { /* discard unrestricted stderr content */ }
    })().catch(() => {});
  }

  stop(reason: string) {
    if (this.#failure) return;
    this.#failure = reason;
    this.child.kill("SIGKILL");
    this.#notify?.();
  }
  async close() {
    clearTimeout(this.#timer);
    this.stop("closed");
    await Promise.all([this.child.exited, this.#reader, this.#stderr]);
  }
  async #wait(accept: (message: Message) => boolean) {
    while (true) {
      const index = this.#mail.findIndex(accept);
      if (index >= 0) return this.#mail.splice(index, 1)[0];
      if (this.#failure) throw Error(this.#failure);
      await new Promise<void>(resolve => { this.#notify = resolve; });
      this.#notify = undefined;
    }
  }
  send(message: Message) {
    if (this.#failure) throw Error(this.#failure);
    this.child.stdin.write(JSON.stringify(message) + "\n");
    this.child.stdin.flush();
  }
  async request(method: string, params: object) {
    const id = ++this.#id;
    this.send({ id, method, params });
    const message = await this.#wait(reply => reply.id === id);
    if (message.error || !Object.hasOwn(message, "result")) throw Error("rpc:" + method);
    return message.result;
  }
  async expectError(method: string, params: object, text: string) {
    const id = ++this.#id;
    this.#expectedError = { id, text };
    try {
      this.send({ id, method, params });
      const response = await this.#wait(reply => reply.id === id);
      if (!response.error || !JSON.stringify(response.error).includes(text))
        throw Error("isolation:local-command-fallback");
    } finally { this.#expectedError = null; }
  }
  async initialize() {
    await this.request("initialize", { clientInfo: { name: "aco-real-world", version: "1.0.0" },
      capabilities: { experimentalApi: true } });
    this.send({ method: "initialized" });
  }
  async execute(threadId: string, text: string, effort: string, skill?: string, executionOptions: object = {}) {
    this.trace.finalAnswer = "";
    this.trace.lastUsage=null;
    const result = await this.request("turn/start", { threadId, input: [{ type: "text", text, text_elements: [] }, ...(skill ? [{ type: "skill", name: "adaptive-context-optimizer", path: skill }] : [])], effort, ...executionOptions });
    if (typeof result?.turn?.id !== "string") throw Error("invalid-turn-id");
    const terminal = await this.#terminal(threadId, result.turn.id);
    this.#mail = this.#mail.filter(message => message.params?.turn?.id !== result.turn.id);
    return terminal;
  }
  async compact(threadId: string) {
    const before = this.trace.counts().observedCompactions;
    await this.request("thread/compact/start", { threadId });
    const started = await this.#wait(message => message.method === "turn/started" && message.params.threadId === threadId);
    const terminal = await this.#terminal(threadId, started.params.turn.id);
    return terminal && this.trace.counts().observedCompactions > before;
  }
  async #terminal(threadId: string, turnId: string) {
    const terminal = await this.#wait(message => message.method === "turn/completed" &&
      message.params.threadId === threadId && message.params.turn?.id === turnId);
    if (terminal.params.turn.status !== "completed") throw Error("turn-" +
      (terminal.params.turn.status === "interrupted" ? "interrupted" : "failed"));
    return true;
  }
}
