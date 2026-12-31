import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { sha256 } from "../live-runner";
import type { Task } from "./tasks";

type Snapshot = {
  source: string; commit: string; tree: string; version: string; license: string;
  runtimeDependencies: Record<string, string>; modes: Record<string, string>; files: Record<string, string>;
};
const pinned: Record<string, [string, string]> = {
  "range-parser": ["jshttp", "0f56ff8d4b579599f9f225f0a19f4ef1628c585f"],
  "negotiator": ["jshttp", "f808e27873670e11022220cbcb61a3eb2810dc01"],
  "content-type": ["jshttp", "6115a4064e4dfd9845241c3f89c233ee2423deeb"],
  "encodeurl": ["pillarjs", "5f2205efe622fc7972c4e45ed7cbe7f8d652c299"],
};
const trees: Record<string, string> = {
  "range-parser": "df26759062f4b4437ceb51ccba063f0d9b5613d9",
  "negotiator": "78230a1b367540872a2788408ed6984239eb5778",
  "content-type": "35b942bf3305977a7d015ac72807e84015d07381",
  "encodeurl": "3111a70b0a692664aded9c0037268425d756a727",
};
type Entry = string | Map<string, Entry>;
function objectHash(type: string, bytes: Buffer) {
  return createHash("sha1").update(`${type} ${bytes.length}\0`).update(bytes).digest();
}
export function snapshot(name: string): Snapshot {
  if (!Object.hasOwn(pinned, name)) throw new Error("Unknown source snapshot");
  const [org, commit] = pinned[name];
  const data: Snapshot = JSON.parse(readFileSync(join(import.meta.dir, "fixtures", name + ".json"), "utf8"));
  const root = new Map<string, Entry>();
  for (const path of Object.keys(data.files)) {
    const parts = path.split("/");
    if (!parts.every(part => /^[a-zA-Z0-9._-]+$/.test(part) && ![".", "..", ".git"].includes(part))) throw new Error("Unsafe snapshot path");
    let node = root;
    for (const dir of parts.slice(0, -1)) {
      if (!node.has(dir)) node.set(dir, new Map());
      const next = node.get(dir);
      if (!(next instanceof Map)) throw new Error("Invalid source tree");
      node = next;
    }
    node.set(parts.at(-1)!, path);
  }
  function treeHash(tree: Map<string, Entry>): Buffer {
    const rows = [...tree].map(([name, entry]) => ({ name, entry, key: name + (entry instanceof Map ? "/" : "") }));
    rows.sort((a, b) => Buffer.compare(Buffer.from(a.key), Buffer.from(b.key)));
    return objectHash("tree", Buffer.concat(rows.flatMap(({ name, entry }) => {
      if (entry instanceof Map) return [Buffer.from(`40000 ${name}\0`), treeHash(entry)];
      const mode = data.modes[entry];
      if (mode !== "100644" && mode !== "100755") throw new Error("Unsupported source file mode");
      return [Buffer.from(`${mode} ${name}\0`), objectHash("blob", Buffer.from(data.files[entry]))];
    })));
  }
  const pkg = JSON.parse(data.files["package.json"]);
  if (data.commit !== commit || data.source !== `https://github.com/${org}/${name}` ||
      data.tree !== trees[name] || treeHash(root).toString("hex") !== data.tree ||
      data.license !== "MIT" || pkg.license !== data.license || !data.files.LICENSE ||
      pkg.version !== data.version || Object.keys(pkg.dependencies ?? {}).length ||
      Object.keys(data.runtimeDependencies).length) throw new Error("Source provenance mismatch");
  return data;
}

export function materialize(root: string, files: Record<string, string>, modes: Record<string, string> = {}) {
  mkdirSync(root, { mode: 0o700 });
  for (const [path, text] of Object.entries(files)) {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text, { flag: "wx", mode: modes[path] === "100755" ? 0o755 : 0o644 });
  }
}

export type Tree = Record<string, string>;
export function inventory(root: string): Tree {
  const files: Tree = Object.create(null);
  if (!lstatSync(root).isDirectory()) throw new Error("Invalid worktree root");
  let count = 0;
  let bytes = 0;
  const visit = (directory: string, prefix: string) => {
    for (const item of readdirSync(directory)) {
      if (++count > 500 || !/^[a-zA-Z0-9._-]+$/.test(item)) throw new Error("Unexpected worktree entry");
      const path = join(directory, item);
      const relative = prefix + item;
      const info = lstatSync(path);
      if (info.isDirectory()) {
        files[relative + "/"] = "directory";
        visit(path, relative + "/");
      } else {
        bytes += info.size;
        if (!info.isFile() || info.nlink !== 1 || bytes > 8_000_000) throw new Error("Unsafe worktree entry");
        files[relative] = (info.mode & 0o111 ? "x:" : "-:") + sha256(readFileSync(path));
      }
    }
  };
  visit(root, "");
  return Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b, "en")));
}

export function sourceChanges(before: Tree, after: Tree, task: Task) {
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter(path => before[path] !== after[path]);
  const allowed = new Set(task.edit);
  const unexpected = changed.filter(path => !allowed.has(path) &&
    !(path.endsWith("/") && !before[path] && after[path] === "directory" && task.edit.some(edit => edit.startsWith(path))));
  const missing = task.edit.filter(path => !after[path] || after[path].startsWith("x:"));
  return { changed, unexpected, missing, valid: changed.length > 0 && !unexpected.length && !missing.length };
}
