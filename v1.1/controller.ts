// Experimental host-side policy: no provider telemetry is rewritten, no extra model turns.
export type ContextSample={input:number;cached:number;output:number};
export const outputTokenLimit=2048;
export const conciseGuidance="Use narrow file/symbol reads and compact validation output (bun run public-check.ts N --compact for stage N). Batch independent reads when useful; retain exact failure details and retrieve targeted ranges if output is truncated. Avoid repeating successful checks without a change. Do not omit validation or modify tests.";
export const resetPolicy=Object.freeze({minContext:64_000,warmContext:100_000,minRemaining:6,minGrowth:8_192,warmRatio:.95,cooldown:6,maxResets:2});
export function decideReset(samples:readonly ContextSample[],remaining:number,stagesSinceReset:number,resets:number) {
  const p=resetPolicy;
  if(resets>=p.maxResets)return "reset-limit";
  if(remaining<p.minRemaining)return "near-finish";
  if(stagesSinceReset<p.cooldown||samples.length<3)return "cooldown";
  const recent=samples.slice(-3);
  if(recent.some(s=>!Number.isSafeInteger(s.input)||s.input<=0||!Number.isSafeInteger(s.cached)||s.cached<0||s.cached>s.input||!Number.isSafeInteger(s.output)||s.output<0))return "unknown-context";
  const last=recent[2],size=last.input+last.output,first=recent[0].input+recent[0].output;
  if(size<p.minContext)return "small-context";
  if(size-first<p.minGrowth)return "low-growth";
  if(recent.every(s=>s.cached/s.input>=p.warmRatio)&&size<p.warmContext)return "warm-cache";
  return "checkpoint";
}
export const checkpointInstruction="At the end of your response include a concise progress checkpoint: files changed, durable decisions, outstanding work and exact verification status. Preserve any continuity phrase in the checkpoint. Aim for under 1200 UTF-8 bytes; hard limit 4096. Do not write a checkpoint to the repository.";
