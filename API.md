# Public API

Import from `index.ts` or the Bun package export. The runtime is Bun 1.2.22 or compatible; no dependencies. This describes the v1.0.0 API. Source release publication is subject to hosted CI.

| Surface | Contract |
|---|---|
| `Store(root, path)` | Private workspace-bound SQLite; call `close()` when finished. |
| `remember, retrieve, checkpoint, resume, inspect` | Existing validated evidence/checkpoint primitives. Protected overflow is explicit. |
| `source, search, evidence, evidencePage, receipt` | Bounded, explicit local evidence; receipts are advisory. |
| `transitionCritical, criticalHistory, erase` | Explicit task-scoped lifecycle/confirmation. |
| `adaptiveBudget, adaptivePlan, compactPacket, expandPacket, extractEvidence` | Opt-in planning and bounded extraction, separate token estimates from exact bytes; versioned compact encoding. |
| `parseConfiguration, loadConfiguration, defaultConfiguration` | Explicit MCP allowlist and limits. |
| `Store.diagnostics(), Store.backup(path), verifyBackup(root,path)` | Aggregate diagnostics, consistent no-overwrite backup, independent verification. |

The existing plain packet and default MCP four-tool API are unchanged. New tools require an explicit config allowlist. Errors expose `OptimizerError.code`; unexpected internals are not echoed. No automatic model calls, network requests or context-window modification occur in the library.

## Recovery
Stop writers and create a private backup with `printf '%s\n' '{"path":"/absolute/private/backup.sqlite"}' | bun cli.ts backup`. Verify it with the same workspace root using `verify-backup`. The operation uses SQLite VACUUM INTO in a private temporary directory and atomically links a new file; it refuses overwrite. The verifier checks SQLite integrity, workspace binding, schema version and stored body checksums; receipt rows do not have checksums. It does not authenticate data or restore a file.

To roll back, keep the original DB intact. Make a private copy of the verified backup to a **new** path and explicitly set CONTEXT_OPTIMIZER_DB to that copy. Keep the correct workspace root. Writes after the snapshot are not recovered. For v1 backups use the corresponding older engine, or allow the documented v1-to-v2 additive migration on a separate copy. Never downgrade a future schema.
