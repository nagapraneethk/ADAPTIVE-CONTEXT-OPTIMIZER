# Architecture and Codex audit

## Supported surfaces

Audit host used Codex CLI 0.180.0, Bun 1.2.22, and macOS arm64.

| Surface | Observation and integration choice |
|---|---|
| Configuration | Installed help exposes strict config, per-run overrides, profiles, sandbox selection, and ephemeral sessions. The documented automatic compaction threshold and scope belong to Codex. The optimizer uses a separate advisory budget and leaves those knobs alone. |
| Lifecycle | `exec --json` emits turn and item events. Interactive and noninteractive resume accept session IDs. The installed CLI exposes app-server tooling; the optimizer avoids depending on its experimental CLI entry point. |
| Compaction | Codex provides native compaction and documented pre/post lifecycle hooks. A fresh request uses a compact packet built from typed records and checkpoint state. Old reasoning and tool messages remain owned by Codex. |
| Hooks and tools | The installed feature list shows hooks enabled. Documented hooks cover selected Bash, patch, and MCP paths and can observe tool results. Their arbitrary replacement fields are limited. No global hook or command rewrite is installed. |
| Skills and instructions | Codex loads scoped AGENTS.md and discovers workspace skills. The included skill coordinates opt-in memory use. |
| Usage and MCP | Installed help exposes MCP management and JSONL mode. The stdio server offers bounded task retrieval, findings, checkpoints, and evidence pages. The usage parser counts reported input, cached, and output tokens and reports incomplete traces. |

Sources: [Codex configuration](https://developers.openai.com/codex/config-reference), [hooks](https://developers.openai.com/codex/hooks), [Codex integration surfaces](https://developers.openai.com/blog/codex-as-a-platform), and [skills](https://developers.openai.com/blog/skills-agents-sdk).

Arbitrary editing of prior messages, universal interception of every native tool result, and hard allocation of the provider's model context would require a harness that exposes control of those operations. This companion routes approved logs before they reach the model, works with selected reads, and emits budget and continuation advice. The original authorization and Codex sandbox remain in force.

## Data model

| Layer | Durability and selection |
|---|---|
| Working | Task objective, active subtask, immediate constraints, current validation, and short working findings. |
| Episodic | Scoped events, decisions, failures, result references, and checkpoints with revision history. |
| Semantic | Explicitly classified, workspace-shareable knowledge. Lexical matches, exact files and symbols, and named dependency hints guide selection. |
| Critical | Protected by task ID and budgeted first. Stale data, contradictions, and missing sources are marked. A packet that cannot fit reports overflow instead of dropping protected records. |

Records carry an ID, task, step, category, finding, source, paths, symbols, importance, verification status, timestamp, content digest, and version. Current file contents define freshness. A record without files is `untracked`. A shared subject with distinct finding texts is a potential conflict. Ranking uses lexical overlap, path and symbol matches, importance, pending status, and recency. Explicit dependency hints contribute lexical matches. There is no automatic dependency graph or embeddings.

SQLite transactions serialize checkpoint revisions and erasure. The database binds to one canonical root, restricts existing file permissions, and validates row checksums. Checkpoint state preserves the objective and requirements for a task ID. Findings remain independently durable through a crash before the next checkpoint. The immutable critical set and revisioned checkpoint are retrieved together from the same store, with each write atomic.

Raw tool results are off by default. Opted-in capture keeps a digest-addressed local copy within its size limit. Retention and extraction rely on pattern screens and authorization at ingestion. Use scoped, nonsensitive text. The store provides no encryption at rest or protection from another process running as the same OS account.

## Budget and deduplication

Current user instructions, tool results, recent decisions, and generation headroom are reserved before retrieval. The memory payload uses serialized UTF-8 bytes as a deliberately conservative local bound. Thresholds return advice to prune optional context, compact, consolidate duplicates, checkpoint, or continue. Tokenization and provider message framing are measured separately. The budget cannot prevent native Codex from exhausting its context when tools or instructions outside this companion consume it.

Explicit reads and searches use content fingerprints and can suppress an unchanged preview. The receipt identity includes the operation, declared file bytes, and a caller-supplied environment fingerprint. A prior failed approach can be recorded as episodic memory and found by task relevance. Receipts stay advisory because the engine cannot infer all of a test's inputs. Mandatory and external checks still run.

## Reuse decision

The installed [Token Optimizer](https://github.com/alexgreensh/token-optimizer) remains an independent telemetry baseline. [Codex Memory Brain](https://github.com/ccycv/codex-memory-brain) covers local memory and checkpointing through MCP. This implementation adds explicit deadline-critical retention, source invalidation, and bounded context assembly without depending on transcript import. [RTK](https://github.com/rtk-ai/rtk) can provide independent shell filtering. No upstream code is vendored or registered automatically.

## Remaining validation

The offline suite exercises interrupted retrieval and a fresh process. The separate [native compaction check](compact-smoke.ts) uses the Codex app-server protocol and checks that an externally seeded finding is returned through MCP after a completed manual compaction. The simple lexical ranking and task-scoped full record scan are sized for hundreds of operations. Workloads with thousands of active findings, malicious same-account filesystem races, and end-to-end completion rates across real repositories need separate measurement.

## v0.2.0 candidate architecture delta

The database schema v2 is an additive migration that creates a critical lifecycle event journal. Critical facts remain immutable and inspectable. Explicit resolution with matching record ID can remove a resolved fact from the active packet; reactivation restores it. Corrupt events fail safe to active. Schema v1 records are not rewritten. The original database version remains recoverable from a consistent pre-upgrade backup.

Retrieval reads records, lifecycle and checkpoint state in one SQLite read transaction, then applies file freshness checks and ranks evidence. Incremental serialized byte accounting produces the same selected items without repeatedly serializing the whole packet. This does not replace native Codex compaction.

CLI and MCP share runtime schemas and typed public errors. Source page identity includes file, content digest, start and count; the whole-file hash remains explicit provenance.

## v0.3.0-dev retrieval optimization

The last-scope bounded cache reuses validated record and token representations only when current SQLite row identity, scope, body and checksum match exactly. It never substitutes for the database snapshot or current freshness/checkpoint/lifecycle checks. Ranking filters irrelevant records without altering the recency index or subject conflicts. Conservative lower bounds avoid serializing records that cannot fit, while final admission uses exact UTF-8 JSON bytes. No new table or persistent cache is introduced. Fresh processes and large scopes still validate every in-scope body. Phase 2 adds two additive SQLite performance indexes (task order and a partial semantic-only index), installed transactionally after workspace binding. A disjoint ordered UNION ALL merges local and shared rows without duplicate semantic records. Large scopes stream rows directly into ranking; unrelated tasks are not loaded, and corrupt in-scope records are never hidden by a lexical index. The schema version stays at 2 and the existing tables and wire contract are unchanged. Cold opens may incur a one-time index installation cost. The ranked candidate list still scales with relevant evidence; memory is not globally bounded. See [V0.3.0-DEVELOPMENT.md](V0.3.0-DEVELOPMENT.md).

Phase 3 uses lazy lexical cache representations (lowercased text for short whole-token queries, token Set for longer queries) and the same SHA-256 digest via one-shot hashing. Cached representations are derived from validated current row bodies, never from unverified persisted indexes. Exact packet and corruption behavior remains unchanged.
