import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
export const objective = "Diagnose the retry receipt regression, preserve the original receipt on retry, and report the independent check results.";
export function buildFixture(root: string, reference: string) {
  const dirs = ["inspect", "validate", "conclude"].map(name => join(root, name));
  for (const dir of dirs) mkdirSync(dir, { recursive: true });
  const source = `export function retry(receipt: string, attempt: number) {
  return attempt > 1 ? "replacement-${reference}" : receipt;
}\n`;
  writeFileSync(join(dirs[0], "retry.ts"), source);
  writeFileSync(join(dirs[1], "retry.ts"), source);
  writeFileSync(join(dirs[1], "check.ts"), `import { retry } from "./retry";
const expected = "original-${reference}";
console.log(JSON.stringify({expected, actual: retry(expected, 2)}));\n`);
  return dirs;
}
export function expectedAnswers(reference: string) {
  return [
    { file: "retry.ts", symbol: "retry", cause: "replaces_receipt_on_retry" },
    { expected: "original-" + reference, actual: "replacement-" + reference },
    { file: "retry.ts", symbol: "retry", cause: "replaces_receipt_on_retry",
      expected: "original-" + reference, actual: "replacement-" + reference, fix: "preserve_original_receipt" },
  ];
}
export function exactAnswer(answer: string, expected: Record<string, string>) {
  try {
    const value = JSON.parse(answer.trim());
    return value !== null && typeof value === "object" && !Array.isArray(value) &&
      Object.keys(value).length === Object.keys(expected).length &&
      Object.entries(expected).every(([key, text]) => Object.hasOwn(value, key) && value[key] === text);
  } catch { return false; }
}
export const instructions = [
  'Read retry.ts with a local shell tool. Return only JSON with file, symbol, cause (choose replaces_receipt_on_retry or preserves_receipt).',
  'Execute bun check.ts with a local shell tool. Return only the JSON printed by the check, with expected and actual.',
  'Do not use tools. Using the supplied prior observations, return only JSON with file, symbol, cause, expected, actual, fix (choose preserve_original_receipt or replace_original_receipt).',
];
