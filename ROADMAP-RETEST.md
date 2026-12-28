# Roadmap live retry

The December 26, 2026 batch passed all 22 offline checks and all nine v0.3.0 release gates. Promote v0.3.0 only after hosted CI accepts its exact release head. No subsequent version has passed its live acceptance gates.

| Version | First live attempt |
| --- | --- |
| 0.4.0 | Both packet formats failed exact-answer validation (six measured calls). Compact packet was smaller, but this is not correctness-qualified token savings. |
| 0.5.0 | Pre-compaction succeeded; post-compaction provider usage limit interrupted the smoke test. |
| 0.6.0 | Native control returned no complete measured inference. |
| 1.0.0 | Native control returned no complete measured inference; compaction hit the provider usage limit. |

The earlier v0.4.0 answer verifier did not preserve diagnostic detail. The revised harness tests two exact synthetic identifiers in equivalent expanded and compact packets; reports retain exact-key and per-value correctness plus the answer hash and byte count, not raw model output. Neither engine, packet codec nor release gate thresholds were changed. Six successful paired calls, lower measured median input and existing non-regression criteria remain necessary.

After the usage allowance is restored, from this retry branch:

```sh
bun scripts/retest-roadmap.ts gpt-5.6-sol --dry-run
bun scripts/retest-roadmap.ts gpt-5.6-sol 0.4.0
bun scripts/retest-roadmap.ts gpt-5.6-sol 0.5.0 0.6.0 1.0.0
```

The optional version list can limit a retry to a single gate. Omitting the list runs the remaining versions in roadmap order. Each run uses fresh archived candidate commits, creates a separate local report directory, and stops at the first unsuccessful gate. Do not rerun the entire --live batch simply because later gates were blocked. Successful isolated retries still require sequential review and hosted CI before promotion. No release is published by this script.

## December 27 follow-up

v0.3.0 was published after hosted CI passed. The corrected v0.4.0 cohort achieved six exact answers with no tools; median input 22,862 → 22,476, median time 6,234 → 5,306 ms, and packet bytes 5,791 → 3,914. However, median uncached input rose 1,870 → 13,132 because observed provider cache hits were uneven. The original failed report is preserved. No cost improvement is claimed.

The next experiment adds a fresh equal-width run label at the beginning of each user prompt. This does not guarantee cache isolation: the provider may still reuse system prefixes. All three pairs must report exactly equal cached-token counts, retain exact answers and pass the original input, uncached, total, latency and optional cost thresholds. No unmatched sample is discarded. A cache mismatch remains an unsuccessful gate, not a pass.

Use `--independent` to continue independent later-version diagnostic gates after a correctness or comparison failure. It still stops on an explicit provider limit or entirely unmeasured cohort. This flag does not alter sequential publication requirements.

## Second retest: December 27

- v0.4.0: six exact answers again. Across both corrected cohorts, all 12 responses are correct and every candidate input count is smaller. Median input in the second cohort 22,905 → 22,517; time 6,422 → 5,569 ms. The provider cache balance reversed compared with the first corrected cohort (only one of three pairs matched in each). The strict actual-cache gate remains unresolved.
- v0.5.0 and v1.0.0: exact MCP evidence survived native compaction; both reports passed and are preserved. The retry runner reuses the reports only for identical model, store and CLI hashes.
- v0.6.0 and v1.0.0: baseline and native control also failed; repository performance comparisons were not evaluable. The prior harness only recognized one exact grouped cat invocation, ambiguous report wording, and exactly one code spelling. Actual prior command text and submitted source were not retained, so individual failures cannot be retrospectively reclassified.

The repaired repository harness accepts complete successful grouped or separate simple cat calls, verifies the exact JSON schema and logs per-field correctness, and recognizes a finite catalog of pre-authored pure return-expression equivalents. Imports, signatures, surrounding source and public tests remain protected. Only trusted matched source runs in the independent private test directory. The original complete-task and performance thresholds remain unchanged, and no failed task is promoted. The retry runner overlays the revised benchmark files into disposable v0.6.0/v1.0.0 archives, leaving engine hashes unchanged.

```sh
bun benchmarks/v04-cache-evidence.ts
bun scripts/retest-roadmap.ts gpt-5.6-sol 0.6.0 1.0.0 --independent
```

The first command is an offline diagnostic and intentionally exits nonzero: intrinsic input/answer improvements pass but actual matched-cache evidence does not. The second command retests only the repository gates, reusing the successful v1.0.0 compaction report. v0.5.0 can be independently checked with a hash-matched report without another model call.

A possible future release-policy decision is to accept opt-in packet compression on correctness and intrinsic measured input savings, with cache-normalized economic scenarios reported separately and no claim of actual billing savings. That is distinct from the existing strict live provider-cache gate; this change does not adopt that policy or publish any later versions.


## Final user-run evidence
Both revised repository cohorts passed all nine tasks; v1.0 compaction matched the previously verified source. The user approved the distinct v0.4 intrinsic and provider-cache methodology on December 28. See release evidence gate and raw reports; hosted CI remains separate.
