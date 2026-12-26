import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { sha256 } from "./live-runner";

// These hashes are from the archived public commit, whose ZIP checksum and embedded commit were independently checked.
export const frozenSource = {
  "benchmark.ts": "b3f7bf5c032402583672bcd34522e47db19c742cbe74f6e76b904de79472bfa8",
  "store.ts": "b32f4af60aee692a71b603c4360429a24842ae0e34f394d6a65bf30f7ef1bc6e",
};
export function verifyBaseline(path: string) {
  const root = resolve(path);
  for (const [file, hash] of Object.entries(frozenSource)) {
    if (sha256(readFileSync(join(root, file))) !== hash) throw new Error("Baseline source does not match frozen v0.1.0");
  }
  return root;
}
