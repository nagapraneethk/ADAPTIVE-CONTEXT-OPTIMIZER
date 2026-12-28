# 0.2.0 release validation

Updated: 2026-12-26. Candidate based on public commit `1c1f5fc910422046a0fed8648d51d701c33ef37d`.

**Historical v0.2.0 release validation: PASSED. Published on December 26, 2026; v0.3.0 is evaluated separately.**

| Gate | Status | Evidence |
|---|---|---|
| Original and expanded regression tests | PASS | 21 tests, 630 assertions, including benchmark controls |
| Deterministic replay | PASS | Six frozen baseline rows non-regressed |
| Paired local performance | PASS | 31 alternating samples per dataset, identical selected evidence |
| v1 -> v2 migration / rollback | PASS | Prior migration and original CLI backup checks, regression suite |
| Original final-inference live benchmark | PASS (user-run) | Five runs per strategy, all correct; raw metrics in results directory |
| Native compaction | PASS (user-run) | Completed before and after, observed compaction, MCP exact evidence, no unexpected tools |
| Low-token outlier | OPEN | Flagged; original raw event logs absent, no defensible causal conclusion |
| Frozen version-to-version final inference | PASS (user-run) | 6 of 6 complete; all median non-regression guardrails pass |
| Real three-stage diagnostic cohort | PASS (user-run) | 9 of 9 tasks and 27 of 27 stages complete; median guardrails pass |
| Hosted CI | PASS | GitHub PR #2: Ubuntu, macOS, GitGuardian (3/3) |
| Real-repository longitudinal savings | UNMEASURED | Controlled read-only diagnostic harness is not full coding evaluation |

## Verified baseline and local performance

The original downloaded ZIP matched the frozen SHA-256 exactly and its archive comment contained the recorded public commit. Both runner source hashes are now checked before importing old source. Fresh measurement from a separate extraction, with 31 alternating samples after warmup, macOS arm64/Bun 1.2.22:

| Records | v0.1 median (ms) | v0.2 median (ms) | v0.1 p95 (ms) | v0.2 p95 (ms) |
|---:|---:|---:|---:|---:|
| 100 | 0.6395 | 0.3158 | 0.7924 | 0.3633 |
| 1,000 | 5.9779 | 2.5978 | 7.2176 | 3.8439 |
| 5,000 | 31.5305 | 14.7370 | 45.2150 | 18.6552 |
| 10,000 | 62.9409 | 30.4784 | 86.7860 | 39.5139 |

51.58% lower median at 10,000 records, identical selected findings. These are local in-memory SQLite results, not production guarantees.

## Investigating token variance

The user supplied ten correct final-inference runs; the hybrid's 26,752-input observation is 59.01% below its 65,265 median. It had 10,752 cached inputs and 16,000 uncached inputs. The original runner did not preserve per-run prompt fingerprints, configuration or raw trace. Cache differences alone do not explain a drop in total reported input. Possible configuration/system-context variations or usage-report variations are hypotheses only, not established causes. Keep every observation; report medians and flag deviations over 20%. Selective median input 66,938 vs hybrid 65,265 (-2.50%); median total 67,376 vs 65,666 (-2.54%). Mean input savings 14.00% are sensitive to the unusually low run. The improved runner fixes prompt bytes within a cohort and disables user configuration, saved memories, web search and subagents; run provenance and completeness are emitted. Differences between models, provider-side context and cache are not fully controllable.

## User-run live validation (2026-12-26)

Both output objects were captured from the user-provided terminal output in the results directory: `0.2.0-user-version-live.json` and `0.2.0-user-agent-live.json`. Their candidate store SHA-256 matches the current source, and their baseline store SHA-256 matches the frozen source record. All 33 measured model calls completed successfully. Both reports returned `passed: true` and `comparison.nonRegression: true`.

| Metric (median) | Final inference v0.1 | Final inference v0.2 | Three-stage v0.1 | Three-stage v0.2 |
|---|---:|---:|---:|---:|
| Input tokens | 21,305 | 21,301 | 107,020 | 107,012 |
| Uncached input | 21,305 | 309 | 36,431 | 36,425 |
| Total tokens | 21,340 | 21,336 | 107,502 | 107,527 |
| Wall time (s) | 5.987 | 6.194 | 28.845 | 30.584 |

The three-stage history control consumed 107,030 total tokens (median), less than either optimizer. Cache conditions varied across final-inference runs, so the large observed uncached-input reduction is not attributable solely to the engine. The 5% usage and 20% median latency guardrails are descriptive; small samples do not prove statistical equivalence. Estimated monetary costs are unmeasured (rates null). No claim of additional material live token savings is made. The older managed-environment attempt files remain as historical blocked attempts; the later external runs passed.

## Published release

PR #2 was verified as merged into main at `46818b7dc513dfdfb89ec241f0aa0584a57e7fed`. All three hosted checks passed on the tested implementation. GitHub release [v0.2.0](https://github.com/nagapraneethk/ADAPTIVE-CONTEXT-OPTIMIZER/releases/tag/v0.2.0) was published and marked Latest on December 26, 2026. The v0.2.0 tag retains its original pre-publication documentation, as noted on the release page; this updated record belongs to the next development branch.

## v0.3.0 candidate validation

See [V0.3.0-DEVELOPMENT.md](V0.3.0-DEVELOPMENT.md). Six local gates passed on the phase-3 source; live final inference, live code editing and native compaction are unresolved. Run `bun benchmarks/v03-release-gate.ts` to evaluate exact-source reports. Never publish v0.3.0 based on v0.2.0 live evidence or phase-2 CI alone.

## v0.3.0 verified candidate
User-run corrected coding cohort, 2026-12-26: 9/9 tasks passed (21 measured calls), all independently graded. v0.2 vs v0.3 median input 174,215 -> 174,818 (+0.35%), uncached 40,150 -> 40,390 (+0.60%), elapsed 37,415.60 -> 36,226.60 ms (-3.18%). No inference-token savings claim. Prior final inference 6/6 and native compaction passed; all nine evidence gates passed. Correctness and local retrieval speed are the release improvements. The version-only runtime change is 0.3.0-dev -> 0.3.0, with unchanged store, CLI and benchmark harness; default schema remains 2. Hosted CI for this release commit and manual publication are pending.


PR #3 was merged and v0.3.0 was published December 27, 2026 at merge commit `9be30eecfce6fade32892578af117c1be5dc4bb3`. All five PR checks passed. The earlier pending statements above are historical.

## v0.4.0 release evidence
- Dynamic context budgeting, bounded dependency expansion, lossless optional tuple packets and bounded extraction.
- 12/12 correct live responses across two complete cohorts; lower input in all six paired comparisons, 32.41% smaller fixture packet. Actual provider cache hits varied, so billing savings remain unverified. User approved separate intrinsic efficiency and provider cache evaluation on December 28, 2026.

Run `bun benchmarks/roadmap-release-gate.ts` for pinned evidence and exact runtime provenance. Hosted CI and sequential publication are separate.

## v0.5.0 release evidence
- Configurable MCP tool allowlists and limits, setup/doctor and aggregate offline diagnostics/dashboard.
- Native compaction passed with exact MCP evidence and no unexpected tools; default four-tool API preserved.

Run `bun benchmarks/roadmap-release-gate.ts` for pinned evidence and exact runtime provenance. Hosted CI and sequential publication are separate.

## v0.6.0 release evidence
- Three real multi-module repository fixtures, native control, staged diagnosis/repair/conclusion, exact answer diagnostics and independent public/private grading.
- All nine tasks (21 measured model calls) passed; median input +0.09%, uncached +0.15%, latency +1.10% versus v0.3.0, within agreed guardrails. No additional live token savings claimed.

Run `bun benchmarks/roadmap-release-gate.ts` for pinned evidence and exact runtime provenance. Hosted CI and sequential publication are separate.

## v1.0.0 release evidence
- Public Bun API, source/native build, consistent no-overwrite backup and read-only backup verification; security and recovery guidance.
- All nine repository tasks (21 measured model calls) passed; median input +0.014%, uncached +0.020%, latency -7.52% versus v0.3.0. Native compaction passed. No additional live token savings claimed.

Run `bun benchmarks/roadmap-release-gate.ts` for pinned evidence and exact runtime provenance. Hosted CI and sequential publication are separate.
