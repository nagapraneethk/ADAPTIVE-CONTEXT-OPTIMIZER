---
task: Adaptive Context and Memory Optimization Engine
slug: adaptive-context-optimizer
phase: climbing
progress: 13/14
principal_stated_goal: "the tabos is another project but before we go there, implement this new token optimiser first"
---

## Ideal State

### L3 · One sentence

Codex recovers the exact evidence needed to finish a long coding task while consuming measurably fewer input tokens.

### L2 · Summary

A local companion keeps each operation focused and makes interruptions recoverable.

- Protect requirements, blockers, and critical discoveries across checkpoints and fresh sessions.
- Retrieve compact, source-linked evidence and flag stale or contradictory findings.
- Reduce duplicate operations when reuse is valid and preserve required verification.
- Compare all six strategies and separate measured usage from simulations.

### L1 · Full articulation

The standalone engine uses a versioned local store, budgeted retrieval, bounded evidence, and opt-in Codex interfaces. Its tools preserve authorization and make missing or suspect evidence visible.

## Vision

After an interruption, Codex can pick up the exact source and failing check it found dozens of operations earlier, then finish without reconstructing the entire investigation.

## Anti-criteria

No global installation changes, implicit command execution, unbounded log retention, or silent eviction of critical facts. A cached receipt never grants authorization or substitutes for required verification.

## Criteria

- [x] ISC-01: The integration uses documented Codex entry points. Falsifier: installed CLI or protocol smoke test rejects the interface.
- [x] ISC-02: Task state and critical findings survive interruption and independent subtasks. Falsifier: reopening loses a critical finding or returns another task's private record.
- [x] ISC-03: Bounded retrieval flags stale, contradictory, corrupt, and over-budget critical evidence. Falsifier: any case is silently presented as usable or omitted.
- [x] ISC-04: Bounded extraction and conservative deduplication preserve necessary evidence. Falsifier: changed input reuses a receipt or large log hides the terminal failure.
- [x] ISC-05: Memory inspection and explicit erasure are local and sensitive inputs are minimized. Falsifier: unapproved raw data persists or erasure retrieves the old record.
- [x] ISC-06: Six strategies replay the 100-step fixture with comparable metrics. Falsifier: the replay cannot verify which strategies carried step 12 to the step 100 outcome, or receipt fields are missing.
- [x] ISC-07: The live final inference on the synthetic fixture uses fewer input tokens with the hybrid and preserves the correct answer. Falsifier: a pinned-model comparison lacks successful outcomes or measured token savings.
- [x] ISC-08: Native Codex compaction preserves access to an external critical finding. Falsifier: a completed compaction is followed by a turn that fails to retrieve the independently seeded finding via MCP.
- [x] ISC-09: A fresh checkout can follow the quickstart and recover the documented synthetic finding without Codex credentials. Falsifier: the commands fail against an empty local store or retrieve a different finding.
- [x] ISC-10: The contributor checks run without model access, and the public overview distinguishes measured Codex usage from simulated savings. Falsifier: the workflow requires inference credentials or the overview states the simulated savings as measured.
- [x] ISC-11: The update includes the standard MIT license and links to it from the README. Falsifier: either file is missing or the license differs from the canonical MIT text apart from the copyright line.
- [x] ISC-12: The real-world cohort plans 4, 16, or 80 matched runs against pinned source snapshots, preserving balanced order and refusing incompatible reuse. Falsifier: offline plan, source-integrity, or recovery tests fail.
- [ ] ISC-13: Both treatments run with isolated Codex settings and independent correctness probes. Falsifier: unexpected skills or servers, altered evaluator inputs, or a failed isolation probe is accepted.
- [x] ISC-14: Real-world reports separate validated native usage, unavailable telemetry, correctness, and API-equivalent cost. Falsifier: malformed or incomplete evidence produces a measured result or publishable claim.

## Test Strategy

| isc | type | probe |
|---|---|---|
| ISC-01 | bash | `bun test tests/integration.test.ts`, installed CLI help |
| ISC-02 | bash | `bun test tests/store.test.ts -t continuity` |
| ISC-03 | bash | `bun test tests/store.test.ts -t retrieval` |
| ISC-04 | bash | `bun test tests/store.test.ts -t evidence` |
| ISC-05 | bash | `bun test tests/store.test.ts -t privacy` |
| ISC-06 | bash | `bun benchmark.ts` plus benchmark regression |
| ISC-07 | bash | `bun live-benchmark.ts gpt-5.6-sol selective 1` and compare reported JSONL usage |
| ISC-08 | bash | `bun compact-smoke.ts gpt-5.6-sol` |
| ISC-09 | bash | Run the README quickstart in a fresh checkout with a temporary database and verify the returned finding. |
| ISC-10 | bash | Validate the CI workflow, run `bun test`, and reconcile the README evidence table with `BENCHMARK.md`. |
| ISC-11 | bash | Compare `LICENSE` to the SPDX MIT text and check the README link. |
| ISC-12 | bash | `bun benchmarks/real-world/main.ts offline` |
| ISC-13 | bash | `bun test benchmarks/real-world` and the live pilot's runtime isolation and grading receipts |
| ISC-14 | bash | `bun test benchmarks/real-world` and inspection of the live pilot's sanitized JSONL and report |

## Decisions

- 2026-12-23. You confirmed the separate optimizer direction. Bun and SQLite fit the local TypeScript constraint. Work stays in this standalone directory under the writable workspace.
- Development order is audit and baseline, then storage, evidence, retrieval and budgeting, integration, benchmark and regressions, then documentation and final probes.
- I selected standalone TypeScript with an opt-in MCP server after reviewing upstream reuse candidates. No third-party source is vendored.

## Evidence

- ISC-01–05: Bun tests cover stdio MCP, cross-process recovery through 200 operations, stale and contradictory findings, corruption, bounded log capture, repeated searches, and confirmed erasure.
- ISC-06: The simulated replay estimated 49,277 hybrid input tokens versus 74,021 for selective. Both passed, and hybrid avoided ten fixture duplicates.
- ISC-07: The matched final-turn replay measured 67,180 versus 65,462 reported input tokens on Codex CLI 0.180.0 with gpt-5.6-sol. Both arms passed the same answer check. This evidence covers one synthetic fixture and its final inference.
- A real-repository cohort remains unmeasured. The installed ISA ladder probe initially failed on a sandbox-denied inference cache directory.
- ISC-08 control: Codex 0.180.0 reported completed compaction and a failed MCP retrieval. The stdio descriptor now identifies the two read-only methods explicitly, with a protocol regression covering that boundary.
- ISC-08 follow-up: The first two annotated runs recovered the exact reference via MCP, but their final answers did not pass. The structured-response run completed native compaction, retrieved the independently seeded reference via MCP, and returned that exact reference in the final response with no unexpected tools.
- ISC-09: A fresh anonymous clone ran the README commands with an empty SQLite database and returned the exact finding and `fixture:12` reference.
- ISC-10: Eight local tests passed, the offline replay ran, and actionlint accepted the macOS and Linux workflow. GitHub-hosted runs are pending publication.
- ISC-11: The license matches the SPDX MIT wording after normalizing line wrapping and the copyright line. The README links to the file.
- ISC-12 and ISC-14: The real-world offline suite verified the pinned source trees, 4/16/80 schedules, reusable result fingerprints, and telemetry and report gates. No live benchmark ran.
- ISC-13: The offline Codex app-server confirmed isolated settings and the exact four-tool catalog. The released MCP server wrote, checkpointed, and retrieved the synthetic finding. Containerized shell and grader verification are pending because Docker is unavailable on this host.

## v1.1.0 release audit

- The historical offline-only notes above predate the later live runs. The archived v1.0 full cohort has 80 qualified runs; the v1.1 extended cohort has six completed qualified runs and one provider-interrupted attempt. Both v1.1 candidate workloads and completed controls passed independent grading, and the Docker external-worker preflight passed.
- The strict v1.1 performance gate remains false (one runtime regression and extra inference attempt). The release is explicitly limited in scope; larger repetitions and the runtime regression are deferred to v1.2.0.
