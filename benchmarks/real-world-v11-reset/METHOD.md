# Experimental fresh-thread context handoff (unpublished)

The original v1.0.0 80-run baseline, v1.1 adaptive 24-run cohort and v1.1 output-budget pilot remain frozen and independently fingerprinted. The latter lost to normal Codex on both pilot tasks; no release or full-budget run is warranted.

This experiment targets the bottleneck that an MCP overlay cannot directly remove: retained model history. The **same 16-stage negotiated-service-long task** is used for all three arms. A is native Codex; B is the exact released ACO v1.0.0 skill and tools. Both use their existing scheduled native compaction after stage 7. C uses zero extra MCP tools: at the same boundary, request a concise progress checkpoint within the existing model turn (no additional inference), preserve the original immutable user requirements verbatim, then open a fresh ephemeral native thread in the same isolated worker and resume with the bounded checkpoint. No private grader data or expected code/answer is injected. The original user input contains the continuity phrase; copying immutable user requirements is intentional and simulates retention, not an independent test of model free recall. Independent code grading remains mandatory. The checkpoint is model-authored and untrusted; it must be rechecked against current files.

The controller refuses an empty or oversized checkpoint instead of silently truncating durable facts. It verifies the fresh thread identity, effective settings, worker binding and inventory in a credential-free preflight and each execution. Both thread counters are aggregated only after explicit verified boundaries; no counter is restated as an estimate. The replay verifies ordered completed stages, identity changes, the bounded checkpoint hash/length, independent usage, and workspace continuity. Histories and failed attempts are retained. No raw checkpoint content is written to the public receipts.

Scope: pilot 3 slots (one matched triple), extended 6, long 9 (three triples). All are nested. The full alias refers to the 9-slot exploratory cohort, NOT the original 120-run full suite. The report shows measured token/cost figures only and separately shows mixed-coverage observed subtotals. Compaction charges in A/B remain unknown when unreported. Gate: qualify all slots; C complete usage at least 10% lower than A and B observed subtotals for tokens AND standard-rate API-equivalent cost, no slower on each matched triple. This is a conservative exploratory comparison, not a general proof or an actual bill. No automatic publication; the original release gate remains unmet.

Run in the original checkout with the same pinned Docker image, model, credentials and pricing environment but a NEW private SSD output directory:
```sh
bun test
bun benchmarks/real-world-v11-reset/main.ts preflight pilot
bun benchmarks/real-world-v11-reset/main.ts run pilot --approve-live
# Review the three results before continuing.
```

Docker preflight and live routing remain to be validated on the user's host. This is a prototype controller integration, not a published replacement runtime.
