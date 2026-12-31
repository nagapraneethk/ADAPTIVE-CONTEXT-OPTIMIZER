import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { repo, release } from "./config";
import { sha256 } from "../live-runner";

export const skillPath = ".agents/skills/adaptive-context-optimizer/SKILL.md";
function git(...args: string[]) {
  const result = Bun.spawnSync(["git", ...args], { cwd: repo,
    env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" } });
  if (result.exitCode !== 0) throw Error("Failed to read the pinned ACO release from Git");
  return result.stdout;
}
export function acoRelease() {
  if (git("rev-parse", release + "^{commit}").toString().trim() !== release) throw Error("ACO release commit mismatch");
  const paths = git("ls-tree", "--name-only", "-z", release).toString().split("\0").filter(path => path.endsWith(".ts"));
  paths.push(skillPath);
  const files: Record<string, Buffer> = {};
  const digest: Record<string, string> = {};
  for (const path of paths.sort()) {
    const original = git("show", release + ":" + path);
    if (!original.equals(readFileSync(join(repo, path)))) throw Error("ACO release file modified: " + path);
    files[path] = original;
    digest[path] = sha256(original);
  }
  return { files, digest };
}

export function candidateRelease() {
  const names=["adaptive.ts","backup.ts","bootstrap.ts","cli.ts","codex.ts","configuration.ts","diagnostics.ts","errors.ts","index.ts","memory.ts","policy.ts","store.ts","validation.ts","version.ts",skillPath];
  const files:Record<string,Buffer>={},digest:Record<string,string>={};
  for(const name of names.sort()){const data=readFileSync(join(repo,"v1.2",name));files[name]=data;digest[name]=sha256(data);}
  return {files,digest};
}
export function installAco(files: Record<string, Buffer>, bundle: string, home: string) {
  mkdirSync(bundle, { mode: 0o700 });
  for (const [path, content] of Object.entries(files)) {
    if (path.endsWith("SKILL.md")) {
      const skill = join(home, ".agents", "skills", "adaptive-context-optimizer");
      mkdirSync(skill, { recursive: true });
      writeFileSync(join(skill, "SKILL.md"), content, { flag: "wx" });
    } else writeFileSync(join(bundle, path), content, { flag: "wx" });
  }
}
