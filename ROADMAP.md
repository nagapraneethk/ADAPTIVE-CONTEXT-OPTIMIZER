# Approved roadmap and promotion policy

Current development version: 0.3.0-dev (v0.2.0 published). Do not advance stages until the preceding release satisfies its gates.

| Release | Scope | Acceptance |
|---|---|---|
| 0.2.0 | Reliability, validation, migration, lifecycle, baseline and gates | No functional regression; original data recoverable; native Codex checks pass; measurable improvement in reliability or local performance |
| 0.3.0 | Index-assisted lexical retrieval, ranking, checkpoint and serialization efficiency | At 10k records target median <=15 ms; preserve selected critical evidence and accuracy; test 1k, 10k and 100k records |
| 0.4.0 | Dynamic budgeting, specialized evidence extraction, task intelligence, dependency-aware memory | End-to-end token reduction without task accuracy regression; no mandatory model or service |
| 0.5.0 | Bounded MCP extensions, configuration, installation, diagnostics, optional dashboard | Compatibility, user-controlled permissions, and real resume/compaction regression checks |
| 0.6.0 | Reproducible full coding-task evaluation | Multiple paired tasks, pinned versions/models, repeated runs, measured usage/correctness and overhead |
| 1.0.0 | Stable API, distributions, migrations, rollback, contribution/security docs | All gates passed, reproducible metrics and documented support |

## Mandatory release gates
- All existing and new tests pass; no silent loss of protected information.
- No deterministic benchmark regression in token counts, correctness, context peak or duplicate operations.
- Same-workload local comparison using alternating order and warmups; investigate timing regressions, do not treat one run as statistically conclusive.
- No reduction in task completion quality; on new workloads compare both the previous stable engine and unmodified Codex.
- At least one material measured improvement, with optimizer overhead included.
- Verify migrations, recovery, rollback and privacy boundaries.
- Live native compaction and measured final-inference check must pass. End-to-end coding cohort is a separate gate before claims of longitudinal savings.
- Keep zero mandatory package dependencies, opt-in memory, and provider-owned context controls.
- Do not change frozen baseline results. Promote only after review; no unverified automatic release or tag.

## Current status
v0.2.0 was published on December 26, 2026 after all three hosted checks passed on PR #2. The separate codex/v0.3.0-development branch starts from merge commit 46818b7dc513dfdfb89ec241f0aa0584a57e7fed. v0.3.0 is in development; no release claim.

Phase 2 implements additive SQLite scope indexes, ordered scope merging and streaming large-scope ranking. Lexical integrity checks still cover all in-scope rows; a persistent lexical index would need a proven integrity model before replacing these reads. See V0.3.0-DEVELOPMENT.md for evidence and remaining gates.

Phase 3 passes all current local performance and correctness gates, including 100k full-scope and isolated tail checks. Direct final-inference, real coding cohort and native compaction are implemented but blocked by inference initialization in this environment. The evidence gate requires their passing reports and hosted CI remains a separate requirement.

## v0.3.0 promotion candidate
The user-run corrected coding cohort passed all 9 tasks and the release gate passed all 9 checks. v0.3.0 version metadata is prepared; publication requires hosted CI on the final candidate. Later versions remain separate unreleased candidates.


## Approved release policy update (December 28, 2026)
The user approved v0.4 intrinsic packet efficiency as an independent acceptance gate; report actual provider cache outcomes separately without a billing savings claim. Preserve both complete correct cohorts and prior failed attempts. v0.3.0 is published. Later release branches require exact-source evidence, local correctness and hosted CI in sequence.
