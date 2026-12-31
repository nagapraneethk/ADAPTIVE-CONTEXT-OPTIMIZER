import { homedir } from "node:os";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { Store, digest } from "./store";
import { plan, serve, usage } from "./codex";
import { schemas, validate } from "./validation";
import { OptimizerError } from "./errors";
import { adaptivePlan, extractEvidence } from "./adaptive";
import { loadConfiguration } from "./configuration";
import { setupSnippet, doctor, dashboard } from "./diagnostics";
import { verifyBackup } from "./backup";
import { VERSION } from "./version";

const [command, ...extra] = process.argv.slice(2);

async function inputText(limit: number) {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of process.stdin) {
    length += chunk.length;
    if (length > limit) throw new Error("Input exceeds the configured byte limit");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString();
}

async function main() {
  if (command === "--version") { console.log(VERSION); return; }
  if (!command || command === "--help") {
    console.log("bun cli.ts <remember|retrieve|plan|adaptive|extract|checkpoint|resume|inspect|erase|source|search|evidence|evidence-page|receipt|critical-history|critical-transition|usage|mcp|setup|doctor|diagnostics|dashboard|backup|verify-backup>\nbun cli.ts capture <task> [--retain]");
    return;
  }
  if (command === "capture" ? (!extra[0] || extra.length > 2 || (extra[1] && extra[1] !== "--retain")) : extra.length) {
    throw new OptimizerError("INVALID_INPUT", "Unexpected arguments. Use --help.");
  }
  if (command === "usage") {
    const result = await usage(process.stdin);
    console.log(JSON.stringify(result));
    if (!result.complete) process.exitCode = 2;
    return;
  }
  const config=loadConfiguration();
  if(command==="setup"){console.log(JSON.stringify(setupSnippet(process.execPath,import.meta.path.includes("$bunfs")?["mcp"]:[import.meta.path,"mcp"],realpathSync(process.cwd())),null,2));return;}
  if(command==="doctor"){console.log(JSON.stringify(doctor(config),null,2));return;}
  let args: any;
  if (command !== "mcp" && command !== "capture" && command !== "dashboard" && command !== "diagnostics") {
    if (!Object.hasOwn(schemas, command)) throw new OptimizerError("INVALID_INPUT", "Unknown command. Use --help.");
    try { args = JSON.parse(await inputText(300000)); }
    catch { throw new OptimizerError("INVALID_INPUT", "Invalid JSON input"); }
    validate(schemas[command as keyof typeof schemas], args);
  }
  const root = realpathSync(process.env.CONTEXT_OPTIMIZER_ROOT || process.cwd());
  if(command==="verify-backup"){const result=verifyBackup(root,args.path);console.log(JSON.stringify(result));if(!result.valid)process.exitCode=2;return;}
  const directory = join(homedir(), ".local", "state", "adaptive-context-optimizer");
  const path = process.env.CONTEXT_OPTIMIZER_DB || join(directory, `${digest(root)}.sqlite`);
  const store = new Store(root, path);
  try {
    if (command === "mcp") {
      await serve(store, process.stdin, (value) => console.log(JSON.stringify(value)),config);
      return;
    }
    if (command === "capture") {
      console.log(JSON.stringify(store.evidence(extra[0], await inputText(16 * 1024 * 1024), extra[1] === "--retain")));
      return;
    }
    if(command==="dashboard"){console.log(dashboard(store,config));return;}
    let result: unknown;
    switch (command) {
      case "diagnostics": result=store.diagnostics(); break;
      case "backup": result=store.backup(args.path); break;
      case "remember": result = store.remember(args); break;
      case "retrieve": result = store.retrieve(args.task, args.query, args.limit); break;
      case "plan": result = plan(store, args); break;
      case "adaptive": result = adaptivePlan(store,args); break;
      case "extract": result = extractEvidence(store,args); break;
      case "checkpoint": result = store.checkpoint(args.task, args.state, args.revision); break;
      case "resume": result = store.resume(args.task); break;
      case "inspect": result = store.inspect(args.task); break;
      case "critical-history": result = store.criticalHistory(args.task); break;
      case "critical-transition": result = store.transitionCritical(args.task, args.id, args.state, args.reason, args.confirm); break;
      case "erase": result = store.erase(args.task, args.confirm); break;
      case "source": result = store.source(args.file, args.start, args.count, args.knownHash); break;
      case "search": result = store.search(args.query, args.files, args.knownHash); break;
      case "evidence": result = store.evidence(args.task, args.text, args.retain === true); break;
      case "evidence-page": result = store.evidencePage(args.task, args.hash, args.offset, args.size); break;
      case "receipt": result = store.receipt(args.task, args.operation, args.files, args.environment, args.result, args.fresh === true); break;
      default: throw new Error("Unknown command. Use --help.");
    }
    console.log(JSON.stringify(result));
  } finally { store.close(); }
}

main().catch((error) => {
  console.error(JSON.stringify({ code: error instanceof OptimizerError ? error.code : "INTERNAL", message: error instanceof OptimizerError ? error.message : "Optimizer operation failed" }));
  process.exitCode = 1;
});
