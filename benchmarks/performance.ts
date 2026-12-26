// Run with the path to a verified v0.1.0 source checkout. No network or inference.
import { resolve } from "node:path";
import { Store } from "../store";
import { verifyBaseline } from "./baseline-source";
const [oldRoot] = process.argv.slice(2);
if (!oldRoot) throw new Error("Usage: bun benchmarks/performance.ts <baseline-source-directory>");
const { Store: Previous } = await import(resolve(verifyBaseline(oldRoot), "store.ts"));
const previous = new Previous(import.meta.dir, ":memory:");
const candidate = new Store(import.meta.dir, ":memory:");
const stores = [previous, candidate];
const samples = 31;
const report = [];
let count = 0;
try {
  for (const n of [100, 1000, 5000, 10000]) {
    for (; count < n; count++) for (const store of stores) store.remember({
      task: "scale", step: count, category: "episodic", finding: "sample result " + count,
      source: "fixture:" + count, importance: 5, verification: "observed",
    });
    for (const store of stores) for (let j = 0; j < 5; j++) store.retrieve("scale", "sample result", 6000);
    const times: number[][] = [[], []];
    for (let j = 0; j < samples; j++) for (const index of j % 2 ? [1, 0] : [0, 1]) {
      const start = performance.now();
      const packet = stores[index].retrieve("scale", "sample result", 6000);
      times[index].push(performance.now() - start);
      if (packet.status !== "ok" || Buffer.byteLength(JSON.stringify(packet)) > 6000) throw new Error("Packet correctness regression");
    }
    const [before, after] = stores.map(store => store.retrieve("scale", "sample result", 6000).memories.map((x: any) => x.finding));
    if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error("Candidate changed selected evidence");
    const stats = (values: number[]) => {
      values.sort((a, b) => a - b);
      return { medianMs: values[Math.floor(samples / 2)], p95Ms: values[Math.ceil(samples * .95) - 1] };
    };
    report.push({ records: n, baseline: stats(times[0]), candidate: stats(times[1]) });
  }
} finally { for (const store of stores) store.close(); }
const failures = report.filter(row => row.candidate.medianMs > row.baseline.medianMs * 1.10 + 0.5 ||
  row.candidate.p95Ms > row.baseline.p95Ms * 1.20 + 1);
const improved = report.some(row => row.candidate.medianMs <= row.baseline.medianMs * .90);
const passed = !failures.length && improved;
console.log(JSON.stringify({ environment: { bun: Bun.version, platform: process.platform, arch: process.arch },
  samples, passed, improved, failures, report }, null, 2));
if (!passed) process.exitCode = 1;
