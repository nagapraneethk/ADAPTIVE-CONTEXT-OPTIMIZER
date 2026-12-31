export type Tokens = { input: number; cached: number; output: number; total: number };
export const zero: Tokens = { input: 0, cached: 0, output: 0, total: 0 };
export function tokens(value: any): Tokens | null {
  const result = { input: value?.inputTokens, cached: value?.cachedInputTokens,
    output: value?.outputTokens, total: value?.totalTokens };
  if (!Object.values(result).every(n => Number.isSafeInteger(n) && n >= 0) ||
    result.cached > result.input || result.total !== result.input + result.output) return null;
  return result;
}
const keys = ["input", "cached", "output", "total"] as const;

// Codex replaces last_token_usage with a local context estimate during history
// recomputation. Its total is a context-size estimate, not provider spending;
// every breakdown field is zero. Only the exact shape is recognized.
export function contextEstimate(value: any): number | null {
  if (!Number.isSafeInteger(value?.totalTokens) || value.totalTokens <= 0 ||
    !["inputTokens", "cachedInputTokens", "cacheWriteInputTokens", "outputTokens", "reasoningOutputTokens"]
      .every(key => value[key] === 0)) return null;
  return value.totalTokens;
}

export class Usage {
  observed = { ...zero };
  malformed = false;
  missing = new Set<string>();
  #updates = new Map<string, Tokens>();
  #completed = new Set<string>();

  accept(turn: string, value: any) {
    const total = tokens(value?.total);
    const last = tokens(value?.last);
    // This notification is not a usage update. It cannot establish freshness or
    // change cumulative counts, and malformed/missing breakdowns still fail closed.
    if (typeof turn === "string" && turn && total && !last &&
      contextEstimate(value?.last) !== null && keys.every(key => total[key] === this.observed[key])) return;
    if (typeof turn !== "string" || !turn || !total || !last ||
      keys.some(key => total[key] < this.observed[key] || last[key] > total[key]) ||
      total.cached - this.observed.cached > total.input - this.observed.input) {
      this.malformed = true;
      return;
    }
    const previous = this.#updates.get(turn);
    if (this.#completed.has(turn) && (!previous || keys.some(key => total[key] !== previous[key]))) this.malformed = true;
    if (total.total > this.observed.total) this.#updates.set(turn, total);
    this.observed = total;
  }

  complete(turn: string) {
    if (this.#completed.has(turn)) this.malformed = true;
    this.#completed.add(turn);
    if (!this.#updates.has(turn)) this.missing.add(turn);
  }

  result(expected: number) {
    const valid = expected > 0 && this.#completed.size === expected && !this.malformed &&
      !this.missing.size && this.observed.total > 0 &&
      [...this.#updates.keys()].every(turn => this.#completed.has(turn));
    return { valid, observed: this.observed.total > 0 ? this.observed : null,
      missingTurns: this.missing.size, completedTurns: this.#completed.size, malformed: this.malformed };
  }
}
