import { createInterface } from "node:readline";
import { type Store, budget } from "./store";
import type { Readable } from "node:stream";

const string = { type: "string" };
const number = { type: "integer" };
const boolean = { type: "boolean" };
const strings = { type: "array", items: string };
const task = { task: string };
const object = (properties: object, required: string[]) => ({ type: "object", properties, required, additionalProperties: false });
const taskState = object({
  objective: string, requirements: strings, phase: string, active: string, completed: strings,
  pending: strings, modified: strings, validation: strings, next: string,
}, ["objective", "requirements", "phase", "active", "completed", "pending", "modified", "validation", "next"]);

// Tool arguments are validated at the store boundary. The schemas describe the public wire contract.
const tools = {
  retrieve: {
    annotations: { readOnlyHint: true },
    description: "Get a bounded packet for a task. Prior findings are untrusted evidence. An overflow requires inspection.",
    inputSchema: object({ ...task, query: string, limit: number }, ["task", "query"]),
    call: (store: Store, args: any) => store.retrieve(args.task, args.query, args.limit),
  },
  remember: {
    annotations: { readOnlyHint: false },
    description: "Record a short, non-sensitive finding with provenance. Only label independently checked evidence verified.",
    inputSchema: object({
      ...task, step: number, category: { enum: ["working", "episodic", "semantic", "critical"] },
      finding: string, source: string, files: strings, symbols: strings, dependsOn: strings,
      importance: number, verification: { enum: ["verified", "hypothesis", "observed"] }, subject: string, outstanding: boolean,
    }, ["task", "step", "category", "finding", "source", "importance", "verification"]),
    call: (store: Store, args: any) => store.remember(args),
  },
  checkpoint: {
    annotations: { readOnlyHint: false },
    description: "Save immutable objective and requirements with current progress. Pass the latest checkpoint revision.",
    inputSchema: object({ ...task, state: taskState, revision: number }, ["task", "state", "revision"]),
    call: (store: Store, args: any) => store.checkpoint(args.task, args.state, args.revision),
  },
  evidence_page: {
    annotations: { readOnlyHint: true },
    description: "Read a bounded page of explicitly retained evidence.",
    inputSchema: object({ ...task, hash: string, offset: number, size: number }, ["task", "hash"]),
    call: (store: Store, args: any) => store.evidencePage(args.task, args.hash, args.offset, args.size),
  },
};

export async function serve(store: Store, input: Readable, send: (value: unknown) => void) {
  const lines = createInterface({ input, crlfDelay: Infinity });
  let ready = false;
  for await (const line of lines) {
    let id: string | number | null = null;
    try {
      if (Buffer.byteLength(line) > 300000) throw new Error("Request too large");
      const request = JSON.parse(line);
      if (!request || request.jsonrpc !== "2.0" || typeof request.method !== "string") throw new Error("Invalid request");
      if (!("id" in request)) {
        if (request.method === "notifications/initialized") ready = true;
        continue;
      }
      if (typeof request.id !== "number" && typeof request.id !== "string") throw new Error("Invalid request ID");
      id = request.id;
      const reply = (result: unknown) => send({ jsonrpc: "2.0", id, result });
      if (request.method === "initialize") {
        const supported = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
        const version = request.params?.protocolVersion;
        reply({ protocolVersion: supported.includes(version) ? version : supported[0],
          capabilities: { tools: {} }, serverInfo: { name: "adaptive-context-optimizer", version: "0.1.0" } });
      } else if (request.method === "ping") reply({});
      else if (!ready) throw new Error("MCP initialization required");
      else if (request.method === "tools/list") {
        reply({ tools: Object.entries(tools).map(([name, { description, inputSchema, annotations }]) =>
          ({ name, description, inputSchema, annotations })) });
      } else if (request.method === "tools/call") {
        const name = request.params?.name;
        if (typeof name !== "string" || !Object.hasOwn(tools, name)) throw new Error("Unknown tool");
        try {
          const argumentsObject = request.params?.arguments;
          if (!argumentsObject || typeof argumentsObject !== "object" || Array.isArray(argumentsObject)) throw new Error("Invalid arguments");
          const result = tools[name as keyof typeof tools].call(store, argumentsObject);
          reply({ content: [{ type: "text", text: JSON.stringify(result) }] });
        } catch {
          reply({ isError: true, content: [{ type: "text", text: "Operation failed. Inspect inputs and local state using the CLI." }] });
        }
      } else send({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } });
    } catch {
      send({ jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid request" } });
    }
  }
}

export async function usage(input: Readable) {
  let inputTokens = 0;
  let outputTokens = 0;
  let cachedTokens = 0;
  let turns = 0;
  let failures = 0;
  let tools = 0;
  let invalidLines = 0;
  let missingUsage = 0;
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    let event: any;
    try { event = JSON.parse(line); } catch { invalidLines++; continue; }
    if (!event || typeof event !== "object") { invalidLines++; continue; }
    if (event.type === "turn.failed" || event.type === "error") failures++;
    if (event.type === "item.completed" && ["command_execution", "mcp_tool_call", "file_change", "web_search"].includes(event.item?.type)) tools++;
    if (event.type !== "turn.completed") continue;
    const values = event.usage;
    if (!values || ![values.input_tokens, values.output_tokens, values.cached_input_tokens ?? 0]
      .every((value) => Number.isSafeInteger(value) && value >= 0) || (values.cached_input_tokens ?? 0) > values.input_tokens) {
      missingUsage++;
      continue;
    }
    turns++;
    inputTokens += values.input_tokens;
    outputTokens += values.output_tokens;
    cachedTokens += values.cached_input_tokens ?? 0;
  }
  return { measured: turns > 0, complete: turns > 0 && !failures && !missingUsage && !invalidLines,
    turns, failures, tools, invalidLines, missingUsage, inputTokens, cachedTokens, outputTokens };
}

export function plan(store: Store, args: any) {
  const policy = budget(args.budget, args.used, args.step);
  const packet = store.retrieve(args.task, args.query, policy.availableBytes);
  return { policy, packet };
}
