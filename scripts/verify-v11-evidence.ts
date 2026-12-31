import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sha256 } from "../benchmarks/live-runner";
import { manifest } from "../benchmarks/real-world-v11-batched/records";
import { options } from "../benchmarks/real-world-v11-batched/config";
import { summary } from "../benchmarks/real-world-v11-batched/main";
const root=join(import.meta.dir,"../benchmarks/results/v1.1.0-extended");
const saved=JSON.parse(readFileSync(join(root,"manifest.json"),"utf8"));
const {fingerprint,...metadata}=saved;
if(sha256(JSON.stringify(metadata))!==fingerprint)throw Error("Archived manifest hash mismatch");
const rebuilt=manifest({...options({}),...saved.config},saved.imageID,saved.versions);
// Host platform is historical metadata; CI may replay on another platform.
const {host:currentHost,fingerprint:currentFingerprint,...current}=rebuilt;
const {host:historicalHost,...historical}=metadata;
if(JSON.stringify(current)!==JSON.stringify(historical))throw Error("Archived benchmark source/runtime mismatch");
const expected=JSON.parse(readFileSync(join(root,"report-extended.json"),"utf8"));
const actual=summary(root,saved,"extended");
if(JSON.stringify(expected)!==JSON.stringify(actual))throw Error("Archived evidence replay differs from report");
if(actual.qualified!==6||actual.attempts!==7||actual.fullTriples!==2||actual.releaseEligible||actual.gate.passed||
 JSON.stringify(actual.gate.issues)!==JSON.stringify(["multiple-or-missing-inference-attempts","download-integration.1:runtime-vs-D"]))
 throw Error("Limited-scope release evidence changed");
console.log(JSON.stringify({verified:true,qualified:actual.qualified,attempts:actual.attempts,gate:actual.gate},null,2));
