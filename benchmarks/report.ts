import { readFileSync } from "node:fs";
import { ratesFromEnvironment, summarize } from "./metrics";
const [file] = process.argv.slice(2);
if (!file) throw new Error("Usage: bun benchmarks/report.ts <benchmark JSON>");
const data = JSON.parse(readFileSync(file, "utf8"));
if (!Array.isArray(data.runs) || !data.runs.length) throw new Error("No benchmark runs");
const rates = ratesFromEnvironment();
console.log(JSON.stringify({ scope: data.scope, rates, summary: summarize(data.runs, rates) }, null, 2));
