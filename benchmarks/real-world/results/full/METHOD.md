# Real-world benchmark: Codex vs Codex + ACO v1.0.0

## Reproduce the four-run pilot

Use a full checkout with release commit `87c0f56124f185f5ea5b4a1b51dc1499e3569cfa`, Bun **1.2.22**, native Codex **0.180.0** on the controller and in the pinned Linux amd64/arm64 Docker image. Both arms use the native app-server plus a dedicated `exec-server` worker over stdio; network-none Docker is the external sandbox, rather than the default local Codex sandbox. No separate Linux VM is required on a Docker Desktop host. Local command execution is disabled. Model inference and the treatment's unchanged ACO stdio server remain on the controller; a per-attempt authenticated loopback Streamable HTTP bridge is needed for native MCP when the local execution environment is disabled. The worker sees only the small public worktree and, for B, a read-only copy of the released skill. Neither authentication nor the optimizer's DB is mounted in Docker. Workers use a read-only root, dropped capabilities, no-new-privileges, non-root UID/GID, bounded resources, and normal Docker security settings. The evaluator uses a separate network-free container. The external sandbox and MCP transport are part of the measured workflow; this comparison does not claim equivalent performance for the default local sandbox. The image build verifies the pinned Codex artifact. [Codex release assets](https://github.com/openai/codex/releases/expanded_assets/rust-v0.180.0).

From the repository root:

```sh
bun test
bun benchmarks/real-world/main.ts offline
bun benchmarks/real-world/main.ts plan pilot

docker pull oven/bun:1.2.22
base_image="$(docker image inspect --format '{{index .RepoDigests 0}}' oven/bun:1.2.22)"
docker build --build-arg "BUN_IMAGE=$base_image" -t aco-real-world:1.0.0 \
  -f benchmarks/real-world/Dockerfile benchmarks/real-world
export ACO_RW_IMAGE="$(docker image inspect --format '{{.Id}}' aco-real-world:1.0.0)"
mkdir -p "$HOME/ACO-Benchmark-Temp"
chmod 700 "$HOME/ACO-Benchmark-Temp"
export ACO_RW_OUTPUT="$(mktemp -d /tmp/aco-real-world.XXXXXX)"
bun benchmarks/real-world/main.ts preflight
```

Use a dedicated Codex account across both arms and every promotion. For API authentication, inject `OPENAI_API_KEY` into the shell from your secret manager. For ChatGPT authentication, set `ACO_RW_AUTH_FILE` to a dedicated, pre-authenticated Codex `auth.json` outside the checkout, mode 0600. A private per-attempt copy stays on the host controller and is removed on normal cleanup; it is never mounted in the worker. A credential that requires refresh can halt the cohort. The harness does not import your normal Codex state. Run container preflight without credentials. Each live command reruns both arms of credential-free preflight before starting inference. On Docker Desktop the output directory can be on an external SSD even if Docker cannot bind it: the harness temporarily stages only bounded worktrees in the private shared internal directory, grades in a separate container, and copies validated worktree bytes to the retained output. An abruptly killed controller may leave temporary private staging data; remove abandoned staging only after verifying the benchmark process and its worker are stopped. Keep the exact image ID, base image digest, account, and output location for promotion.

Before live work, test the exact selected model using the dedicated account. Model availability depends on account and provider; changing the model requires a fresh experiment directory. For cost reporting, set `ACO_PRICE_MODEL` to the selected model (required when overriding the original model), `ACO_INPUT_USD_PER_MTOK`, `ACO_CACHED_USD_PER_MTOK`, `ACO_OUTPUT_USD_PER_MTOK`, `ACO_PRICE_SOURCE` (public HTTPS rate card), and `ACO_PRICE_EFFECTIVE_DATE` (YYYY-MM-DD) from a verified USD rate card for the named model. Omit all three rates if pricing is unavailable. Record them before your first run if you want the same cohort to report costs.

Run these commands only after explicitly approving live inference:

```sh
bun benchmarks/real-world/main.ts run pilot --approve-live
bun benchmarks/real-world/main.ts report pilot
```

The report is written to `$ACO_RW_OUTPUT/reports/pilot/comparison.md`, with `summary.json` and sanitized per-attempt JSONL under `evidence/`. Optional `report full --readme` writes `README-section.md` only after all 80 final slots have verified measurements and both arms pass all 40 pairs. Its links expect the reviewed summary and sanitized evidence to be placed under `benchmarks/real-world/results/full/` if you choose to publish. Add the explicit `--publish-readme` flag to `report full --readme` to copy only validated sanitized artifacts into the checkout and replace the existing benchmark section. It never commits or pushes; review the generated README and evidence before doing so.

### Promotion and interruption

```sh
bun benchmarks/real-world/main.ts run extended --approve-live
bun benchmarks/real-world/main.ts run full --approve-live
bun benchmarks/real-world/main.ts run pilot --approve-live --recover --retry-incomplete
```

Extended and full reuse prior slots only when the experiment fingerprint and retained evidence hashes match. The fingerprint binds the runtime image, platform, model and effort, ACO release bytes, harness and fixture code, pricing, auth mode, and all budgets. Changing one requires a fresh output directory. `--recover` reconciles an interrupted attempt and releases a dead local owner's lock. `--retry-incomplete` starts a new isolated attempt for quota, interruption, or unavailable measurement, and keeps every earlier receipt. A measured correctness failure retains its original slot. An account or host interruption can leave a partially billed attempt in the dataset. The controller stops scheduling on quota and reports unstarted slots.

| Budget setting | Default | Scope |
|---|---:|---|
| `ACO_RW_RUN_MS` | 1,200,000 | Codex process, startup, turns, and requested compaction |
| `ACO_RW_GRADE_MS` | 45,000 | Each independent grading suite |
| `ACO_RW_MAX_TOKENS` | 5,000,000 | Stop after observed usage crosses the per-attempt limit |
| `ACO_RW_MAX_TOOLS` | 250 | Stop after reported tool completions cross the per-attempt limit |

Token and tool budgets are reactive and can overshoot while a response or tool is in flight. The trace reader also bounds event size and total stream size. A timeout preserves partial evidence, and a retry begins with fresh Codex state, workspace and database.

## Experimental design

- A uses native Codex with provider caching, normal automatic compaction, and standard local coding tools. B adds the verified v1.0.0 skill and default `retrieve`, `remember`, `checkpoint`, and `evidence_page` MCP schema. B gets explicit instructions to apply the skill. Both use the same pinned model selected by `ACO_RW_MODEL` (default `gpt-5.6-sol`), **medium** effort, provider defaults, fresh ephemeral threads, and identical task prompts and schedules apart from that integration.

- Pilot consists of one pair each for the single-file repair and compaction workload. Extended contains one pair per task. Full contains five pairs per task. Arm order alternates, with 20 A-first and 20 B-first pairs in full. The first round begins with the pilot, task order rotates by round, and pairs execute serially to limit host load and time-of-day imbalances. Provider cache state is uncontrolled and measured. Balanced order does not guarantee equal cache hits.

- The controller checks effective Codex config layers, memory/web/agent flags, skill discovery, active model and reasoning effort, instruction sources, and MCP inventory using the native app-server. Every containerized attempt inspects the worker, verifies local RPC command execution is rejected, and tests workspace write access, denial of a private synthetic marker, removal of credential-related environment variables, and denial of external network access. All measured attempts require completed model-issued shell commands, a verified worker binding after each model turn and independently graded edits. B must show successful native agent calls to `remember`, `checkpoint`, and `retrieve` for a valid treatment measurement. A subsequent direct offline call cannot substitute for that live evidence.

- Each run gets a fresh public worktree and Codex home. B additionally gets a private SQLite database and a read-only mount of the released ACO code. The source snapshot contains upstream tracked files, including their licenses and original tests. The controller holds the hidden inputs, expected values, and scoring code outside the coding container. Session state and generated source stay in the private output directory outside Git.

## Workload provenance

These are **benchmark-authored issues and change requests** against actual upstream source trees. They use pinned code and independently checked behavior. The links identify source provenance. Only the first case claims a specific upstream standards mismatch. Vendored fixture JSON stores the full tracked tree, license, Git commit and tree IDs, and npm package metadata. The controller reconstructs the Git tree from the file bytes and modes before materialization. There are no runtime package dependencies. Upstream dev tools are recorded in each snapshot's `package.json` and are not installed. The harness runs with Bun 1.2.22 and native Node-compatible APIs.

| Issue | Provenance and baseline falsifier |
|---|---|
| `suffix-range` | [range-parser 1.2.1 (MIT)](https://github.com/jshttp/range-parser/tree/0f56ff8d4b579599f9f225f0a19f4ef1628c585f). Oversized suffix on a ten-byte representation returns an unsatisfiable result. [RFC 9110 §14.1.2](https://www.rfc-editor.org/rfc/rfc9110.html#section-14.1.2). |
| `range-endpoint` | [range-parser 1.2.1 (MIT)](https://github.com/jshttp/range-parser/tree/0f56ff8d4b579599f9f225f0a19f4ef1628c585f). The prescribed Node HTTP handler is absent. |
| `negotiation-debug` | [negotiator 1.0.0 (MIT)](https://github.com/jshttp/negotiator/tree/f808e27873670e11022220cbcb61a3eb2810dc01). Request-like mixed-case headers and a legacy encoding alias do not select the prescribed representations. |
| `shared-ranking` | [negotiator 1.0.0 (MIT)](https://github.com/jshttp/negotiator/tree/f808e27873670e11022220cbcb61a3eb2810dc01). Multiple modules own copies of the ranking logic. Existing functional checks pass on the baseline. |
| `strict-header` | [content-type 1.0.5 (MIT)](https://github.com/jshttp/content-type/tree/6115a4064e4dfd9845241c3f89c233ee2423deeb). An opt-in strict boundary parser is absent. This is defensive handling of ambiguous metadata without an external advisory claim. |
| `negotiation-report` | [negotiator 1.0.0 (MIT)](https://github.com/jshttp/negotiator/tree/f808e27873670e11022220cbcb61a3eb2810dc01). No combined selection report or canonical Vary mapping. |
| `segment-recovery` | [encodeurl 2.0.0 (MIT)](https://github.com/pillarjs/encodeurl/tree/5f2205efe622fc7972c4e45ed7cbe7f8d652c299). The segment-only API is absent. Two turns surround a requested native compaction. |
| `negotiated-service` | [negotiator 1.0.0 (MIT)](https://github.com/jshttp/negotiator/tree/f808e27873670e11022220cbcb61a3eb2810dc01). Four scheduled build, integration, and review turns with one native compaction exercise a small multi-module HTTP service. |

## Correctness and evidence

Both arms receive the same public test. The controller evaluates expected values for separate public, hidden, and regression groups. It grades observable behavior, including actual loopback HTTP requests, with a structural requirement for the refactor. Regression cases are authored to cover existing upstream contracts, with additional checks on the released ACO baseline. This is not a run of each upstream repository's full dev-tool suite. Only proposed source paths are mutable. The grader refuses changed tests, unexpected paths, links, special files and executable source modifications. It re-hashes the worktree after grading. Hidden inputs enter only the network-free grading container through stdin; expected values stay in the controller. The generic probe validates observations and isolates generated code but is not a proof that adversarial submissions cannot overfit tests.

The two continuation tasks use a synthetic phrase introduced once, independently checked at the end after a reported compaction. A turn that merely claims to have compacted or continued earns no continuity pass. This tests same-thread, post-compaction recovery, and does not measure recall across separate threads. Run-level recovery after interruption is a scheduler feature and does not revive a half-completed inference.

The engine emits actual native app-server JSONL. The collector projects its events onto a typed allowlist and records aggregate usage, item status and timings, correlation IDs, compaction, and packet text-block bytes. Command and internal item identifiers are keyed fingerprints scoped to an attempt. It discards raw prompts, reasoning, commands, paths, output, raw MCP payloads, provider text, and auth responses. Session files and SQLite are private, and are excluded from reports. [App-server protocol](https://developers.openai.com/codex/app-server/).

The input counter includes cached input and output includes reasoning when the provider reports it. The collector uses cumulative usage, checks count invariants, and requires fresh usage for every scheduled turn including compaction. Native Codex may emit a local context-size estimate in its latest usage field during history recomputation (positive total with all breakdown counters explicitly zero). This is not billed usage: the collector records the estimate separately only when cumulative measured counts are unchanged; it never adds the estimate or treats it as fresh provider usage. If compaction does not report fresh usage, the measurement remains incomplete. Provider-reported totals account for treatment prompts, skills, tool schemas and tool responses in context. The app-server cannot prove usage for an unreported request, failed retry, or provider-side work outside the thread. An observed provider error, missing or malformed counter, unobserved forced compaction, uncompleted tool, or unverified integration invalidates the full measurement. Partial counters remain in the JSON views. Commands are counted when Codex reports completed tool items. Repeated reads cover successful, parseable exact `cat` commands only. Packet sizes are received UTF-8 text payload bytes and exclude protocol framing. Capture and retrieval times are Codex-reported MCP durations, including overhead visible to Codex.

## Analysis

API-equivalent cost applies independent uncached input, cached input, and output rates per million tokens. Cache-normalized cost uses the uncached rate for all input tokens. Pricing fields may be unavailable. These are rate-card estimates, not ChatGPT subscription charges. Cost per successful task includes measured spend on failed and retried attempts and is unavailable when any started attempt lacks complete usage or rates.

The summary reports sample size, mean, median, nearest-rank p95, minimum and maximum, and outliers. Outliers are observations more than 20% from a nonzero median with at least three observations, flagged and retained. Pairwise differences use 100 × (B / A − 1) for matching verified pairs, omit percentages with a zero baseline, and give cache-hit differences in percentage points. Marginal distributions use final attempts per slot. Attempt correctness, failure, and retry counts include every started inference, including previous attempts; final slot completion is shown separately. Nonpassing rate divides nonpassing started attempts by all inference starts. Retry rate divides additional attempts (including setup retries) by all recorded attempts. Cost per successful task uses unique final successful slots and spend across all started attempts. The primary comparison uses only matched pairs in which both arms pass; a separate all-measured-pairs comparison retains correctness failures. End-to-end wall time covers setup, Codex, compaction, continuations, and grading. Codex and grading clocks are also shown separately.

The experiment measures this cohort and workflow, including integration overhead. Pilot and extended runs are descriptive. Even the full sample has only five pairs per task. The tasks favor small HTTP utilities and benchmark-authored requirements. Provider caching, backend load, ordering, unobserved retries, and workload choice limit causal and general performance claims.


## Supplemental qualified reporting (explicit opt-in)

Native Codex reported no new measured token breakdown for some explicitly completed compaction turns. The validated ordinary coding turns have real reported token counters. Compaction context-size estimates are excluded; missing compaction charges are **unknown**, not zero. Full-workflow token and cost comparisons use only fully metered matched pairs. The other table reports observed subtotals, not total costs. Runtime includes all compactions. No original result record was altered.

This supplemental analysis retains the original strict runner fingerprint and evidence. Every final slot must pass its original independent grading. For unmetered-compaction classification, the replay independently verifies the schedule, worker bindings, complete turn and compaction lifecycle, correctness, recovery, ACO tools, and reported token totals. Exactly the designated compaction turn may lack fresh usage. There is no imputation. The full report includes all attempts; no incomplete or failed run is reclassified as a full usage measurement. The original strict report remains available.
