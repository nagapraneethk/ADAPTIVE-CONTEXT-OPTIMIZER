# ACO v1.2.0 — development candidate (not released)

This version retains the v1.1 memory, activation, bounded retrieval, queued-work, medium-effort risk, and validation policies. The frozen v1.0 and published v1.1 source trees remain unchanged.

## Changes under evaluation

- **Provisional task requirements:** A first memory save with an objective but no requirements creates a provisional checkpoint, rather than silently freezing an empty requirements list. An explicit checkpoint or memory save with a requirements list finalizes it exactly once. Explicit empty lists are valid final definitions. Objective, finalized requirements, revision CAS, checksums, and atomic batch writes remain protected. Corrupt checkpoint history cannot authorize a new definition.
- **Verified startup orientation:** An opt-in controller can call `startupGuidance(approvedPublicPaths, capabilities)` with explicitly approved public source paths and a verified fixed command inventory (see `bootstrap.ts`). The queued benchmark gathers that inventory inside the isolated worker. Guidance is bounded to 1200 UTF-8 bytes, reports omitted paths, and includes no source contents, hidden cases, or model-generated summary. It does not replace needed source reads or validation.
- **Performance verification:** First test the known download-integration regression, with a fresh matched A/C/D cohort. Keep the workload, independent checks, C/D delivery groups, existing reasoning policy, provider-recovery accounting, output cap, and final contract review unchanged. No v1.1 results are overwritten or used as a substitute for fresh native controls.

Run `bun v1.2/cli.ts --version` or `bun v1.2/cli.ts setup` explicitly. No installation, global Codex configuration changes or provider calls are performed automatically. The root CLI still ships the historical v1.0 runtime.

Database format remains v2. Provisional metadata is included in checksummed checkpoint bodies and reported by resume/retrieve. Existing v1.1 empty requirement lists are ambiguous and remain immutable: do not automatically reinterpret them. Initialize a new task ID if an existing definition is wrong. Use a backup and avoid mixing writers from different versions while a provisional definition is open.

See [development plan](../V1.2-DEVELOPMENT.md) and [benchmark method](../benchmarks/real-world-v12/METHOD.md). No v1.2 performance win is claimed until live evidence passes.
