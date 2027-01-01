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

## 3. Verify retained long-cohort evidence

```sh
bun platform/release-check.ts . "$ACO_RW_OUTPUT"
```

The check rebuilds the native source/protocol manifest, compares its fingerprint, replays actual retained result and trace receipts through the native grading/metering summary and requires the exact saved report, 18 fully metered single-attempt runs, six complete matched triples, and the native strict release gate. It cannot substitute for hosted CI, manual evidence review or independent external replication.

Generate a local dashboard of the retained v1.2 report (including any failed/incomplete rows):

```sh
bun platform/dashboard.ts "$ACO_RW_OUTPUT/report-long.json" /tmp/aco-v12-dashboard.html C A D
```

## 4. Public launch preparation

```sh
bun platform/launch-kit.ts . /tmp/aco-launch-kit
bun platform/build-docs.ts . /tmp/aco-site
```

These use the **historical v1.1** benchmark until v1.2 is independently qualified. Do not copy private output folders to GitHub. Review the full README update, publish only sanitized approved evidence, and inspect the staged diff. Generated `.mcp.json`, `.codex/config.toml`, dashboards, credentials, private SQLite data and benchmark output must not be staged indiscriminately. Stage explicit project paths, not `git add .`.

The platform CI template is safe to enable on the development branch; the Pages deployment workflow stays manual and main-only. Before a public release, confirm hosted CI is green on the exact release commit and manually review the current plugin-directory requirements. Local marketplace installation is verified; a public listing is not published.
