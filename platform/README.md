# ACO multi-agent platform preview

Additive experimental adapter layer for the v1.1 MCP runtime. This is **not** a new release or a claim of performance parity across agents. The core runtime and archived benchmarks remain unchanged.

## Setup (Bun 1.2.22+)

From an ACO checkout containing `v1.1/cli.ts`, preview a project-local configuration:

```sh
bun platform/setup.ts claude-code /absolute/path/to/project
```

To create a new config, when the target project has no existing config for that client:

```sh
bun platform/setup.ts claude-code /absolute/path/to/project --write
```

Replace `claude-code` with `codex`, `cursor`, `gemini-cli`, or `opencode`. If the config already exists, the command prints the proposed config and refuses to overwrite it. Manually merge the relevant server entry after reviewing it. Existing configurations are never modified automatically. Machine-specific absolute paths should not be checked into shared Git history.

| Client | Project config | Validation after installation |
|---|---|---|
| Codex | `.codex/config.toml` | `codex mcp list` |
| Claude Code | `.mcp.json` | `claude mcp get adaptive-context-optimizer`; review project approval |
| Cursor | `.cursor/mcp.json` | Review enabled MCP tools in settings |
| Gemini CLI | `.gemini/settings.json` | `/mcp list` in Gemini CLI |
| OpenCode | `opencode.jsonc` | `/mcps`; uses documented `mcp.servers` layout; older versions may differ |

Official client configuration references: [Codex](https://developers.openai.com/codex/mcp/), [Claude Code](https://code.claude.com/docs/en/mcp), [Cursor](https://cursor.com/docs/mcp), [Gemini CLI](https://geminicli.com/docs/tools/mcp-server/), [OpenCode](https://opencode.ai/docs/mcp-servers/).

## Behavior and safety

- One common local stdio MCP server exposes only the v1.1 `memory` tool with default bounded retrieval and no raw retention.
- Each client and canonical workspace receives its own private SQLite database beneath `~/.local/state/adaptive-context-optimizer/platform-v1.1/`. There is no automatic legacy database migration or cross-client sharing. The launcher ignores inherited ACO database, workspace and configuration overrides.
- Explicit setup only. No API keys, model calls, networking, client installation, client configuration overwrites or automatic agent startup.
- Existing native context/compaction policies remain authoritative. MCP access alone does not reproduce the queued Codex benchmark improvements. Use approved non-sensitive notes on long tasks and validate retrieved evidence against current sources. Disable/remove the MCP entry if it adds unnecessary overhead. To uninstall, remove the entry from the project config (or remove a generated file if it contains nothing else); restart the client. Local memory persists until explicitly erased separately.
- Current support is macOS/Linux with Bun. Client compatibility, Windows support, and independently reproduced performance remain unverified. Programmatic config creation assumes a trusted project directory; do not run it against an untrusted or concurrently modified workspace.

## Test

```sh
bun test platform/tests
bun platform/tests/mcp-smoke.ts
```

The second command requires v1.1 in the same checkout. It performs a real local JSON-RPC handshake, tool discovery, memory save/recall, and isolation checks using a temporary home, without invoking an AI model or client. It does not prove that a particular native client accepts the generated config or that its token costs improve.

## Release gates / follow-up

1. Merge this additive preview into the current v1.2 development branch after syncing the latest release. Resolve the known v1.1 checkpoint/memory interaction in the versioned v1.2 runtime; keep v1.0/v1.1 benchmark engines frozen.
2. Run existing regression tests and this smoke test; add both to the correct release branch CI. Validate each actual client and pin tested versions before marking support stable.
3. Implement client-specific orchestration adapters and evaluate matched workloads, preserving all correctness gates, logging provider/model/cache and interruption metadata. Never extrapolate the v1.1 Codex-only results.
4. Normalize observed metrics and calibrated cost estimates, then implement dashboard and publish raw anonymized benchmark evidence. Build a docs site with a clearly versioned quickstart, compatibility matrix and limitations.
5. Package and publish through supported client distribution channels only after installation/uninstallation, permissions, release provenance, and marketplace requirements have been validated.

## Model-independent advisory policy

```sh
printf '%s\n' '{"agent":"codex","operations":45,"packetBytes":1200,"rereadBytes":2000}' | bun platform/orchestration.ts
```

The controller uses explicit client-neutral signals and never fabricates provider context usage. It advises native-only versus bounded-memory, defers economically unjustified recall, and prioritizes critical evidence and native boundaries. It does not yet automatically intercept native client turns, change permissions, or orchestrate agent executions. The frozen runtime policies remain authoritative.

## Benchmark metrics and offline dashboard

```sh
bun platform/verify-archive.ts
bun platform/dashboard.ts benchmarks/results/v1.1.0-extended/report-extended.json dashboard.html C A D
```

`dashboard.html` is a self-contained offline report. The output must not already exist. It reproduces the archived six completed runs and retains the seventh interrupted attempt; 588 checks, both published comparisons, and the download-runtime regression are asserted by `verify-archive.ts`.

For other agents, `metrics.ts` defines the normalized `aco-platform-metrics-v1` data contract. Record one row per attempt, including non-completions. `input` includes cached input, `cached` is nullable when not reported, and output excludes any separate reasoning metric unless included in the provider's reported output total. Keep raw receipts separately; `evidence` identifies them. `matchKey` must identify identical experimental protocol, provider settings, independent grader and evaluation environment, while `fixtureKey` identifies the exact workload fixture. Retain all attempts. Qualify only independently graded successful, fully metered runs. Missing cached tokens or rates suppress cost comparisons. Do not pool savings across unlike clients or models. Rate cards are explicit, dated USD per million tokens; estimates are not bills. The normalized gate is a conservative reporting predicate and cannot replace a workload-specific release gate. Externally supplied qualification, fingerprints, release gate and grade identity still require independent receipt verification. The importer does not replace `scripts/verify-v11-evidence.ts`.

For cross-client benchmark collection, run each client with the same pinned model, fixture, public requirements, hidden independent grader and permission/environment controls in separate clean workspaces. Include native-only and ACO-assisted arms per client, retain attempts and observed token receipts, and compare only matched pairs. The existing Codex harness remains the live runner; native runners for other clients and fresh live measurements remain outstanding.

## Documentation and distribution

Open `platform/docs/index.html` locally to preview the static documentation site. It can be hosted from a GitHub Pages workflow after the preview is reviewed and merged into a release branch. Its v1.1 numbers must remain labeled as historical, limited-scope orchestration measurements. No public deployment or marketplace submission has been performed.

Marketplace release checklist: package the versioned runtime and adapter with integrity hashes; verify clean install, uninstall and default permissions; test the native client version; prepare the listing with its actual compatibility status; use the platform's supported publishing mechanism under the maintainer account; verify published artifact provenance. Native-client distribution credentials, package ownership and current eligibility need confirmation before publishing.

Build and verify a portable source bundle for local evaluation (no account uploads):

```sh
bun platform/package-preview.ts . /tmp/aco-platform-preview
bun platform/verify-bundle.ts /tmp/aco-platform-preview
cd /tmp/aco-platform-preview
bun test platform/tests
bun platform/tests/mcp-smoke.ts
```

The bundle is allowlisted: only versioned runtime code, public documentation, and platform modules are included. It omits project configuration, local memory, benchmark receipts, user credentials and Git metadata. SHA-256 inventory verification detects accidental file changes; it is not a signature or proof of publisher identity. Verify before installation, because running setup within the bundle or writing extra files inside it intentionally changes the inventory. Archived benchmark input must be supplied separately for dashboard generation. To test a dual-runtime preview, run `bun platform/package-preview.ts . /tmp/aco-dual-preview --include-v12`, verify it with `bun platform/verify-bundle.ts /tmp/aco-dual-preview`, then run `bun platform/tests/mcp-smoke.ts --all` inside that bundle. The default remains v1.1; v1.2 requires explicit selection. Neither bundle constitutes a public release.

## v1.2 runtime candidate and backward compatibility

Existing configurations continue to use v1.1; only an explicit selection enables the unpublished v1.2 candidate:

```sh
bun platform/setup.ts codex "$(pwd)" --runtime=v1.2
bun platform/tests/mcp-smoke.ts --all
```

For an existing project, review the generated snippet and manually append `"v1.2"` to the existing ACO launcher arguments if you want to test the development runtime. Restart Codex. Remove that argument to return to stable v1.1. The separate `platform-v1.2` database namespace prevents mixing runtime writers or implicitly reinterpreting old task requirements. Existing memory is not automatically migrated. Both versions use the same project-local opt-in and bounded default tool inventory. Do not claim a v1.2 performance improvement before the matched live benchmarks pass.

## CI and documentation deployment

The workflow templates in `platform/ci/` are deliberately not active until merged into `.github/workflows/` in the actual development checkout. Copy `platform-ci.yml` for offline validation on macOS/Linux. It checks both runtimes, demos, historical archive verification, the docs build, marketplace bundle integrity and the stable package. It runs the full regression suite on both hosted operating systems. Run the same checks locally with `bash platform/ci/validate.sh`; append `--native-marketplace` to additionally test local Codex marketplace installation in an isolated temporary home. Copy `pages.yml` only after reviewing the GitHub Pages settings and action versions. The deployment is manually initiated on `main` with explicit evidence-scope confirmation and deploys only the built public documentation; it does not deploy credentials, raw receipts, databases or configs. For verified-v1.2 scope, it replays the reviewed public long archive at `benchmarks/results/v1.2.0-long/` and preserves the historical v1.1 section. Configure GitHub Pages to use GitHub Actions first. Pages actions use major-version references; review or pin them to verified full commit SHA values before enabling deployment.

Preview the complete static site (including the generated benchmark view):

```sh
bun platform/build-docs.ts . /tmp/aco-docs-site
open /tmp/aco-docs-site/index.html
```

## Codex local marketplace preview

```sh
bun platform/build-marketplace.ts . /tmp/aco-marketplace
bun platform/tests/marketplace-smoke.ts .
```

To evaluate the local marketplace on your own Codex installation:

```sh
codex plugin marketplace add /tmp/aco-marketplace
codex plugin add adaptive-context-optimizer@aco-preview
codex plugin list --marketplace aco-preview
```

The local preview is an installable skill package, with the stable MCP runtime as an adjacent independently verifiable bundle. It does not auto-register the MCP server: use explicit project-local setup as before. Choose a persistent directory instead of `/tmp` for ongoing installations/configurations. Never configure both duplicate MCP entries for the same project. This is not a submission to the public Codex plugin directory. Before claiming public eligibility, review the current platform-specific submission rules and distribution model for local stdio servers; do not expose a user's local database via a public remote service merely to qualify.

References: [Codex plugin packaging](https://developers.openai.com/plugins/build/plugins), [plugin submission](https://developers.openai.com/plugins/deploy/submission), [GitHub Pages deployment](https://docs.github.com/en/get-started/start-your-journey/deploying-your-website-automatically).

The marketplace builder, workflow templates, and docs builder belong to the full source checkout; the portable stable runtime bundle is intentionally smaller and excludes those development-only publishing tools.

## Launch readiness gate

See [RELEASE-RUNBOOK.md](RELEASE-RUNBOOK.md) for the pinned v1.2 preflight and nested live cohort commands. `bun platform/release-check.ts . <evidence-dir>` requires the native long-cohort evidence, verifies source and protocol identity, replays retained receipts and rejects unqualified, partial, or multi-attempt runs. This is read-only and intentionally blocks on missing evidence. The dashboard also accepts the native v1.2 report schema; missing elapsed time/usage is retained as unknown. After a successful native long cohort, `bun platform/v12-release-kit.ts . <evidence-dir> <new-external-output-dir>` replays all retained receipts before generating sanitized review-only release drafts. No pilot or extended report can authorize these drafts. `platform/quota-recovery.ts` provides a separate observed-overhead recovery review for one terminal candidate quota interruption and at most one independently replayed native-batched baseline telemetry interruption; it preserves every attempt and applies the original numerical thresholds, but never authorizes the strict release kit. See the runbook for explicit approval and limitations. To prepare an independently replayable review copy of the sanitized receipts, use `bun platform/archive-v12.ts build . <private-evidence-dir> <new-external-dir>` and `bun platform/archive-v12.ts verify . <archive-dir>`. It copies only the allowlisted report, manifest and per-run sanitized result/trace files, never the entire experiment folder. Manual privacy review and hosted CI are still required before publication.

Use `bun platform/launch-kit.ts . /tmp/aco-launch-kit` to generate a README snippet, launch brief, social draft and dashboard from the actual archived v1.1 data. Both launch and documentation builders require the exact frozen v1.1 report SHA-256; they reject edited reports before creating output. All outputs are historically scoped and require maintainer review before publication. These builders are source-checkout development tools, not part of the smaller portable stable bundle.

## New-user experience

```sh
bun platform/demo.ts
bun platform/doctor.ts codex "$(pwd)"
```

The credential-free demo saves a synthetic critical note in one process, shuts the process down, opens a fresh MCP process and verifies the exact retrieved finding and source. Local temporary data is deleted; no real project configuration, private database or model is accessed. This demonstrates persistence, not compaction or token savings. The doctor inspects only the selected configuration entry, checks the chosen runtime, detects config drift, and never executes the configured foreign command or prints unrelated entries. A matching project config does not prove native client trust or successful registration; verify those in the client itself.

The `community/` directory contains opt-in repository issue/PR templates and candidate contributor work items. Review and copy the templates into `.github/` after approval; do not automatically open issues or overwrite existing templates. They invite independent reproduction and provide privacy-safe reporting guidance.

## Experimental R2 follow-up (not released)

The completed v1.2 long cohort failed one native-batched comparison despite aggregate savings. `bun platform/diagnose-v12-regression.ts . <frozen-evidence-dir>` replays the original receipts and compares per-stage token increments, elapsed time and coding operations. `bun platform/prepare-r2.ts . <frozen-evidence-dir>` generates a **new** benchmark directory `benchmarks/real-world-v12-r2/` with compact candidate workflow instructions. It refuses an existing target, preserves the original harness, verifies identical control prompts, workload contracts and candidate final review, and uses a distinct protocol identity. No changes to required validation, reasoning policy, runtime, thresholds, or graders. Test offline before running a fresh experiment with a new output directory; never pool old and new evidence. R2 is not a certified improvement or new runtime version. The release checker, archive, dashboard, release drafts and verified docs accept R2 as a distinct evidence revision only. The verifier checks the exact approved source delta against the original harness, rebuilds the R2 manifest, replays all receipts, and reruns the original gate for nested pilot, extended and long cohorts. It does not permit quota/telemetry replacement attempts or aggregate-only wins. Use `bun platform/release-check.ts . <r2-evidence-dir> --r2`. The R2 archive and public summary use separate schemas, and the manual Pages scope is `verified-v1.2-r2` (reviewed archive at `benchmarks/results/v1.2.0-r2-long/`). No R2 performance claims for the default MCP runtime alone; prompt-policy delivery and release scope require manual review. See the runbook.

For the final R2 publication handoff, `bun platform/r2-publication.ts draft . <reviewed-r2-archive>` writes a complete review-only README to stdout from replayed evidence, preserving historical sections. After the reviewed README and canonical archive are committed together, `bun platform/r2-publication.ts verify .` requires their exact agreement. Normal platform CI checks this automatically if either the R2 evidence markers or archive is present; pending development CI is not release approval.
