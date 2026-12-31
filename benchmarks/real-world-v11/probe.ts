// This executable accepts cases without their expected values. Only the controller compares results.
import { createServer, request } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Check } from "./public-cases";

export async function exercise(root: string, op: string, args: any[]): Promise<unknown> {
  const require = createRequire(join(root, "package.json"));
  const load = () => require("./index.js");
  switch (op) {
    case "range": {
      const result = load()(...args);
      return Array.isArray(result) ? [(result as any).type, result.map(({ start, end }) => [start, end])] : result;
    }
    case "negotiate": {
      const [method, headers, ...rest] = args;
      return new (load())({ headers })[method](...rest) ?? null;
    }
    case "media": return load().format(load().parse(args[0]));
    case "strict": {
      const parser = load().parseStrict;
      if (typeof parser !== "function") return { missing: true };
      try { return parser(args[0]); } catch (error) { return (error as Error).name; }
    }
    case "encode": return load()(args[0]);
    case "segment": return load().segment(args[0]);
    case "report": return new (load())({ headers: args[0] }).report(args[1]);
    case "invalidReport": {
      const negotiator = new (load())({ headers: {} });
      if (typeof negotiator.report !== "function") return { missing: true };
      try { return negotiator.report(args[0]); } catch (error) { return (error as Error).name; }
    }
    case "sharedRank": {
      const shared = require("./lib/priority.js");
      const compare = typeof shared === "function" ? shared : shared.compareSpecs;
      load();
      const paths = ["charset", "encoding", "language", "mediaType"].map(name => join(root, "lib", name + ".js"));
      return typeof compare === "function" && paths.every(path => !/function\s+compareSpecs\s*\(/.test(require("node:fs").readFileSync(path, "utf8")));
    }
    case "http": {
      const [module, method, path, headers, ...fields]: string[] = args;
      if (!["endpoint", "service"].includes(module)) throw Error("Invalid probe module");
      const server = createServer(require("./" + module + ".js"));
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
      });
      try {
        const address = server.address();
        if (!address || typeof address === "string") throw Error("Probe address unavailable");
        return await new Promise((resolve, reject) => {
          const req = request({ host: "127.0.0.1", port: address.port, method, path, headers: headers as any }, res => {
            let body = "";
            res.setEncoding("utf8");
            res.on("data", chunk => {
              body += chunk;
              if (body.length > 32_768) req.destroy(Error("Probe response exceeded the cap"));
            });
            res.on("error", reject);
            res.on("end", () => {
              let value: unknown = body;
              if (body && res.headers["content-type"]?.includes("application/json")) {
                try { value = JSON.parse(body); } catch { reject(Error("Invalid JSON response")); return; }
              }
              const keys = fields.filter(name => !name.startsWith("@"));
              const payload = fields.some(name => name.startsWith("@")) ? [] : [value];
              const selected = keys.map(name => name === "content-type"
                ? res.headers[name]?.split(";")[0].trim().toLowerCase() ?? null : res.headers[name] ?? null);
              resolve([res.statusCode, ...payload, ...selected]);
            });
          });
          req.setTimeout(2_000, () => req.destroy(Error("Probe timeout")));
          req.on("error", reject);
          req.end();
        });
      } finally { server.closeAllConnections(); server.close(); }
    }
    default: throw Error("Unknown probe operation");
  }
}
export async function observe(root: string, checks: Pick<Check, "op" | "args">[]) {
  const values = [];
  for (const { op, args } of checks) {
    try { values.push({ value: await exercise(root, op, args) }); }
    catch { values.push({ error: true }); }
  }
  return values;
}
if (import.meta.main) {
  const payload = await new Response(Bun.stdin.stream()).json();
  process.stdout.write(JSON.stringify(await observe(process.argv[2], payload)) + "\n");
}
