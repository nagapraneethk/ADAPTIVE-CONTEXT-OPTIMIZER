# ACO v1.1.0 development comparison — unpublished

A = native Codex. B = exact pinned v1.0.0 release with its original mandatory skill instructions. C = v1.1.0 candidate with conservative controller activation; short tasks run native Codex without loading ACO, long tasks and scheduled compaction workloads load the one-tool candidate. C bypass uses no skill or extra MCP, but applies a native 4096-token tool-output cap and a short targeted-read instruction. A and B remain unchanged. This is a new, separately fingerprinted experiment; do not reuse prior A/B/C slots. Active C is encouraged to save once before context loss and recover only when useful, not forced to make tool calls. No provider context, caching, or accounting is rewritten.

The complete historical 80-run v1.0.0 comparison is retained separately, not pooled with new measurements. `v1.1/frozen-baseline.json` records its fingerprint, report hashes and historical statistics. New trials rotate A/B/C order, pin the same model, reasoning level, CLI, image, source fixtures, settings and graders. The only treatment-specific changes are the ACO integration and activation policy. Same isolated native controller and network-none Docker worker as before.

Cohorts: pilot (6), extended (24), full (120) are nested. The independent long cohort has three matched triples (9 runs) and 16 meaningful engineering stages including a forced native context boundary, independently grading the original negotiated-service behavior. It records actual tool operations; it is not claimed to have reached 100–200 until the evidence supports that. No synthetic padding.

The report separates fully metered triples, compaction observed subtotals (not complete costs), mixed coverage and all wall times. Every slot must qualify, every retry remains recorded. The improvement gate requires all 120 qualified, at least 30 fully metered triples, paired median token and API-equivalent cost savings of at least 10% vs both A and B, and no median runtime increase vs either. Release eligibility also requires the long cohort to pass, at least one matched triple with all arms performing 100+ measured tool calls, and no long-cohort median runtime increase. Passing is necessary, not sufficient for publication. Any missing compaction charges remain unknown. No automatic publication or Git operation.

From the original v1.0.0 benchmark checkout after adding the candidate files, retain the dedicated auth + GPT-6.2 Sol pricing environment, set ACO_RW_OUTPUT to a NEW private SSD directory, and run:
```
bun test
bun benchmarks/real-world-v11-budget/main.ts preflight pilot
bun benchmarks/real-world-v11-budget/main.ts run pilot --approve-live
bun benchmarks/real-world-v11-budget/main.ts run extended --approve-live
bun benchmarks/real-world-v11-budget/main.ts run full --approve-live
bun benchmarks/real-world-v11-budget/main.ts run long --approve-live
bun benchmarks/real-world-v11-budget/main.ts report full
```

Review pilot before continuing. On interruption retain the same output directory; --retry-incomplete retries only invalid/incomplete slots, --recover handles stale lock/pending attempt. Never overwrite the frozen v1.0.0 output path. All evidence remains local.
