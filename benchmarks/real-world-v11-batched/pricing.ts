import { summarize } from "../metrics";
import type { Pricing } from "./config";
import type { Tokens } from "./usage";

// Reuse the release benchmark's cache-aware formula for both pricing views.
export function cost(tokens: Tokens, pricing: Pricing | null) {
  if (!pricing) return { observed: null, normalized: null };
  const view = (cachedTokens: number) => summarize([{ strategy: "run", elapsedMs: 0, measured: true,
    complete: true, passed: true, inputTokens: tokens.input, cachedTokens, outputTokens: tokens.output }],
  pricing.rates)[0].estimatedCostUSD?.mean ?? null;
  return { observed: view(tokens.cached), normalized: view(0) };
}
