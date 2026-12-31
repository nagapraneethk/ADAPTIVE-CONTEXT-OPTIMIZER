# Unpublished ACO v1.1 long-task candidate

This is a new, separately fingerprinted controller experiment. The released ACO v1.0.0 bytes, historical 80-run evidence, v1.1 adaptive-memory experiments, output-budget experiments, and fixed reset artifacts remain untouched. No README or release is updated by this runner.

## Workloads and comparisons

Two pinned MIT upstream snapshots: Negotiator (multi-module multilingual HTTP document catalog) and range-parser (multi-module asset download API). Each has 34 ordered substantive stages with cumulative public behavior tests, independent hidden tests and upstream regression cases. The stages specify actual engineering requirements, not synthetic tool calls or artificial large output. A controller-only reference implementation validates the graders before each live cohort using real local HTTP inside Docker. It is never copied into a model workspace. Independent grading forbids unrelated edits and test tampering. Offline tests use a synchronous HTTP adapter without sockets; Docker preflight verifies real HTTP.

A = native Codex, B = exact released ACO v1.0.0 integration, C = experimental host controller using the same isolated native Codex, no extra MCP or skill. All three use identical task requirements, public and hidden checks, repository bytes, model, reasoning effort, runtime image, container security, and native automatic compaction. No forced midpoint compaction.

C uses native output limit 2048 tokens plus concise source-read guidance. The public runner's --compact flag retains all checks, exit status, exact failure details and final counts while omitting individual successful lines; it is available to all arms and explicitly requested by C. No transcript or billing counters are rewritten. The native limit can truncate useful results, so instructions explicitly ask for targeted follow-up on truncation.

Adaptive reset decision uses the last provider-reported request input/output and cache counts at the last three completed stages, not cumulative billed tokens. This is a context-size proxy, not a private Codex window measurement. Avoid resets below 64k, under 8192 growth over those samples, while all three cache ratios exceed or equal 95% and context is below 100k, within six stages of the last reset, near the finish, or after two resets. Thresholds are preregistered heuristics, not proven-optimal. If warranted, ask for a checkpoint in the next existing model turn, accept only a bounded nonempty checkpoint containing the original continuity phrase; otherwise defer. The next stage starts a fresh native thread with immutable accumulated stage requirements and the model-authored checkpoint (no additional inference or MCP). Verify thread identity, workspace binding, effective output limit and worker isolation. Preserve every reported counter, replay both threads and reject incomplete evidence. Reset may never trigger; report that rather than claiming a reset improvement.

Same input and stage sequence are matched across arms. Record immutable stage workspace tree hashes, matching prefix length, context peak, raw observed command output bytes where supplied, commands/file changes/MCP counts and elapsed time. A match means identical workspace bytes at a common stage, NOT identical model history or command sequence. Replay the candidate decision rule on the exact native observed prefix only up to its first proposed checkpoint (no counterfactual savings estimate). An actual shared live-thread fork has not been implemented; the benchmark compares independent end-to-end runs.

## Gates

Pilot 3 runs (one matched triple); extended 6 runs (both tasks); long/full 18 runs (three interleaved pairs of each task). Nested, with no repeated successful runs. Native baseline must actually execute 100–200 completed commandExecution/fileChange items per task; turns, stages, MCP calls and synthetic actions do not count. B and C operation counts are measured and can differ. Workloads may not meet the target in practice; the runner will explicitly fail that gate rather than manufacture tool counts.

Require all independently graded correctness and continuity checks, exactly one inference-started attempt per slot, verified complete usage, all A/B/C comparisons on the same inputs, C at least 10% fewer total reported tokens and 10% lower cache-aware API-equivalent cost than **both** A and B per matched triple, normalized zero-cache cost no worse, and at least 5% less end-to-end wall time. The standard-rate cost estimate is not actual subscription billing. Any observed automatic compaction is conservatively ineligible for a fully metered release comparison, because standalone compaction cost may be missing. Retain attempts, report partial coverage, and stop before further inference when a cohort fails. Retries after an inference-started attempt remain visible and disqualify this strict gate.

Only the completed 18-run cohort can be release-eligible. This does not establish universal savings. No automatic publication; review all results first.

## Run

Use the previous pinned image, same GPT-6.2 Sol model, Bun 1.2.22, Codex 0.180.0, dedicated credentials and the dated pricing rate card. Allocate a NEW private output under /Volumes/MacSSD/ACO-Benchmarks. Container staging remains a small private directory under $HOME/ACO-Benchmark-Temp, preserving the external-worker boundary.

```sh
bun test
bun benchmarks/real-world-v11-long/main.ts preflight pilot
bun benchmarks/real-world-v11-long/main.ts run pilot --approve-live &&
bun benchmarks/real-world-v11-long/main.ts run extended --approve-live &&
bun benchmarks/real-world-v11-long/main.ts run long --approve-live
```

Use `report pilot`, `report extended` or `report long` on the same output directory to inspect any stopped run. Reports are retained as report-COHORT.json. Keep the same environment and output path when resuming. Model approval requires --approve-live; explicit --retry-incomplete/--recover never hides prior attempts. Default per-slot ceilings are 24M reported tokens, 450 tools, one hour (not a claim about expected usage). The next cohort is blocked automatically by the previous gate.

## Pinned HTTP transport compatibility

Live reference preflight on Bun 1.2.22 showed automatic Content-Length: 0 on empty 304 responses and canonicalization of an encoded dot-segment target to an unknown route. Only the two specific 304 length expectations accept either omitted or exactly zero; both still check status, an empty body and required headers. Other lengths remain exact. The traversal case uses a raw origin-form loopback request (not a URL-normalizing client) and accepts only safe rejection with 400 or 404; malformed percent escapes and decoded slash cases still require 400. Offline and live graders use the same explicit expectation comparator. Both reference workloads print exact failed checks before withholding inference. New fingerprint required; previous preflight evidence has no live inference.
