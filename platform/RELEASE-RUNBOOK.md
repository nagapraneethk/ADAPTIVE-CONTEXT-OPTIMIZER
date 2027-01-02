# v1.2 release readiness — manual gates

Run from the `codex/v1.2.0-development` checkout. Do not overwrite or pool the frozen v1.1 evidence. Live inference is intentionally not automated by platform code. No v1.2 release is authorized until the native long-cohort replay and hosted CI pass.

## 1. Offline checks

```sh
bash platform/ci/validate.sh --native-marketplace
```

The default validation command does not need a native Codex installation; omit `--native-marketplace` for the exact hosted-CI check. That option adds a temporary-home local Codex marketplace smoke test, without inference. No live benchmark sources or private output are altered.

## 2. Fresh native benchmark (manual inference approval)

Use the same pinned image and historically recorded rate card as v1.1 for comparability. Confirm the image exists locally; do not silently substitute a different image. These are historical API-equivalent rates, not a current invoice or subscription estimate. Use the dedicated account credentials from the earlier benchmark setup without copying or committing any auth file. The native runner enforces private auth-file permissions.

```sh
export ACO_RW_MODEL=gpt-6.2-sol
export ACO_RW_IMAGE="$(bun -e 'console.log(JSON.parse(await Bun.file("benchmarks/results/v1.1.0-extended/manifest.json").text()).imageID)')"
docker image inspect "$ACO_RW_IMAGE" --format '{{.Id}}'
# Create once for this experiment; retain this path for all three cohorts.
export ACO_RW_OUTPUT="$(mktemp -d /Volumes/MacSSD/ACO-Benchmarks/v12.XXXXXX)"
export ACO_PRICE_MODEL=gpt-6.2-sol
export ACO_PRICE_EFFECTIVE_DATE=2026-12-29
export ACO_PRICE_SOURCE=https://developers.openai.com/api/docs/models/gpt-6.2-sol
export ACO_INPUT_USD_PER_MTOK=2
export ACO_CACHED_USD_PER_MTOK=0.1
export ACO_OUTPUT_USD_PER_MTOK=10
bun benchmarks/real-world-v12/main.ts preflight pilot
```

After preflight succeeds and you explicitly approve inference usage, run each cohort separately. The native runner fails closed if the preceding cohort has not met its gate. Stop on any failure, retain all evidence and inspect it before further runs. Do not use `--retry-incomplete` automatically.

```sh
bun benchmarks/real-world-v12/main.ts run pilot --approve-live
# Only if the pilot gate passes:
bun benchmarks/real-world-v12/main.ts run extended --approve-live
# Only if the extended gate passes:
bun benchmarks/real-world-v12/main.ts run long --approve-live
```

The long cohort has six matched triples and 18 runs, including the pilot and extended slots. Keep the original output folder for nested cohorts; do not recreate it between commands. Check usage and budget before approving inference. If any threshold fails, do not publish or claim v1.2 wins.

### Provider quota interruption — separate observed-overhead review

If the sole interrupted attempt was a terminal provider-quota failure in candidate C, the explicit post-interruption recovery protocol can preserve completed runs. It does not modify the native benchmark sources or original single-attempt gate. Inspect before authorizing more inference:

```sh
bun platform/quota-recovery.ts inspect . "$ACO_RW_OUTPUT"
# Only after quota returns, with the same pinned configuration:
bun platform/quota-recovery.ts resume . "$ACO_RW_OUTPUT" --approve-live
bun platform/quota-recovery.ts verify . "$ACO_RW_OUTPUT"
```

The wrapper accepts exactly one original candidate quota attempt and at most one retry; every other run must be untouched or fully qualified on its first attempt, except the narrowly defined single baseline telemetry exception below. It replays the partial observed token counters and exact native source fingerprint, retains the interrupted attempt, adds its observed tokens, cache-aware and normalized cost, and wall time to the recovered candidate, and applies the unchanged native thresholds to all six matched triples. A second quota, another unsupported invalid run, or a failed threshold stops recovery. A single native-batched D baseline telemetry exception is additionally supported after the candidate quota retry succeeds: original run must independently pass grading, continuity and native usage replay, with exactly one unclosed command receipt in a completed turn and no other telemetry failure. The original stays invalid; one fully qualified replacement is required. No original failed baseline overhead is added to the replacement. A second sensitivity check caps each baseline token, cost, normalized cost and runtime metric at the original observed value (or the replacement if smaller), so an expensive replacement cannot artificially create a win. Both checks must pass. This is a second post-interruption methodology amendment; the original strict gate remains failed. Unreported failed-request billing remains unknown; observed overhead is a lower bound, not fully metered cost certification. The report deliberately says `strictReleaseEligible: false` even if `observedRecoveryPassed: true`. A recovered cohort is not an original strict-gate pass, and the strict release kit/archive remain blocked. Any limited-scope publication requires explicit manual approval and disclosure of this post-interruption amendment. Do not delete or selectively copy attempts.

## 3. Verify retained long-cohort evidence

```sh
bun platform/release-check.ts . "$ACO_RW_OUTPUT"
```

The check rebuilds the native source/protocol manifest, compares its fingerprint, replays actual retained result and trace receipts through the native grading/metering summary and requires the exact saved report, 18 fully metered single-attempt runs, six complete matched triples, and the native strict release gate. It cannot substitute for hosted CI, manual evidence review or independent external replication.

Generate a local dashboard of the retained v1.2 report (including any failed/incomplete rows):

```sh
bun platform/dashboard.ts "$ACO_RW_OUTPUT/report-long.json" /tmp/aco-v12-dashboard.html C A D
```

## 4. Verified v1.2 release drafts

Only after the successful long benchmark, generate review-only public summary, README snippet, offline benchmark dashboard, release notes and announcement draft using the same native evidence replay:

```sh
bun platform/v12-release-kit.ts . "$ACO_RW_OUTPUT" /tmp/aco-v12-release-drafts
```

The output directory must be new and outside the source checkout and private benchmark directory. The kit rejects a pilot, extended, incomplete or failed long report, a locked benchmark, a manifest mismatch or unverified receipts. It exports allowlisted aggregate/per-pair numbers, not raw logs or private paths. Review the draft, exact release commit, hosted CI, and approved sanitized evidence independently before using it. Keep v1.1 historical claims separate.

## 5. Prepare review-only replayable evidence

```sh
bun platform/archive-v12.ts build . "$ACO_RW_OUTPUT" /tmp/aco-v12-evidence-review
bun platform/archive-v12.ts verify . /tmp/aco-v12-evidence-review
```

Only successful native long evidence is accepted. The archive contains exactly 38 allowlisted evidence files plus an inventory and README, verifies all hashes and replays the copied receipts. It is not a signature or permission to publish. The privacy screen is defense-in-depth, not a replacement for a complete manual review. Never upload the original private experiment directory. The reviewed archive may be copied to `benchmarks/results/v1.2.0-long/` only after approving every file; then verify it again from the matching checkout.

## 6. Public launch preparation

```sh
bun platform/launch-kit.ts . /tmp/aco-launch-kit
bun platform/build-docs.ts . /tmp/aco-site
```

These use the **historical v1.1** benchmark until v1.2 is independently qualified. Do not copy private output folders to GitHub. Review the full README update, publish only sanitized approved evidence, and inspect the staged diff. Generated `.mcp.json`, `.codex/config.toml`, dashboards, credentials, private SQLite data and benchmark output must not be staged indiscriminately. Stage explicit project paths, not `git add .`.

A dual-runtime portable preview can be built using `bun platform/package-preview.ts . /tmp/aco-dual-preview --include-v12`; verify its inventory and explicitly select v1.2 when testing. The stable marketplace package remains unchanged.

To preview the v1.2 evidence documentation site after archive verification, run `bun platform/build-release-docs.ts . /tmp/aco-v12-evidence-review /tmp/aco-v12-docs`. It preserves historical v1.1 evidence and refuses missing/unverified archives. The manual Pages workflow template supports an explicit verified-v1.2 scope after the reviewed archive is committed on main.

The platform CI template is safe to enable on the development branch; the Pages deployment workflow stays manual and main-only. Before a public release, confirm hosted CI is green on the exact release commit and manually review the current plugin-directory requirements. Local marketplace installation is verified; a public listing is not published.

## 7. Separate R2 release candidate

The original v1.2 long cohort did not pass its native gate. Preserve it unchanged; do not pool it with R2 or present the original failure as a pass. R2 is a prompt-only candidate workflow experiment, not a standalone runtime performance measurement. The R2 benchmark protocol and its distinct fingerprint must already have been frozen before its pilot. Do not edit or regenerate its sources during a live cohort.

Once the fresh R2 pilot and extended gates have passed, run the long cohort in the same R2 output directory. The strict release path requires exactly 18 qualified single-attempt runs and six full matched triples. Every triple must meet the **unchanged** original thresholds against both A and D: ≥10% token and observed API-equivalent cost reduction, no normalized-cost regression, ≥5% runtime reduction, and 100–200 real baseline A operations. Original provider-retry safeguards, independent graders and metering requirements remain in force. Any invalid or repeated attempt blocks strict release; do not use original quota recovery to authorize R2.

After the long benchmark has stopped and passed:

```sh
bun platform/release-check.ts . "$ACO_RW_OUTPUT" --r2
bun platform/v12-release-kit.ts . "$ACO_RW_OUTPUT" /tmp/aco-v12-r2-release-drafts
bun platform/archive-v12.ts build . "$ACO_RW_OUTPUT" /tmp/aco-v12-r2-evidence-review
bun platform/archive-v12.ts verify . /tmp/aco-v12-r2-evidence-review
bun platform/build-release-docs.ts . /tmp/aco-v12-r2-evidence-review /tmp/aco-v12-r2-docs --r2
```

The R2 release verifier also compares all fingerprinted R2 sources against the deterministic approved prompt-only transformation of the original harness, rebuilds the exact manifest and reruns the original gate for the nested pilot, extended and long cohorts from the same receipts. It refuses mismatched schema/protocol identity, altered gate/graders, incomplete or mixed evidence, and a saved report that differs from replay. No live inference occurs during verification. The release kit and archive select the verifier by the report schema and verify the matching protocol; their output labels and schemas identify R2. The verified docs and Pages workflow support a distinct R2 scope. Archive only manually reviewed files to `benchmarks/results/v1.2.0-r2-long/`, not the original v1.2 archive path. Recheck from the exact proposed release commit with hosted CI green. Verify that any published workflow actually delivers the tested R2 candidate instructions, and describe the scope honestly: a tested queued orchestration policy, not savings from the default MCP runtime alone. No automatic publication or implied independent replication.

### Final R2 README and hosted CI handoff

Do not merge/release from only pilot or extended results. After the long gate passes and the archive has been manually privacy-reviewed, create a full README review draft without modifying the checkout:

```sh
bun platform/r2-publication.ts draft . /tmp/aco-v12-r2-evidence-review > /tmp/aco-v12-r2-README.md
```

Review the draft and archive, then place them together in the proposed release commit (README.md and `benchmarks/results/v1.2.0-r2-long/`). The historical sections are preserved. The R2 section is bounded by explicit markers and must match the exact aggregate and per-pair data replayed from the canonical archive; do not edit those figures manually. Run:

```sh
bun platform/r2-publication.ts verify .
bash platform/ci/validate.sh
```

Development CI may pass without a release archive (status: pending); once the canonical archive or README evidence markers exist, CI requires both, verifies the archive hashes, replays the original strict gate, and checks the exact README evidence section. A mismatch or partial commit fails CI. After manual privacy/scope review, push the final evidence commit, wait for all checks, open the PR, review any merge changes, and rerun checks on the final main commit before creating a tag or publishing. This gate is not an automatic release or an independent external reproduction.
