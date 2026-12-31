// Native Codex limits retained tool output; do not alter billed telemetry.
export const outputTokenLimit = 4096;
export const conciseGuidance = "\nKeep context lean: use targeted symbol/file reads, avoid dumping entire repositories or repetitive logs, combine independent reads when appropriate, and keep exact error lines. Run all required validation; never suppress failed checks. If output is truncated, retrieve the relevant range explicitly.";
export const budgetConfig=(candidate:boolean)=>candidate?"tool_output_token_limit = "+outputTokenLimit+"\n":"";
