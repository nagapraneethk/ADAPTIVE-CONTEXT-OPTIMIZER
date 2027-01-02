#!/usr/bin/env bash
# Local/CI offline validation. Never starts Docker, live inference or publication.
set -euo pipefail
cd -- "$(dirname -- "$0")/../.."
if [[ $# -gt 1 || ( $# -eq 1 && "$1" != --native-marketplace ) ]]; then
  echo 'Usage: bash platform/ci/validate.sh [--native-marketplace]' >&2
  exit 2
fi
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
bun test
# Validate the checked-in R2 source delta (never regenerate the live harness).
if [[ -d benchmarks/real-world-v12-r2 ]]; then
  bun -e 'import {verifyR2Sources} from "./platform/r2-sources"; verifyR2Sources(process.cwd()); console.log("PASS: approved R2 prompt-only source delta")'
fi
# Development may lack public evidence; once committed, it must replay and
# match the exact R2 README section. This never publishes anything.
bun platform/r2-publication.ts check-if-present .
bun platform/tests/mcp-smoke.ts --all
bun platform/demo.ts
bun platform/demo.ts v1.2
bun scripts/verify-v11-evidence.ts
bun platform/verify-archive.ts
bun benchmarks/real-world-v12/diagnose-v11.ts
bun platform/build-docs.ts . "$scratch/site"
test -s "$scratch/site/index.html"
test -s "$scratch/site/benchmark.html"
bun platform/launch-kit.ts . "$scratch/launch-kit"
test -s "$scratch/launch-kit/README-SNIPPET.md"
test -s "$scratch/launch-kit/share-card.html"
bun platform/build-marketplace.ts . "$scratch/marketplace"
bun platform/verify-bundle.ts "$scratch/marketplace/runtime"
bun platform/package-preview.ts . "$scratch/bundle"
bun platform/verify-bundle.ts "$scratch/bundle"
(cd "$scratch/bundle" && bun test platform/tests && bun platform/tests/mcp-smoke.ts && bun platform/demo.ts)
bun platform/package-preview.ts . "$scratch/dual-bundle" --include-v12
bun platform/verify-bundle.ts "$scratch/dual-bundle"
(cd "$scratch/dual-bundle" && bun test platform/tests && bun platform/tests/mcp-smoke.ts --all && bun platform/demo.ts v1.2)
if [[ $# -eq 1 ]]; then
  bun platform/tests/marketplace-smoke.ts .
fi
printf '\nPASS: offline checks complete. Native v1.2 evidence and hosted CI are separate release gates.\n'
