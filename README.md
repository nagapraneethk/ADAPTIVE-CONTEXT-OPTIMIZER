# Adaptive Context Optimizer

A standalone, local context and memory companion for Codex. It uses Bun and SQLite, with a CLI and optional stdio MCP server. See the [architecture and interface audit](ARCHITECTURE.md), [benchmark report](BENCHMARK.md), and [acceptance criteria](ISA.md).

## Start

Use Bun 1.2.22 or a compatible newer Bun. From this directory:

```sh
bun test
bun benchmark.ts
bun cli.ts --help
```

The core has zero package dependencies. It writes a private SQLite file under `~/.local/state/adaptive-context-optimizer/` named for the canonical workspace. `CONTEXT_OPTIMIZER_ROOT` overrides the workspace, and `CONTEXT_OPTIMIZER_DB` overrides the SQLite destination. A single database belongs to one canonical workspace. Choose independent workspaces and databases for separate confidentiality domains.

## Work with Codex

Place [.agents/skills/adaptive-context-optimizer](.agents/skills/adaptive-context-optimizer/SKILL.md) in the target workspace's `.agents/skills` if you want it discoverable there. Launch Codex from that workspace with a per-invocation MCP configuration:

```sh
codex -c 'mcp_servers.adaptive_context.command="bun"' \
  -c 'mcp_servers.adaptive_context.args=["/absolute/path/to/ADAPTIVE-CONTEXT-OPTIMIZER/cli.ts","mcp"]'
```

Use `$adaptive-context-optimizer` for a substantial task. Use the same task ID after `/compact`, `codex resume`, or a deliberate fresh session. Set an absolute workspace explicitly with the server's documented `env` table if launching it from a different directory. The skill and server require the standard Codex trust and permission controls. There is no global installer.

Run `bun compact-smoke.ts gpt-5.6-sol` for the opt-in native compaction check. It uses an ephemeral, read-only Codex thread and a temporary local database containing synthetic evidence. The check requires Codex inference access and verifies an actual compaction event and the exact subsequent MCP retrieval.

## CLI contracts

Commands accept one JSON object on stdin and write one JSON result to stdout. From the workspace being optimized, set `optimizer` to the absolute path of this project's `cli.ts`.

```sh
printf '%s\n' '{"task":"retry","step":12,"category":"critical","finding":"The retry replaces the original request key.","source":"fixture:12","importance":10,"verification":"observed"}' |
  bun "$optimizer" remember
printf '%s\n' '{"task":"retry","query":"request key","limit":5000}' |
  bun "$optimizer" retrieve
```

| Command | Fields and behavior |
|---|---|
| `remember` | Required fields shown above. Add `files`, `symbols`, `dependsOn`, `subject`, or `outstanding`. Use a shared subject for competing claims. File paths bind the finding to current content digests. |
| `checkpoint` | `task`, `revision` (0 for a new task), and `state` with `objective`, `requirements`, `phase`, `active`, `completed`, `pending`, `modified`, `validation`, and `next`. Lists use string arrays. |
| `resume`, `inspect` | `task`. Resume returns the latest intact checkpoint and damaged revisions. Inspect lists task records and corrupt IDs. Keep bulk inspection outside normal model context. |
| `plan` | `task`, `query`, optional `used`, `step`, and optional `budget`. Override `window`, `instructions`, `generation`, `current`, `recent`, `pruneAt`, `compactAt`, `consolidateAt`, `continueAt`, and `checkpointEvery`. |
| `source`, `search` | Source accepts `file` and optional `start`, `count`. Search accepts a literal `query` and explicit `files`. Both accept prior `knownHash` when you already have the corresponding excerpt or result. |
| `evidence`, `evidence-page` | Evidence accepts `task`, `text`, optional `retain`. Use `task`, `hash`, `offset`, and `size` to page retained evidence. |
| `receipt` | `task`, `operation`, `files`, `environment`, optional `result` to record or `fresh` to suppress a reuse suggestion. The environment must describe the relevant runtime and other inputs. |
| `erase` | `task` and `confirm` with the exact same ID. Removes task records, evidence, receipts, and checkpoint history from the active database. |

To keep logs out of prompts, pipe an authorized command through the bounded raw-text adapter, with the command's exit status preserved using `pipefail`:

```sh
set -o pipefail
bun test 2>&1 | bun "$optimizer" capture retry
```

Add `--retain` for approved raw logs up to 256 KiB. The extraction input limit is 16 MiB. For larger logs, use an approved private artifact and retain its source reference. Inspect exact lines whenever a check depends on them.

## Recovery and rollback

An overflow leaves protected records intact. Inspect the returned task ID and restore a sufficiently sized packet or fetch the critical evidence deliberately. If the latest checkpoint is corrupt, use the returned intact revision and reconcile it against the working tree before advancing. Use the reported latest revision for a repaired checkpoint. Re-verify and re-record independently recovered facts if a record checksum fails.

For database-level recovery, stop writers and point `CONTEXT_OPTIMIZER_DB` at a known-good private backup for the same workspace. Keep local backups separate from version control and use a consistent SQLite backup or a closed-database copy. Erasure operates on the active database and does not erase independent backups or Codex transcripts.

Rollback consists of starting Codex without the MCP overrides and removing any workspace skill copy you installed. The database remains inspectable by CLI or can be erased per task. Existing Codex binaries, provider settings, and global hooks are outside the installer.
