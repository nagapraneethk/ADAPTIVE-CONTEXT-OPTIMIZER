# R2 experiment — prompt-only candidate revision

Original frozen v1.2 source/evidence fingerprint: c3038ecc40a7d82501f57f8fea99ac76fd5bda91fb1241f01d426c184480b3dd.

Pre-register the following before new inference: same A/D prompts, delivery groups, pinned model/image, original independent graders, numerical thresholds and single-attempt long gate. Only candidate workflow instructions change. No selective reruns of losing triples; never pool R2 evidence with v1.2. Run fresh nested pilot, extended and long cohorts; stop on a gate failure. This is an unvalidated hypothesis, not a claim of a new runtime version.

# v1.2.0 startup-overhead trial

This is a prospective experiment, not a release certification. See the [frozen v1.1 method](../real-world-v11-batched/METHOD.md) and the [v1.1 extended evidence](../results/v1.1.0-extended/README.md). All original transcripts and source fingerprints remain untouched.

## Hypothesis and policy

The download candidate's first-stage interval was 89.755s versus 39.145s for D, while its total interval was 452.877s versus 415.766s. Both encountered two unavailable-command exits (127). Later intervals in aggregate favored C by 13.500s. Measured command durations and independent grading took approximately one second each, not enough to explain the 37.111s wall-time gap. The sanitized data does not prove what caused inference latency.

C receives a deterministic, bounded note **in its existing first turn**: approved public source paths from the pinned workspace snapshot and the presence/absence of fixed ordinary commands tested inside the actual isolated worker with its effective PATH. No file contents, hidden feedback, private paths, solution hints, additional model requests or broader permissions. If the inventory fails, stop before inference. The probe cost and extra prompt tokens remain in C's observed totals. Startup receipt, hash and first-prompt byte count are validated on replay. The probe is a new candidate-side optimization; the native controls have unchanged prompts and access to the same workspace and commands.

The A/C/D workloads and C/D group boundaries are byte-identical to v1.1. All public, hidden, regression and integrity checks, required cumulative validation, contract review, output cap, adaptive reset and reasoning policy, metering and provider recovery stay unchanged. No new hidden cases or exemptions. The v1.2 memory correctness fix is separately tested; the queued candidate still has no MCP tools during this experiment, so measured savings are not attributable to its memory API.

## Run order and gates

Pilot targets download first with order C, D, A. This allows an early stop on an invalid candidate without incurring both controls' inference costs. Extended adds catalog, and long includes three repeats of each (18 runs); orders rotate between repeats. The fixed schedule is determined before inference. Do not reuse v1.1 attempts or pool across different fingerprints. A provider-interrupted attempt remains evidence and cannot satisfy the strict one-attempt gate.

Native Codex 0.180.0, GPT-6.2 Sol, Bun 1.2.22, same pinned Docker image, dated rate card and dedicated credentials. Use a fresh private external SSD output. The earlier v1.1 gates remain unchanged: every full matched triple must pass all correctness checks and C must reduce reported total tokens and cache-aware API-equivalent cost at least 10% and wall time at least 5% versus both A and D, with no normalized cost regression. Baseline A must complete 100–200 actual coding operations. No release claim from a pilot; long-cohort gates and manual release review remain required.

`bun benchmarks/real-world-v12/diagnose-v11.ts` reproduces the diagnosis without inference.
