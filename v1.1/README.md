# ACO v1.1.0 — limited-scope release

The legacy v1.0.0 runtime remains untouched in the parent checkout. This release package uses one compact MCP tool, transactional batched capture, exact deduplication, conservative retrieval economics, bounded packets, and a controller-side activation policy. Short sessions should not load this MCP or skill at all. Long sessions can opt in via an isolated profile. The default tool inventory is memory; explicitly configure the legacy tools if needed. This does not rewrite Codex's private context or provider cache. Native compaction remains authoritative.

Use `bun cli.ts mcp` with a dedicated database, root and approved local memory only. The controller should call activation() before starting a session; after startup Codex retains its native context controls. No automatic activation inside native Codex is claimed. The benchmark uses known scheduled context boundaries to decide in advance. 

The queued-work controller includes a bounded final contract review within the existing last delivery turn. Review the delivered requirements, test fresh risk cases derived from public requirements, repair discrepancies, and run cumulative validation after edits. This changes only orchestration guidance, not native model telemetry; release readiness requires independent grading and measured performance.

The queued profile caps native tool results at 1024 tokens; use exact narrow reads, preserve full failure details via temporary logs where necessary, and avoid whole-file rereads after successful edits. No correctness check or task requirement may be omitted. Historical controller profiles are unchanged.

The experimental queued controller may select low reasoning effort on routine intermediate groups after clean previous tool receipts. Initial, final, risky, uncertain and handoff turns retain medium. This is a controller-side policy, not a claim that native context optimization alone yields the measured savings. Full validation and final review remain required; the completed extended cohort passed correctness but missed one runtime target. See the [recorded benchmark](../benchmarks/results/v1.1.0-extended/README.md).

From the repository root run `bun v1.1/cli.ts --version` or `bun v1.1/cli.ts setup`. Use the v1.1 skill and versioned CLI explicitly; the parent root CLI retains the frozen v1.0.0 runtime. The measured queue controller is reproducible through the included benchmark harness, rather than an automatically installed Codex modification.
