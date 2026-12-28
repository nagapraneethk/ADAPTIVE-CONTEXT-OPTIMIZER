# Adaptive Context Optimizer

**Keep the bug you found at step 12 available when Codex needs it at step 100.**

Adaptive Context Optimizer is a local memory companion for long Codex coding sessions. Save a root cause, its source, and the next action, then retrieve just the evidence the next turn needs. It runs on Bun and SQLite with a standalone CLI, a Codex skill, and a local MCP server.

**Local, opt-in memory companion.** Memory capture and retrieval are opt-in. Codex continues to manage its own context window and tool history.

## Benchmark results: why use ACO?

**49,277 estimated input tokens instead of 10,134,676** in the deterministic 100-step context replay, while preserving the critical finding from step 12 through step 100. The full-history baseline exceeded the 32k fixture window and failed; the hybrid completed the fixture. This is a simulation, not measured API usage.

| Improvement | Before → after | Evidence |
| --- | ---: | --- |
| **99.51% fewer estimated input tokens** (full-history vs. hybrid; full baseline failed) | 10,134,676 → 49,277 | [100-step replay](benchmarks/results/0.2.0-offline-gate.json) |
| **33.43% fewer estimated input tokens** (selective vs. hybrid; both passed) | 74,021 → 49,277 | [100-step replay](benchmarks/results/0.2.0-offline-gate.json) |
| **1.69% fewer measured input tokens** (v0.3 vs. v0.4 compact packet) | 22,883 → 22,496 median | [Two live cohorts](benchmarks/results/0.4.0-cache-evidence-analysis.json) |
| **37.83% fewer serialized packet bytes** (lossless compact encoding) | 513,459 → 319,234 bytes over 100 steps | [Packet benchmark](benchmarks/results/0.4.0-dev-adaptive.json) |
| **2.39× faster local retrieval** (v0.2 vs. v0.3, 10k records) | 30.37 → 12.68 ms median | [Scale benchmark](benchmarks/results/0.3.0-dev-phase3-performance.json) |
| **12/12 correct live answers** (six paired packet comparisons) | 6/6 per format | [Raw cohort 1](benchmarks/results/0.4.0-packet-live-user-cache-mismatch.json) · [Raw cohort 2](benchmarks/results/0.4.0-packet-live-user-second-retest.json) |

### Estimated API cost — 100-step replay

Using illustrative rates of **$1 per million input tokens and $4 per million output tokens**, assuming no cache discount. These are modeled costs, not provider invoices or Codex subscription usage.

| Strategy | Estimated input | Estimated cost | Fixture completed? |
| --- | ---: | ---: | --- |
| Full history | 10,134,676 | $10.136284 | No — window overflow |
| Selective | 74,021 | $0.075741 | Yes |
| Retrieval | 288,769 | $0.290489 | Yes |
| **ACO hybrid** | **49,277** | **$0.050997** | **Yes** |

The hybrid's estimated cost is **32.67% lower than the successful selective baseline**. The large reduction relative to full history is not a like-for-like successful-run comparison. For your own API pricing, calculate cost as ((uncached input × input rate + cached input × cache rate + output × output rate) / 1,000,000), using rates per million tokens. Actual provider cache hits varied across the live experiments; consistent billed-cost savings are not established.

### Real agent validation and reproducibility

The v1.0.0 live repository benchmark passed **9/9 independently graded tasks and 21/21 measured model calls** across three synthetic multi-module repositories (native control, v0.3, and candidate). Against v0.3, median input was +0.014% and wall time −7.52%, within the agreed non-regression guardrails. [Repository report](benchmarks/results/1.0.0-repository-live-user-passed.json) · [Native compaction report](benchmarks/results/1.0.0-compact-live-user-passed.json) · [Release evidence gate](benchmarks/results/1.0.0-release-gate.json).

Run the deterministic checks locally — no model credentials required:

```sh
bun benchmark.ts 1 4
bun benchmarks/v04-adaptive.ts
bun benchmarks/roadmap-release-gate.ts
bun test
```

[Full benchmark methodology](BENCHMARK.md) · [Release validation](RELEASE_VALIDATION.md) · [All raw reports](benchmarks/results/)

## Quickstart

Try the standalone CLI with Git and [Bun](https://bun.com/docs/installation) (pinned to 1.2.22). This example uses a temporary SQLite database and requires no Codex session or model credentials.

```sh
git clone https://github.com/nagapraneethk/ADAPTIVE-CONTEXT-OPTIMIZER.git
cd ADAPTIVE-CONTEXT-OPTIMIZER

demo_dir="$(mktemp -d)"
printf '%s\n' '{"task":"retry-demo","step":12,"category":"critical","finding":"The retry replaces the original request key.","source":"fixture:12","importance":10,"verification":"observed"}' |
  CONTEXT_OPTIMIZER_DB="$demo_dir/demo.sqlite" bun cli.ts remember
printf '%s\n' '{"task":"retry-demo","query":"request key","limit":5000}' |
  CONTEXT_OPTIMIZER_DB="$demo_dir/demo.sqlite" bun cli.ts retrieve
```

The second command returns the finding and its `fixture:12` source reference. In normal use, the CLI writes a workspace-specific SQLite file under `~/.local/state/adaptive-context-optimizer/`. `CONTEXT_OPTIMIZER_ROOT` overrides the workspace and `CONTEXT_OPTIMIZER_DB` overrides the database path. Use separate workspaces and databases for separate confidentiality domains.

## Work with Codex

To enable the optimizer for a project, copy the [skill directory](.agents/skills/adaptive-context-optimizer/) into that project's `.agents/skills/`. The optimizer checkout already contains this skill. Add the following block to the target project's `.codex/config.toml`. Set `command` to the absolute output of `command -v bun`, update the path to the optimizer checkout, and set `cwd` to the target workspace.

```toml
[mcp_servers.adaptive_context]
command = "/absolute/path/to/bun"
args = ["/absolute/path/to/ADAPTIVE-CONTEXT-OPTIMIZER/cli.ts", "mcp"]
cwd = "/absolute/path/to/target-workspace"
```

From the trusted target workspace, run `codex mcp get adaptive_context` to check the registration. Start a new Codex session and invoke `$adaptive-context-optimizer` for a substantial task. Use the same task ID after `/compact`, `codex resume`, or a fresh session. Review workspace configuration before trusting it and keep machine-specific paths out of version control.

## What the benchmark shows

| Check | Result |
|---|---|
| Real Codex final turn on the same synthetic fixture | Both arms answered correctly. Hybrid used **2.56% fewer reported input tokens** than selective extraction (65,462 vs. 67,180). One run per arm. |
| Offline 100-step simulation | Hybrid used **33.4% fewer estimated input tokens** than selective extraction (49,277 vs. 74,021). |
| Native Codex compaction | Codex retrieved the exact seeded finding via MCP after compaction. |

The [benchmark report](BENCHMARK.md) explains the controls and reproduction commands. The [architecture](ARCHITECTURE.md) covers storage, limitations, and the supported Codex interfaces. Savings on real repositories remain unmeasured.

Run `bun compact-smoke.ts gpt-5.6-sol` for the opt-in native compaction check. It uses an ephemeral, read-only Codex thread and a temporary local database containing synthetic evidence. The check requires Codex inference access and verifies an actual compaction event and the exact subsequent MCP retrieval.

## CLI contracts

Most commands accept one JSON object on stdin and write one JSON result to stdout. Run `bun cli.ts --help` for the complete command list. When running from another workspace, use the absolute path to `cli.ts`.

| Command | Fields and behavior |
|---|---|
| `remember` | See the quickstart for the required fields. Add `files`, `symbols`, `dependsOn`, `subject`, or `outstanding`. Use a shared subject for competing claims. File paths bind the finding to current content digests. |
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
bun test 2>&1 | bun /absolute/path/to/ADAPTIVE-CONTEXT-OPTIMIZER/cli.ts capture retry
```

Add `--retain` for approved raw logs up to 256 KiB. The extraction input limit is 16 MiB. For larger logs, use an approved private artifact and retain its source reference. Inspect exact lines whenever a check depends on them.

## Recovery and rollback

An overflow leaves protected records intact. Inspect the returned task ID and restore a sufficiently sized packet or fetch the critical evidence deliberately. If the latest checkpoint is corrupt, use the returned intact revision and reconcile it against the working tree before advancing. Use the reported latest revision for a repaired checkpoint. Re-verify and re-record independently recovered facts if a record checksum fails.

For database-level recovery, stop writers and point `CONTEXT_OPTIMIZER_DB` at a known-good private backup for the same workspace. Keep local backups separate from version control and use a consistent SQLite backup or a closed-database copy. Erasure operates on the active database and does not erase independent backups or Codex transcripts.

To disable the integration, remove the `[mcp_servers.adaptive_context]` table and any skill copy you installed in the target workspace, then start a new Codex session. The database remains inspectable by CLI and supports per-task erasure.

## Contributing

See the [contributor guide](CONTRIBUTING.md) for local checks and useful bug reports. If this solves a problem you have with long Codex sessions, star the repo so you can find it again.

## License

[MIT](LICENSE)

## Releases

[v0.3.0](https://github.com/nagapraneethk/ADAPTIVE-CONTEXT-OPTIMIZER/releases/tag/v0.3.0) was published after nine evidence gates and five hosted checks passed. See [CHANGELOG.md](CHANGELOG.md), [ROADMAP.md](ROADMAP.md), and [RELEASE_VALIDATION.md](RELEASE_VALIDATION.md).
Run `bun cli.ts --version`, `bun test` and `bun benchmarks/gate.ts`.

Source previews now return `hash` (page identity for the same file/range/revision) and `fileHash` (source-content provenance). Supply the prior page `hash` as `knownHash`; a previous v0.1.0 whole-file digest will safely force a new preview.

A retrieval `limit` bounds successful packet JSON, excluding protocol framing. An overflow returns small diagnostic metadata even when the limit is zero, so callers can recover rather than silently lose protected records.

Critical memory is active by default. The local CLI supports:
- `critical-history`: JSON with `task`; chronological lifecycle entries, not the underlying facts.
- `critical-transition`: JSON with `task`, critical finding `id`, `state` (`active` or `resolved`), a non-sensitive `reason`, and `confirm` equal to the exact finding ID. Resolve only after an authorized review confirms it is no longer required. The original stays in `inspect`; reactivation returns it to normal retrieval. Re-remembering an identical resolved record reports `resolved: true`; use explicit reactivation when necessary. Damaged lifecycle history keeps the record active.

Before upgrading a persistent store, stop writers and take a private, consistent database backup. Schema v1 is upgraded transactionally to v2 on open. Older binaries refuse v2; rollback by restoring the original v1 backup using a separate database path. New writes made after upgrade are not in that older backup. No migration occurs on a workspace mismatch.

CLI errors write a structured `{code,message}` object to stderr with nonzero exit status. MCP tool errors retain standard `isError` and text content containing the structured error. Usage aggregation marks interrupted traces incomplete if start events are present; completion-only exports cannot prove no later turn was omitted.

## v0.4.0: Adaptive budgeting and lossless packet compression

- Dynamic context budgeting, bounded dependency expansion, lossless optional tuple packets and bounded extraction.
- 12/12 correct live responses across two complete cohorts; lower input in all six paired comparisons, 32.41% smaller fixture packet. Actual provider cache hits varied, so billing savings remain unverified. User approved separate intrinsic efficiency and provider cache evaluation on December 28, 2026.

See [release validation](RELEASE_VALIDATION.md) and [GitHub releases](https://github.com/nagapraneethk/ADAPTIVE-CONTEXT-OPTIMIZER/releases) for publication status.

## v0.5.0: Opt-in MCP configuration and diagnostics

- Configurable MCP tool allowlists and limits, setup/doctor and aggregate offline diagnostics/dashboard.
- Native compaction passed with exact MCP evidence and no unexpected tools; default four-tool API preserved.

See [release validation](RELEASE_VALIDATION.md) and [GitHub releases](https://github.com/nagapraneethk/ADAPTIVE-CONTEXT-OPTIMIZER/releases) for publication status.

## v0.6.0: Multi-module repository validation

- Three real multi-module repository fixtures, native control, staged diagnosis/repair/conclusion, exact answer diagnostics and independent public/private grading.
- All nine tasks (21 measured model calls) passed; median input +0.09%, uncached +0.15%, latency +1.10% versus v0.3.0, within agreed guardrails. No additional live token savings claimed.

See [release validation](RELEASE_VALIDATION.md) and [GitHub releases](https://github.com/nagapraneethk/ADAPTIVE-CONTEXT-OPTIMIZER/releases) for publication status.

## v1.0 distribution
Run `bun scripts/build.ts` to build and smoke-test a native executable for the current platform. See [API](API.md) and [security](SECURITY.md) for API and recovery details.

## v1.0.0: Public API, verified backups and native builds

- Public Bun API, source/native build, consistent no-overwrite backup and read-only backup verification; security and recovery guidance.
- All nine repository tasks (21 measured model calls) passed; median input +0.014%, uncached +0.020%, latency -7.52% versus v0.3.0. Native compaction passed. No additional live token savings claimed.

See [release validation](RELEASE_VALIDATION.md) and [GitHub releases](https://github.com/nagapraneethk/ADAPTIVE-CONTEXT-OPTIMIZER/releases) for publication status.
