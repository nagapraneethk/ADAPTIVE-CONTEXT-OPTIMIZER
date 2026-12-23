# Context optimization benchmark

## Measured Codex usage

Codex CLI 0.180.0, `gpt-5.6-sol`, macOS arm64, read-only sandbox, ephemeral sessions. The matched test replayed the same 100 fixture operations offline and ran one real final inference per strategy. Both answers passed the same deterministic check for root cause, exact symbol, proposed correction, and validation command.

| Final-context strategy | Reported input | Cached input | Output | Wall time | Correct |
|---|---:|---:|---:|---:|---:|
| Selective extraction | 67,180 | 37,954 | 482 | 36.11 s | 1/1 |
| Hybrid | 65,462 | 37,153 | 443 | 32.38 s | 1/1 |

The hybrid used **1,718 fewer reported input tokens (2.56%)** in this pair. Both runs invoked zero tools. Reported counts include Codex/provider overhead. Cached input is a subset of reported input. This is a one-pair final-inference measurement and cannot establish longitudinal savings, latency, or coding completion rates.

```sh
bun live-benchmark.ts gpt-5.6-sol selective 1
```

The runner uses the selected model, alternates strategy order across repetitions, and records success only when reported usage and the expected answer are present. The run requires working Codex inference access. To aggregate an existing sanitized Codex JSONL stream, use `bun cli.ts usage` with that stream on stdin.

## Synthetic 100-step replay

The same fixture generates roughly 8,000 UTF-8 bytes per step, modeled as roughly 2,000 tokens. Step 12 contains the finding required at step 100. Every tenth operation is an immutable duplicate. The full-context baseline accumulates the theoretical input even after passing the 32,000-token fixture window. The sliding baseline keeps eight results, the periodic baseline keeps the last twelve extracted facts after every ten steps, and the selective baseline retains every extracted fact. Retrieval admits scoped records and current raw evidence. Hybrid admits a smaller retrieved packet with protected critical evidence, a compact current result, and deduplicated fixture operations.

| Strategy | Estimated input | Estimated output | Peak / 32k | Fact retained | Task passed | Calls / duplicates | Estimated USD |
|---|---:|---:|---:|---|---|---:|---:|
| Full | 10,134,676 | 402 | 627% | Yes | No | 100 / 10 | 10.136284 |
| Sliding | 1,561,136 | 402 | 51% | No | No | 100 / 10 | 1.562744 |
| Periodic | 948,480 | 402 | 63% | No | No | 100 / 10 | 0.950088 |
| Selective | 74,021 | 430 | 4.1% | Yes | Yes | 100 / 10 | 0.075741 |
| Retrieval | 288,769 | 430 | 9.2% | Yes | Yes | 100 / 10 | 0.290489 |
| Hybrid | 49,277 | 430 | 1.7% | Yes | Yes | 90 / 0 | 0.050997 |

Local processing times in one Bun 1.2.22 arm64 run were 4.99, 0.80, 1.54, 0.13, 31.96, and 22.02 ms for the six rows, respectively. Total measured replay times were 8.95, 1.95, 2.09, 0.44, 32.32, and 22.49 ms. Measured execution used a real in-memory SQLite engine for retrieval and hybrid. Simulated tool calls, token counts, cost, and completion derive from deterministic fixture logic. Prices are illustrative rates of $1 input and $4 output per million tokens, without cache adjustments. The benchmark emits both kinds of evidence in distinct fields.

```sh
bun benchmark.ts 1 4
```

Hybrid has 33.4% lower estimated fixture input than selective and 20.29 successful fixtures per million estimated input tokens versus 13.51. A single fixture outcome does not estimate a production success rate. The real inference pair above covers the final request only.
