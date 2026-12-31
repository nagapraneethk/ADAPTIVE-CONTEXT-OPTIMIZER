## Real-world benchmark: Codex vs Codex + ACO v1.0.0

**80/80 correctness-passing runs; 40/40 verified matched pairs.** Fully metered runs: 60; runs with unmetered compaction: 20.

Model: **gpt-6.2-sol**, medium effort, Codex 0.180.0, ACO v1.0.0. Both groups use the same external Docker worker methodology. [Methodology](METHOD.md) · [Machine-readable evidence](summary.json).

Native Codex reported no new measured token breakdown for some explicitly completed compaction turns. The validated ordinary coding turns have real reported token counters. Compaction context-size estimates are excluded; missing compaction charges are **unknown**, not zero. Full-workflow token and cost comparisons use only fully metered matched pairs. The other table reports observed subtotals, not total costs. Runtime includes all compactions. No original result record was altered.

### Complete reported token and cost comparisons (30 pairs)

| Metric | A median | B median | Paired median B vs A |
|---|---:|---:|---:|
| Input tokens | 103080 | 215380 | 111.00% |
| Cached input tokens | 95335 | 204547 | 113.36% |
| Uncached input tokens | 7913 | 12074 | 51.36% |
| Output tokens | 1870 | 2936 | 69.55% |
| Total reported tokens | 104925 | 218198 | 110.06% |
| Standard API-equivalent cost (USD) | 0.044287 | 0.076289 | 71.53% |
| Zero-cache API-equivalent cost (USD) | 0.224614 | 0.459396 | 106.97% |
| End-to-end time (ms) | 53144 | 81878 | 67.85% |

### Compaction workloads: reported subtotals only (10 pairs)

| Metric | A median | B median | Paired median B vs A |
|---|---:|---:|---:|
| Input tokens | 189082 | 481653 | 140.25% |
| Cached input tokens | 174666 | 453335 | 147.03% |
| Uncached input tokens | 15076 | 24202 | 73.43% |
| Output tokens | 3846 | 6852 | 60.51% |
| Total reported tokens | 192928 | 488519 | 138.14% |
| Standard API-equivalent cost (USD) | 0.084760 | 0.165310 | 76.51% |
| Zero-cache API-equivalent cost (USD) | 0.416624 | 1.031965 | 130.59% |
| End-to-end time (ms) | 112620 | 194206 | 58.75% |

Mixed coverage pairs excluded from token/cost comparisons: 0.

### End-to-end performance (all 40 pairs)

| Metric | A median | B median | Paired median B vs A |
|---|---:|---:|---:|
| End-to-end time (ms) | 59817 | 90113 | 63.05% |

### Attempt outcomes (including prior retries)

| Arm | Attempts | Inference starts | Correctness passes | Nonpassing starts |
|---|---:|---:|---:|---:|
| A | 42 | 42 | 41 | 1 |
| B | 41 | 41 | 40 | 1 |

### Per-workload comparison

| Workload | Verified pairs | Fully metered | Unmetered both arms | Median wall-time change | Full token change | Full cost change |
|---|---:|---:|---:|---:|---:|---:|
| suffix-range | 5 | 5 | 0 | 94.26% | 98.13% | 114.59% |
| range-endpoint | 5 | 5 | 0 | 62.45% | 126.85% | 68.28% |
| negotiation-debug | 5 | 5 | 0 | 72.12% | 106.17% | 83.61% |
| shared-ranking | 5 | 5 | 0 | 37.69% | 119.47% | 68.41% |
| strict-header | 5 | 5 | 0 | 67.82% | 113.94% | 69.68% |
| negotiation-report | 5 | 5 | 0 | 46.35% | 81.57% | 59.89% |
| segment-recovery | 5 | 0 | 5 | 62.79% | unavailable | unavailable |
| negotiated-service | 5 | 0 | 5 | 52.93% | unavailable | unavailable |

Pricing snapshot: [gpt-6.2-sol standard rates](https://developers.openai.com/api/docs/models/gpt-6.2-sol), 2026-12-29. Flat-rate API-equivalent estimates exclude long-context premiums and cache-write charges; these are not subscription charges.
Negative paired percentages favor ACO; positive percentages indicate overhead. Sample is eight small open-source workloads, five pairs per workload; results are descriptive, not guaranteed savings.

### Run evidence

| Slot | Attempt | Status | Coverage | Evidence |
|---|---:|---|---|---|
| suffix-range.1.A | 1 | completed | full | [JSONL](evidence/suffix-range.1.A.1.jsonl) |
| suffix-range.1.B | 1 | completed | full | [JSONL](evidence/suffix-range.1.B.1.jsonl) |
| segment-recovery.1.B | 1 | completed (usage-incomplete) | unmetered-compaction | [JSONL](evidence/segment-recovery.1.B.1.jsonl) |
| segment-recovery.1.A | 1 | completed (usage-incomplete) | unmetered-compaction | [JSONL](evidence/segment-recovery.1.A.1.jsonl) |
| range-endpoint.1.A | 1 | completed | full | [JSONL](evidence/range-endpoint.1.A.1.jsonl) |
| range-endpoint.1.B | 1 | completed | full | [JSONL](evidence/range-endpoint.1.B.1.jsonl) |
| negotiation-debug.1.B | 1 | completed | full | [JSONL](evidence/negotiation-debug.1.B.1.jsonl) |
| negotiation-debug.1.A | 1 | completed | full | [JSONL](evidence/negotiation-debug.1.A.1.jsonl) |
| shared-ranking.1.A | 1 | completed | full | [JSONL](evidence/shared-ranking.1.A.1.jsonl) |
| shared-ranking.1.B | 1 | completed | full | [JSONL](evidence/shared-ranking.1.B.1.jsonl) |
| strict-header.1.B | 1 | completed | full | [JSONL](evidence/strict-header.1.B.1.jsonl) |
| strict-header.1.A | 1 | completed | full | [JSONL](evidence/strict-header.1.A.1.jsonl) |
| negotiation-report.1.A | 1 | completed (usage-incomplete) | incomplete | [JSONL](evidence/negotiation-report.1.A.1.jsonl) |
| negotiation-report.1.A | 2 | completed | full | [JSONL](evidence/negotiation-report.1.A.2.jsonl) |
| negotiation-report.1.B | 1 | completed | full | [JSONL](evidence/negotiation-report.1.B.1.jsonl) |
| negotiated-service.1.B | 1 | completed (usage-incomplete) | unmetered-compaction | [JSONL](evidence/negotiated-service.1.B.1.jsonl) |
| negotiated-service.1.A | 1 | completed (usage-incomplete) | unmetered-compaction | [JSONL](evidence/negotiated-service.1.A.1.jsonl) |
| segment-recovery.2.A | 1 | completed (usage-incomplete) | unmetered-compaction | [JSONL](evidence/segment-recovery.2.A.1.jsonl) |
| segment-recovery.2.B | 1 | completed (usage-incomplete) | unmetered-compaction | [JSONL](evidence/segment-recovery.2.B.1.jsonl) |
| range-endpoint.2.B | 1 | completed | full | [JSONL](evidence/range-endpoint.2.B.1.jsonl) |
| range-endpoint.2.A | 1 | completed | full | [JSONL](evidence/range-endpoint.2.A.1.jsonl) |
| negotiation-debug.2.A | 1 | completed | full | [JSONL](evidence/negotiation-debug.2.A.1.jsonl) |
| negotiation-debug.2.B | 1 | completed | full | [JSONL](evidence/negotiation-debug.2.B.1.jsonl) |
| shared-ranking.2.B | 1 | completed | full | [JSONL](evidence/shared-ranking.2.B.1.jsonl) |
| shared-ranking.2.A | 1 | completed | full | [JSONL](evidence/shared-ranking.2.A.1.jsonl) |
| strict-header.2.A | 1 | completed | full | [JSONL](evidence/strict-header.2.A.1.jsonl) |
| strict-header.2.B | 1 | completed | full | [JSONL](evidence/strict-header.2.B.1.jsonl) |
| negotiation-report.2.B | 1 | completed | full | [JSONL](evidence/negotiation-report.2.B.1.jsonl) |
| negotiation-report.2.A | 1 | completed | full | [JSONL](evidence/negotiation-report.2.A.1.jsonl) |
| negotiated-service.2.A | 1 | completed (usage-incomplete) | unmetered-compaction | [JSONL](evidence/negotiated-service.2.A.1.jsonl) |
| negotiated-service.2.B | 1 | completed (usage-incomplete) | unmetered-compaction | [JSONL](evidence/negotiated-service.2.B.1.jsonl) |
| suffix-range.2.B | 1 | completed | full | [JSONL](evidence/suffix-range.2.B.1.jsonl) |
| suffix-range.2.A | 1 | completed | full | [JSONL](evidence/suffix-range.2.A.1.jsonl) |
| range-endpoint.3.A | 1 | completed | full | [JSONL](evidence/range-endpoint.3.A.1.jsonl) |
| range-endpoint.3.B | 1 | completed | full | [JSONL](evidence/range-endpoint.3.B.1.jsonl) |
| negotiation-debug.3.B | 1 | completed | full | [JSONL](evidence/negotiation-debug.3.B.1.jsonl) |
| negotiation-debug.3.A | 1 | completed | full | [JSONL](evidence/negotiation-debug.3.A.1.jsonl) |
| shared-ranking.3.A | 1 | incomplete (grading-error) | full | [JSONL](evidence/shared-ranking.3.A.1.jsonl) |
| shared-ranking.3.A | 2 | completed | full | [JSONL](evidence/shared-ranking.3.A.2.jsonl) |
| shared-ranking.3.B | 1 | completed | full | [JSONL](evidence/shared-ranking.3.B.1.jsonl) |
| strict-header.3.B | 1 | completed | full | [JSONL](evidence/strict-header.3.B.1.jsonl) |
| strict-header.3.A | 1 | completed | full | [JSONL](evidence/strict-header.3.A.1.jsonl) |
| negotiation-report.3.A | 1 | completed | full | [JSONL](evidence/negotiation-report.3.A.1.jsonl) |
| negotiation-report.3.B | 1 | completed | full | [JSONL](evidence/negotiation-report.3.B.1.jsonl) |
| negotiated-service.3.B | 1 | completed (usage-incomplete) | unmetered-compaction | [JSONL](evidence/negotiated-service.3.B.1.jsonl) |
| negotiated-service.3.A | 1 | completed (usage-incomplete) | unmetered-compaction | [JSONL](evidence/negotiated-service.3.A.1.jsonl) |
| suffix-range.3.A | 1 | completed | full | [JSONL](evidence/suffix-range.3.A.1.jsonl) |
| suffix-range.3.B | 1 | completed | full | [JSONL](evidence/suffix-range.3.B.1.jsonl) |
| segment-recovery.3.B | 1 | completed (usage-incomplete) | unmetered-compaction | [JSONL](evidence/segment-recovery.3.B.1.jsonl) |
| segment-recovery.3.A | 1 | completed (usage-incomplete) | unmetered-compaction | [JSONL](evidence/segment-recovery.3.A.1.jsonl) |
| negotiation-debug.4.A | 1 | completed | full | [JSONL](evidence/negotiation-debug.4.A.1.jsonl) |
| negotiation-debug.4.B | 1 | completed | full | [JSONL](evidence/negotiation-debug.4.B.1.jsonl) |
| shared-ranking.4.B | 1 | completed | full | [JSONL](evidence/shared-ranking.4.B.1.jsonl) |
| shared-ranking.4.A | 1 | completed | full | [JSONL](evidence/shared-ranking.4.A.1.jsonl) |
| strict-header.4.A | 1 | completed | full | [JSONL](evidence/strict-header.4.A.1.jsonl) |
| strict-header.4.B | 1 | completed | full | [JSONL](evidence/strict-header.4.B.1.jsonl) |
| negotiation-report.4.B | 1 | completed | full | [JSONL](evidence/negotiation-report.4.B.1.jsonl) |
| negotiation-report.4.A | 1 | completed | full | [JSONL](evidence/negotiation-report.4.A.1.jsonl) |
| negotiated-service.4.A | 1 | completed (usage-incomplete) | unmetered-compaction | [JSONL](evidence/negotiated-service.4.A.1.jsonl) |
| negotiated-service.4.B | 1 | completed (usage-incomplete) | unmetered-compaction | [JSONL](evidence/negotiated-service.4.B.1.jsonl) |
| suffix-range.4.B | 1 | completed | full | [JSONL](evidence/suffix-range.4.B.1.jsonl) |
| suffix-range.4.A | 1 | completed | full | [JSONL](evidence/suffix-range.4.A.1.jsonl) |
| segment-recovery.4.A | 1 | completed (usage-incomplete) | unmetered-compaction | [JSONL](evidence/segment-recovery.4.A.1.jsonl) |
| segment-recovery.4.B | 1 | completed (usage-incomplete) | unmetered-compaction | [JSONL](evidence/segment-recovery.4.B.1.jsonl) |
| range-endpoint.4.B | 1 | completed | full | [JSONL](evidence/range-endpoint.4.B.1.jsonl) |
| range-endpoint.4.A | 1 | completed | full | [JSONL](evidence/range-endpoint.4.A.1.jsonl) |
| shared-ranking.5.A | 1 | completed | full | [JSONL](evidence/shared-ranking.5.A.1.jsonl) |
| shared-ranking.5.B | 1 | completed | full | [JSONL](evidence/shared-ranking.5.B.1.jsonl) |
| strict-header.5.B | 1 | completed | full | [JSONL](evidence/strict-header.5.B.1.jsonl) |
| strict-header.5.A | 1 | completed | full | [JSONL](evidence/strict-header.5.A.1.jsonl) |
| negotiation-report.5.A | 1 | completed | full | [JSONL](evidence/negotiation-report.5.A.1.jsonl) |
| negotiation-report.5.B | 1 | completed | full | [JSONL](evidence/negotiation-report.5.B.1.jsonl) |
| negotiated-service.5.B | 1 | quota (quota) | incomplete | [JSONL](evidence/negotiated-service.5.B.1.jsonl) |
| negotiated-service.5.B | 2 | completed (usage-incomplete) | unmetered-compaction | [JSONL](evidence/negotiated-service.5.B.2.jsonl) |
| negotiated-service.5.A | 1 | completed (usage-incomplete) | unmetered-compaction | [JSONL](evidence/negotiated-service.5.A.1.jsonl) |
| suffix-range.5.A | 1 | completed | full | [JSONL](evidence/suffix-range.5.A.1.jsonl) |
| suffix-range.5.B | 1 | completed | full | [JSONL](evidence/suffix-range.5.B.1.jsonl) |
| segment-recovery.5.B | 1 | completed (usage-incomplete) | unmetered-compaction | [JSONL](evidence/segment-recovery.5.B.1.jsonl) |
| segment-recovery.5.A | 1 | completed (usage-incomplete) | unmetered-compaction | [JSONL](evidence/segment-recovery.5.A.1.jsonl) |
| range-endpoint.5.A | 1 | completed | full | [JSONL](evidence/range-endpoint.5.A.1.jsonl) |
| range-endpoint.5.B | 1 | completed | full | [JSONL](evidence/range-endpoint.5.B.1.jsonl) |
| negotiation-debug.5.B | 1 | completed | full | [JSONL](evidence/negotiation-debug.5.B.1.jsonl) |
| negotiation-debug.5.A | 1 | completed | full | [JSONL](evidence/negotiation-debug.5.A.1.jsonl) |
