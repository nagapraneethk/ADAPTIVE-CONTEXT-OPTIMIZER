# ACO v1.1.0 extended cohort — January 1, 2027

Six complete runs, seven attempts

| Arm | Total reported tokens | API-equivalent cost (USD) | End-to-end wall time | Independent correctness |
| --- | ---: | ---: | ---: | ---: |
| Normal Codex (A) | 10,437,472 | $1.894653 | 38m 35s | 196/196 |
| Native batched Codex (D) | 4,301,022 | $1.028061 | 17m 35s | 196/196 |
| ACO v1.1.0 queued controller (C) | 1,694,627 | $0.454570 | 13m 52s | 196/196 |

| Workload | Control | Token reduction | Cost reduction | Runtime reduction |
| --- | --- | ---: | ---: | ---: |
| catalog-integration | Normal Codex (A) | 84.76% | 77.92% | 66.69% |
| catalog-integration | Native batched Codex (D) | 60.07% | 57.13% | 40.61% |
| download-integration | Normal Codex (A) | 82.82% | 73.98% | 61.48% |
| download-integration | Native batched Codex (D) | 61.03% | 54.51% | -8.93% |
| **Both workloads (sum)** | Normal Codex (A) | **83.76%** | **76.01%** | **64.05%** |
| **Both workloads (sum)** | Native batched Codex (D) | **60.60%** | **55.78%** | **21.08%** |

Negative reduction denotes a regression. Download integration was **8.93% slower than native batched Codex** (7m 33s versus 6m 56s). The strict single-attempt and per-workload runtime gates did not pass; this is a manually approved limited-scope release, not a fully qualified long-cohort release. One provider-interrupted native batched attempt was retained; only the six complete runs enter the table. There were no provider retries in those six runs. All 588 independent checks across the six completed runs passed. No broad repeated-workload or fixed-reasoning-effort advantage is claimed.

**Method:** GPT-6.2 Sol, native Codex 0.180.0, Bun 1.2.22, pinned external Docker worker, two pinned open-source repositories, identical independently graded requirements. Normal Codex receives 50 individual requirements; C and D receive 13 matched delivery groups. A/D use medium effort, C uses medium except for two routine low-effort turns in each run and additionally uses bounded native tool output, concise validation, targeted reads and contract review. No ACO MCP calls or context resets occurred in this cohort. This is an orchestration comparison, not an isolated context-only ablation. The ACO candidate is not a drop-in guarantee of these savings in interactive sessions.

Cost is a cache-aware **API-equivalent estimate**, not a Codex subscription invoice: the recorded December 29, 2026 rate card uses $2/$0.10/$10 per million uncached input/cached input/output tokens, respectively. It excludes unknown failed-request billing and other provider-specific premiums. Results are sums of completed runs, not medians or universal guarantees.

## Exact per-run measurements

| Workload | Arm | Input | Cached input | Output | Total | Estimated USD | Wall time | Coding operations |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| catalog-integration | A | 5,038,494 | 4,970,920 | 34,136 | 5,072,630 | $0.9736000 | 18m 59s | 145 |
| catalog-integration | D | 1,914,452 | 1,863,647 | 21,335 | 1,935,787 | $0.5013247 | 10m 39s | 67 |
| catalog-integration | C | 762,455 | 744,895 | 10,533 | 772,988 | $0.2149395 | 6m 19s | 37 |
| download-integration | A | 5,337,260 | 5,278,572 | 27,582 | 5,364,842 | $0.9210532 | 19m 36s | 117 |
| download-integration | D | 2,347,842 | 2,285,725 | 17,393 | 2,365,235 | $0.5267365 | 6m 56s | 69 |
| download-integration | C | 910,449 | 891,141 | 11,190 | 921,639 | $0.2396301 | 7m 33s | 41 |

## Receipts and attempts

| Slot | Attempt | Status | Evidence |
| --- | ---: | --- | --- |
| catalog-integration.1.A | 1 | completed | [Result](runs/catalog-integration.1.A/1/result.json) · [Sanitized JSONL](runs/catalog-integration.1.A/1/codex.sanitized.jsonl) |
| catalog-integration.1.D | 1 | completed | [Result](runs/catalog-integration.1.D/1/result.json) · [Sanitized JSONL](runs/catalog-integration.1.D/1/codex.sanitized.jsonl) |
| catalog-integration.1.C | 1 | completed | [Result](runs/catalog-integration.1.C/1/result.json) · [Sanitized JSONL](runs/catalog-integration.1.C/1/codex.sanitized.jsonl) |
| download-integration.1.C | 1 | completed | [Result](runs/download-integration.1.C/1/result.json) · [Sanitized JSONL](runs/download-integration.1.C/1/codex.sanitized.jsonl) |
| download-integration.1.A | 1 | completed | [Result](runs/download-integration.1.A/1/result.json) · [Sanitized JSONL](runs/download-integration.1.A/1/codex.sanitized.jsonl) |
| download-integration.1.D | 1 | incomplete — provider-retry-budget | [Result](runs/download-integration.1.D/1/result.json) · [Sanitized JSONL](runs/download-integration.1.D/1/codex.sanitized.jsonl) |
| download-integration.1.D | 2 | completed | [Result](runs/download-integration.1.D/2/result.json) · [Sanitized JSONL](runs/download-integration.1.D/2/codex.sanitized.jsonl) |

The interrupted attempt remains in evidence and is not used in the complete-run comparisons. Source fingerprints and exact observed token receipts can be rechecked with `bun scripts/verify-v11-evidence.ts` from the repository root. The strict gate remains false.
