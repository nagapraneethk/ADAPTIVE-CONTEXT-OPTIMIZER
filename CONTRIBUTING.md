# Contributing

The project uses Git and the Bun version in [`.bun-version`](.bun-version). The core has no package dependencies. Run these checks from the repository root.

```sh
bun test
bun benchmark.ts 1 4
git diff --check
```

The tests and offline benchmark run without Codex credentials. The optional live checks in the [README](README.md) and [benchmark report](BENCHMARK.md) use your configured Codex inference access.

Open an issue with the Bun and Codex versions, operating system, a minimal reproduction, and the expected and observed results. Use a synthetic fixture and omit transcripts, databases, credentials, and sensitive file paths. For benchmark changes, include the exact command, the measured or simulated results, and any change to the success criteria.

Keep pull requests focused. Add a regression test when changing behavior, and update the relevant documentation and acceptance criteria.

## Candidate release gates

Run `bun benchmarks/gate.ts` in addition to the tests. For reproducible paired local timing, check out the previously approved baseline in a separate directory and run `bun benchmarks/performance.ts /path/to/baseline`. Never replace the frozen baseline with candidate output. Read [ROADMAP.md](ROADMAP.md) for promotion rules; native checks require a functioning Codex environment.
