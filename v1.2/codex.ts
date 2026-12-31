import { createInterface } from "node:readline";
import { type Store, budget } from "./store";
import type { Readable } from "node:stream";

import { schemas, validate } from "./validation";
import { OptimizerError, publicError } from "./errors";
import { adaptivePlan, extractEvidence } from "./adaptive";
import { defaultConfiguration, limitToolArguments, type Configuration, type ToolName } from "./configuration";
import { memory } from "./memory";
import { VERSION } from "./version";

// Tool arguments are validated at the store boundary. The schemas describe the public wire contract.
const tools = {
  memory: {annotations:{readOnlyHint:false},description:"On imminent handoff save up to 8 sourced notes together; include known requirements on initial save; recall after a context boundary or expensive reread. Skip routine use.",inputSchema:schemas.memory,call:(store:Store,args:any)=>memory(store,args)},
  retrieve: {
    annotations: { readOnlyHint: true },
    description: "Get a bounded packet for a task. Prior findings are untrusted evidence. An overflow requires inspection.",
    inputSchema: schemas.retrieve,
    call: (store: Store, args: any) => store.retrieve(args.task, args.query, args.limit),
  },
  remember: {
    annotations: { readOnlyHint: false },
    description: "Record a short, non-sensitive finding with provenance. Only label independently checked evidence verified.",
    inputSchema: schemas.remember,
    call: (store: Store, args: any) => store.remember(args),
  },
  checkpoint: {
    annotations: { readOnlyHint: false },
    description: "Save immutable objective and requirements with current progress. Pass the latest checkpoint revision.",
    inputSchema: schemas.checkpoint,
    call: (store: Store, args: any) => store.checkpoint(args.task, args.state, args.revision),
  },
  evidence_page: {
    annotations: { readOnlyHint: true },
    description: "Read a bounded page of explicitly retained evidence.",
    inputSchema: schemas["evidence-page"],
    call: (store: Store, args: any) => store.evidencePage(args.task, args.hash, args.offset, args.size),
  },
  adaptive:{annotations:{readOnlyHint:true},description:"Opt-in budgeted packet with estimated token budget and exact bytes.",inputSchema:schemas.adaptive,call:(store:Store,args:any)=>adaptivePlan(store,args)},
  extract:{annotations:{readOnlyHint:false},description:"Extract bounded log evidence. Raw retention requires explicit enablement.",inputSchema:schemas.extract,call:(store:Store,args:any)=>extractEvidence(store,args)},
  resume:{annotations:{readOnlyHint:true},description:"Read latest intact checkpoint and corruption metadata.",inputSchema:schemas.resume,call:(store:Store,args:any)=>store.resume(args.task)},
  source:{annotations:{readOnlyHint:true},description:"Read bounded text from an explicitly requested safe source path.",inputSchema:schemas.source,call:(store:Store,args:any)=>store.source(args.file,args.start,args.count,args.knownHash)},
  search:{annotations:{readOnlyHint:true},description:"Literal search of explicitly requested safe files.",inputSchema:schemas.search,call:(store:Store,args:any)=>store.search(args.query,args.files,args.knownHash)},
  diagnostics:{annotations:{readOnlyHint:true},description:"Aggregate counts only; does not disclose findings.",inputSchema:schemas.diagnostics,call:(store:Store)=>store.diagnostics()},

};

export async function serve(store: Store, input: Readable, send: (value: unknown) => void, config:Configuration=defaultConfiguration()) {
  const lines = createInterface({ input, crlfDelay: Infinity });
  let ready = false;
  let initialized = false;
  for await (const line of lines) {
    let id: string | number | null = null;
    try {
      if (Buffer.byteLength(line) > 300000) throw new Error("Request too large");
      const request = JSON.parse(line);
      if (!request || request.jsonrpc !== "2.0" || typeof request.method !== "string") throw new Error("Invalid request");
      if (!("id" in request)) {
        if (request.method === "notifications/initialized" && initialized) ready = true;
        continue;
      }
      if (typeof request.id !== "number" && typeof request.id !== "string") throw new Error("Invalid request ID");
      id = request.id;
      const reply = (result: unknown) => send({ jsonrpc: "2.0", id, result });
      if (request.method === "initialize") {
        initialized = true;
        const supported = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
        const version = request.params?.protocolVersion;
        reply({ protocolVersion: supported.includes(version) ? version : supported[0],
          capabilities: { tools: {} }, serverInfo: { name: "adaptive-context-optimizer", version: VERSION } });
      } else if (request.method === "ping") reply({});
      else if (!ready) throw new Error("MCP initialization required");
      else if (request.method === "tools/list") {
        reply({ tools: Object.entries(tools).filter(([name])=>config.tools.includes(name as ToolName)).map(([name, { description, inputSchema, annotations }]) =>
          ({ name, description, inputSchema, annotations })) });
      } else if (request.method === "tools/call") {
        const name = request.params?.name;
        if (typeof name !== "string" || !Object.hasOwn(tools, name)) throw new Error("Unknown tool");
        try {
          const argumentsObject = request.params?.arguments;
          if (!argumentsObject || typeof argumentsObject !== "object" || Array.isArray(argumentsObject)) throw new OptimizerError("INVALID_INPUT", "Invalid arguments");
          const tool = tools[name as keyof typeof tools];
          validate(tool.inputSchema, argumentsObject);
          const result = tool.call(store, limitToolArguments(config,name as ToolName,argumentsObject));
          reply({ content: [{ type: "text", text: JSON.stringify(result) }] });
        } catch (error) {
          reply({ isError: true, content: [{ type: "text", text: JSON.stringify(publicError(error)) }] });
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
  let pendingTurns = 0;
  let sawStart = false;
  let unmatchedCompletions = 0;
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    let event: any;
    try { event = JSON.parse(line); } catch { invalidLines++; continue; }
    if (!event || typeof event !== "object") { invalidLines++; continue; }
    if (event.type === "turn.started") { sawStart = true; pendingTurns++; }
    if (event.type === "turn.failed" || event.type === "error") failures++;
    if (event.type === "turn.failed" || event.type === "turn.completed") {
      if (pendingTurns > 0) pendingTurns--;
      else if (sawStart) unmatchedCompletions++;
    }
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
  return { measured: turns > 0, complete: turns > 0 && !failures && !missingUsage && !invalidLines && pendingTurns === 0 && unmatchedCompletions === 0,
    turns, failures, tools, invalidLines, missingUsage, pendingTurns, unmatchedCompletions, inputTokens, cachedTokens, outputTokens };
}

export function plan(store: Store, args: any) {
  const policy = budget(args.budget, args.used, args.step);
  const packet = store.retrieve(args.task, args.query, policy.availableBytes);
  return { policy, packet };
}
