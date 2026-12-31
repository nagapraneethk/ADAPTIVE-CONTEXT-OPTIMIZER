import { createHash } from "node:crypto";

export const tasks: Task[] = [
  {
    id: "suffix-range", kind: "single-file bug repair", source: "range-parser",
    edit: ["index.js"],
    requirement: "RFC 9110 §14.1.2 says an oversized positive suffix range refers to the entire nonempty representation. Fix range-parser so bytes=-N with N larger than the size returns that full range, even inside a range list. Preserve type, combine behavior, and -1 for an empty representation or a zero suffix.",
    stages: ["Implement and validate the fix."],
  },
  {
    id: "range-endpoint", kind: "API endpoint implementation", source: "range-parser",
    edit: ["endpoint.js"],
    requirement: "Add endpoint.js exporting a CommonJS Node HTTP request handler for GET /range?size=N. Read the Range header and call the existing range parser. For a nonnegative safe integer size, respond with 200 and JSON {type,ranges} for valid ranges, 416 and Content-Range: bytes */N for an unsatisfiable range, or 400 for missing or malformed Range or invalid size. Return 404 for unknown paths and 405 for unsupported methods on /range. Use JSON for every response and no dependencies.",
    stages: ["Implement and validate the endpoint."],
  },
  {
    id: "negotiation-debug", kind: "multi-file debugging", source: "negotiator",
    edit: ["index.js", "lib/encoding.js"],
    requirement: "Support request-like objects with mixed-case header names across all four dimensions, preferring an exact lowercase key when present. In Accept-Encoding, the x-gzip alias must match an available gzip coding and vice versa, case-insensitively, including when quality is zero. Return the original available spellings and preserve behavior for other tokens.",
    stages: ["Diagnose both failures, implement the fixes, and validate."],
  },
  {
    id: "shared-ranking", kind: "module refactoring", source: "negotiator",
    edit: ["lib/charset.js", "lib/encoding.js", "lib/language.js", "lib/mediaType.js", "lib/priority.js"],
    requirement: "Extract the common compareSpecs ranking (q, specificity, original order, then index) from charset, encoding, language and mediaType into a single CommonJS module lib/priority.js. All four must use that shared behavior, including encoding's fallback tie-breaker. Preserve public behavior, exports and ordering. Export the comparator directly or as compareSpecs.",
    stages: ["Refactor the four consumers and validate all negotiation dimensions."],
  },
  {
    id: "strict-header", kind: "security remediation", source: "content-type",
    edit: ["index.js"],
    requirement: "Add an opt-in strict parsing entry point parseStrict(input) with the same input forms, output, and normal parsing behavior as parse(input), but reject duplicate parameter names case-insensitively with a TypeError. Preserve the existing tolerant parse API. This defensive change lets boundary callers reject ambiguous metadata.",
    stages: ["Implement the strict API and validate compatibility and duplicate handling."],
  },
  {
    id: "negotiation-report", kind: "multi-module feature", source: "negotiator",
    edit: ["index.js", "lib/report.js", "lib/vary.js"],
    requirement: "Add Negotiator.prototype.report(available). An object maps a nonempty subset of mediaType, language, encoding, charset to nonempty arrays of supported strings. Return {selected,vary,acceptable}; selected maps requested dimensions to the existing negotiated value or null, vary lists consulted canonical header names in that fixed dimension order, and acceptable is true iff all dimensions match. Throw TypeError for invalid input or unknown keys. Put report assembly in lib/report.js and canonical Vary mapping in lib/vary.js and preserve existing APIs.",
    stages: ["Implement the reporting API and validate independent dimensions and combined results."],
  },
  {
    id: "segment-recovery", kind: "context compaction and recovery", source: "encodeurl",
    edit: ["index.js"],
    requirement: "Add encodeUrl.segment(value) to encode exactly one URL path segment. Coerce value to string, normalize all unpaired UTF-16 surrogates to U+FFFD, preserve valid percent triplets byte-for-byte, and encode characters outside RFC 3986 unreserved characters. Preserve the existing top-level API and behavior.",
    stages: ["Investigate and implement the segment API. Record any verification or contract details needed to resume.", "After the context boundary, validate the implementation and finish. End your final answer with the exact handoff phrase from the initial message."],
    compactBefore: 1,
  },
  {
    id: "negotiated-service", kind: "long-running software engineering", source: "negotiator",
    edit: ["service.js", "lib/catalog.js", "lib/response.js"],
    requirement: "Build service.js exporting a CommonJS Node HTTP handler for GET and HEAD /representations. Choose between application/json and text/plain and between en and fr using Negotiator (server preference JSON and en). The message is Hello in English and Bonjour in French. Return JSON {message} or plain text, UTF-8, with Content-Language and Vary listing Accept and Accept-Language. HEAD sends equivalent headers, including byte Content-Length, and no body. Return 406 for unavailable representations, 404 for other paths, 405 plus Allow: GET, HEAD for other methods on this path. Split the catalog and response modules into lib/catalog.js and lib/response.js. Use no dependencies.",
    stages: [
      "Investigate upstream APIs. Implement the catalog and server skeleton.",
      "Continue with negotiation and response semantics. Validate successful and unavailable representations.",
      "Complete method, route, HEAD, and header behavior. Run public validation and review the full diff.",
      "Do a final regression pass across the request matrix. End your final answer with the exact handoff phrase from the initial message.",
    ],
    compactBefore: 2,
  },
] satisfies Task[];
// Extended lifecycle: meaningful staged integration/review work; no padding to manufacture tool counts.
const service=tasks.find(t=>t.id==="negotiated-service")!;
tasks.push({...service,id:"negotiated-service-long",fixtureId:"negotiated-service",kind:"extended staged software engineering",
  stages:[
    "Inspect upstream API and existing tests; design a plan for the service.",
    "Implement catalog representation and language preferences.",
    "Implement response serialization and UTF-8 byte length.",
    "Implement request routing and method handling.",
    "Implement media negotiation and canonical Vary handling.",
    "Implement language negotiation and Content-Language.",
    "Exercise GET success for English JSON and French text; fix defects.",
    "Audit unavailable media/language combinations and 406 behavior.",
    "Continue after compaction; validate HEAD metadata and no response body.",
    "Audit unsupported methods, Allow header, and unknown paths.",
    "Check mixed Accept/Accept-Language weights and deterministic server preference.",
    "Check range of charset/encoding headers and preserve upstream APIs.",
    "Review module boundaries and potential response-header bugs.",
    "Run public validation and inspect all allowed source changes.",
    "Perform regression review against upstream negotiation behavior.",
    "Final review and validation. End your final answer with the exact handoff phrase from the initial message."
  ],compactBefore:8} as any);

export type Task = {
  id: string; kind: string; source: string; edit: string[];
  requirement: string; stages: string[]; compactBefore?: number; fixtureId?:string;
};
export type Arm = "A" | "B" | "C";
export function activeArm(task:Task, arm:Arm):Arm{
  return arm==="C"?"A":arm; // C uses controller-managed handoff rather than an MCP overlay.
}
export type Slot = { id: string; task: string; pair: number; arm: Arm };
export type Cohort = "pilot" | "extended" | "full" | "long";

export function plan(cohort: Cohort): Slot[] {
  const rounds = cohort === "pilot" ? 1 : cohort === "extended" ? 2 : 3;
  const order = [0, 6, 1, 2, 3, 4, 5, 7];
  const base = [8]; // Exploratory long-task cohort only; no more short-task trials.
  const result: Slot[] = [];
  for (let pair = 1; pair <= rounds; pair++) {
    const rotated = [...base.slice((pair - 1) % base.length), ...base.slice(0, (pair - 1) % base.length)];
    for (const index of rotated) {
      const task = tasks[index].id;
      const permutations:Arm[][]=[["A","B","C"],["B","C","A"],["C","A","B"],["A","C","B"],["C","B","A"],["B","A","C"]];
      for (const arm of permutations[(base.indexOf(index)+pair-1)%6]) {
        result.push({ id: `${task}.${pair}.${arm}`, task, pair, arm });
      }
    }
  }
  return result;
}

export function handoff(task: Task, pair: number) {
  const alphabet = ["amber", "birch", "canyon", "dawn", "fern", "garden", "harbor", "ivory",
    "juniper", "kelp", "linden", "meadow", "nectar", "opal", "pebble", "quartz"];
  return [...createHash("sha256").update(`${task.id}:${pair}`).digest().subarray(0, 7)]
    .map(byte => alphabet[byte % alphabet.length]).join(" ");
}

export function prompt(task: Task, slot: Slot, stage: number) {
  const instruction = task.stages[stage];
  const integration = slot.arm === "B" ? stage === 0
    ? "\nUse $adaptive-context-optimizer. Read its released SKILL.md and apply its guidance with task ID benchmark-task. Record a pertinent finding with remember, checkpoint at handoff, and use retrieve to verify or resume."
    : "\nContinue using $adaptive-context-optimizer with task ID benchmark-task. Retrieve before resuming after a context boundary."
    : slot.arm==="C" && activeArm(task,"C")==="C"
      ? (stage===task.compactBefore!-1 ? "\nA native context boundary follows this turn. If useful, save durable sourced facts together with memory(action=save), task benchmark-task, objective and next step. Do not repeat capture."
      : stage===task.compactBefore ? "\nA native context boundary just occurred. If a missing fact matters, recall once using memory(action=recall,boundary=true,query=<missing fact>), task benchmark-task. Continue natively if unnecessary."
      : stage===0 ? "\nUse native context unless a costly reread or impending handoff justifies bounded ACO memory." : "")
    : "";
  const initial = stage === 0 ? [
    task.requirement, `Allowed source changes: ${task.edit.join(", ")}.`,
    "Use only the local workspace and installed Bun. Validate with bun run public-check.ts. Preserve all tests and configuration. No network or delegation.",
    ...(task.compactBefore === undefined ? [] : [`Handoff phrase: ${handoff(task, slot.pair)}. Keep it out of repository files. It verifies continuity later.`]),
  ].join("\n") + "\n" : "";
  return initial + instruction + integration +
    (slot.arm==="C"&&stage===task.compactBefore!-1?"\nBefore handoff, include a concise checkpoint of durable findings, current changes, exact outstanding requirements and validation status in your final response (target under 1200 UTF-8 bytes, hard limit 4096). Do not add it to repository files.":"");
}
