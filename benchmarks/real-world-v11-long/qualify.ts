import type {Result} from "./execution";
import {verifyLiveEvidence} from "./evidence";
import {sha256} from "../live-runner";
export type Coverage="full"|"unmetered-compaction"|"invalid";
export function qualify(run:Result,evidence:string):Coverage {
 if(run.status!=="completed"||!run.success||!run.measured||!run.grade?.passed||!run.recovery||!run.fixtureHash||!run.trace||
  run.trace.providerErrors||run.trace.unexpected||run.trace.unfinishedTools||
  !Number.isFinite(run.wallMs)||run.wallMs!<=0||sha256(evidence)!==run.evidenceHash||!verifyLiveEvidence(run,evidence))return "invalid";
 // Native automatic compaction may not be separately billed in the trace; do not claim complete cost.
 return run.trace.observedCompactions?"unmetered-compaction":"full";
}
