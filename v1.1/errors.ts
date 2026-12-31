export type ErrorCode = "INVALID_INPUT" | "CONFLICT" | "NOT_FOUND" | "INCOMPATIBLE_DATABASE" | "INTERNAL";
export class OptimizerError extends Error {
  constructor(readonly code: ErrorCode, message: string) { super(message); this.name = "OptimizerError"; }
}
export function publicError(error: unknown) {
  if (error instanceof OptimizerError) return { code: error.code, message: error.message };
  return { code: "INTERNAL" as const, message: "Operation failed. Inspect local state using the CLI." };
}
