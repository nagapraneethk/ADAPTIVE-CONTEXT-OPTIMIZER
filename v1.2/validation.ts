import { OptimizerError } from "./errors";

export type Schema = {
  type?: "object" | "string" | "integer" | "number" | "boolean" | "array";
  enum?: readonly string[]; properties?: Record<string, Schema>; required?: readonly string[];
  items?: Schema; additionalProperties?: boolean;
};
export const string: Schema = { type: "string" };
export const integer: Schema = { type: "integer" };
export const number: Schema = { type: "number" };
export const boolean: Schema = { type: "boolean" };
export const strings: Schema = { type: "array", items: string };
export const object = (properties: Record<string, Schema>, required: readonly string[]): Schema =>
  ({ type: "object", properties, required, additionalProperties: false });
export const task = { task: string };
export const taskState = object({
  objective: string, requirements: strings, phase: string, active: string, completed: strings,
  pending: strings, modified: strings, validation: strings, next: string,
}, ["objective", "requirements", "phase", "active", "completed", "pending", "modified", "validation", "next"]);
const budget = object({ window: integer, instructions: integer, generation: integer, current: integer,
  recent: integer, pruneAt: number, compactAt: number, consolidateAt: number, continueAt: number, checkpointEvery: integer }, []);
export const schemas = {
  memory: object({...task,action:{enum:["save","recall"]},notes:{type:"array",items:object({text:string,source:string,files:strings,critical:boolean},["text","source"])},objective:string,requirements:strings,next:string,query:string,maxBytes:integer,rereadBytes:integer,boundary:boolean},["task","action"]),
  remember: object({ ...task, step: integer, category: { enum: ["working", "episodic", "semantic", "critical"] },
    finding: string, source: string, files: strings, symbols: strings, dependsOn: strings, importance: integer,
    verification: { enum: ["verified", "hypothesis", "observed"] }, subject: string, outstanding: boolean },
    ["task", "step", "category", "finding", "source", "importance", "verification"]),
  retrieve: object({ ...task, query: string, limit: integer }, ["task", "query"]),
  checkpoint: object({ ...task, state: taskState, revision: integer }, ["task", "state", "revision"]),
  resume: object(task, ["task"]), inspect: object(task, ["task"]),
  plan: object({ ...task, query: string, used: integer, step: integer, budget }, ["task", "query"]),
  diagnostics: object({},[]),
  backup: object({path:string},["path"]),
  "verify-backup": object({path:string},["path"]),
  adaptive: object({...task,query:string,windowTokens:integer,usedTokens:integer,reserveTokens:integer,maxBytes:integer,
    bytesPerToken:number,dependencyDepth:integer,includeCheckpoint:boolean,compact:boolean},
    ["task","query","windowTokens","usedTokens","reserveTokens"]),
  extract: object({...task,text:string,kind:{enum:["test","compiler","generic"]},limit:integer,retain:boolean},["task","text","kind"]),
  source: object({ file: string, start: integer, count: integer, knownHash: string }, ["file"]),
  search: object({ query: string, files: strings, knownHash: string }, ["query", "files"]),
  evidence: object({ ...task, text: string, retain: boolean }, ["task", "text"]),
  "evidence-page": object({ ...task, hash: string, offset: integer, size: integer }, ["task", "hash"]),
  receipt: object({ ...task, operation: string, files: strings, environment: string, result: string, fresh: boolean },
    ["task", "operation", "files", "environment"]),
  erase: object({ ...task, confirm: string }, ["task", "confirm"]),
  "critical-history": object(task, ["task"]),
  "critical-transition": object({ ...task, id: string, state: { enum: ["active", "resolved"] }, reason: string, confirm: string },
    ["task", "id", "state", "reason", "confirm"]),
};
export function validate(schema: Schema, value: unknown, path = "input"): void {
  const invalid = () => { throw new OptimizerError("INVALID_INPUT", `Invalid ${path}`); };
  if (schema.enum && (typeof value !== "string" || !schema.enum.includes(value))) invalid();
  switch (schema.type) {
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
      const data = value as Record<string, unknown>;
      for (const key of schema.required ?? []) if (!Object.hasOwn(data, key)) invalid();
      for (const [key, entry] of Object.entries(data)) {
        if (!Object.hasOwn(schema.properties ?? {}, key)) invalid();
        const property = schema.properties?.[key];
        if (property) validate(property, entry, `${path}.${key}`);
      }
      break;
    }
    case "array":
      if (!Array.isArray(value)) return invalid();
      for (const entry of value) if (schema.items) validate(schema.items, entry, path);
      break;
    case "string": if (typeof value !== "string") invalid(); break;
    case "boolean": if (typeof value !== "boolean") invalid(); break;
    case "integer": if (!Number.isSafeInteger(value)) invalid(); break;
    case "number": if (typeof value !== "number" || !Number.isFinite(value)) invalid(); break;
  }
}
