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

export const releasedV02Source = {
  "store.ts":"87515b3a34367f7dd2c59c841152b76f2eca8c4ec201cce78010ee5f08df0509",
  "errors.ts":"46c299bfd33ca784bb23a42909ee2746894dd612515914fcff8734e251c7e604",
  "version.ts":"df5b0575fc960acc1238558540c6581e9402aa07283421b54c439a563ae9f5ea",
  "benchmark.ts":"b3f7bf5c032402583672bcd34522e47db19c742cbe74f6e76b904de79472bfa8",
  "cli.ts":"8e4dc32b3fe4219ee9a20c2a7cd31faf0b1d6b24503d93ea3763d0e87b3ee068",
  "codex.ts":"7b4189fdcde70cd7fb5edc8feccaa476ac8b673d7cf44ab5fd65790f28060109",
  "validation.ts":"0402db0210fbd256469eaa1c26acbb8c002c35fdc3b5abede91852a81dd2b98a",
};
export function verifyV02(path: string) {
  const root=resolve(path);
  for(const [file,hash] of Object.entries(releasedV02Source)) {
    if(sha256(readFileSync(join(root,file)))!==hash) throw new Error("Baseline source does not match released v0.2.0: "+file);
  }
  return root;
}
