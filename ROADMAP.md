# Approved roadmap and promotion policy

Current candidate: 0.2.0. Do not advance stages until the preceding release satisfies its gates.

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
0.2.0 local candidate checks and original user-run final inference/native compaction passed. The user-run version comparison and multi-stage live cohort passed on December 26. Hosted CI remains blocked in the managed environment. 0.3.0 remains on hold until v0.2.0 is published.
