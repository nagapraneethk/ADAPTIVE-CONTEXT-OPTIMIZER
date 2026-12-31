// Minimal, private Streamable HTTP transport for the *unmodified* released stdio MCP server.
// The controller needs HTTP because native Codex refuses local stdio MCP when include_local=false.
// The coding worker never sees this endpoint, token, database, or host environment.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { join } from "node:path";
import type { Paths } from "./config";
import { toolsFor } from "./trace";

export function allowedMcpRequest(value: any,arm="B") {
  return value && !Array.isArray(value) && value.jsonrpc === "2.0" &&
    (["initialize", "ping", "tools/list"].includes(value.method) && ["number", "string"].includes(typeof value.id) ||
      value.method === "notifications/initialized" && !Object.hasOwn(value, "id") ||
      value.method === "tools/call" && ["number", "string"].includes(typeof value.id) && toolsFor(arm).includes(value.params?.name));
}
export function createMcpTransport(paths: Paths,arm="B") {
  const child = Bun.spawn([paths.bun, join(paths.bundle, "cli.ts"), "mcp"], {
    cwd: paths.work,
    env: { PATH: process.env.PATH, HOME: paths.home, LANG: "C.UTF-8",
      CONTEXT_OPTIMIZER_ROOT: paths.work, CONTEXT_OPTIMIZER_DB: join(paths.state, "optimizer.sqlite") },
    stdin: "pipe", stdout: "pipe", stderr: "ignore",
  });
  const lines = createInterface({ input: Readable.fromWeb(child.stdout as any), crlfDelay: Infinity });
  const stream = lines[Symbol.asyncIterator]();
  let queue: Promise<unknown> = Promise.resolve();
  let closed = false;
  function dispatch(value: any): Promise<any> {
    if (!allowedMcpRequest(value,arm) || closed) return Promise.reject(Error("MCP request refused"));
    const next = queue.then(async () => {
      if (closed) throw Error("MCP transport closed");
      child.stdin.write(JSON.stringify(value) + "\n");
      child.stdin.flush();
      if (!Object.hasOwn(value, "id")) return null;
      let timer: ReturnType<typeof setTimeout>;
      try {
        const line = await Promise.race([stream.next(), new Promise<never>((_, reject) => {
          timer = setTimeout(() => { child.kill("SIGKILL"); reject(Error("MCP transport timeout")); }, 10000);
        })]);
        if (line.done || Buffer.byteLength(line.value) > 1_000_000) throw Error("Invalid MCP response");
        const reply = JSON.parse(line.value);
        if (reply.jsonrpc !== "2.0" || reply.id !== value.id) throw Error("MCP response mismatch");
        return reply;
      } finally { clearTimeout(timer!); }
    });
    queue = next.catch(() => { closed = true; child.kill("SIGKILL"); });
    return next;
  }
  async function close() {
    closed = true; child.kill("SIGKILL"); lines.close(); await child.exited;
  }
  return { dispatch, close };
}
export function startBridge(paths: Paths,arm="B") {
  const token = randomBytes(32).toString("hex");
  const transport = createMcpTransport(paths,arm);
  let server: ReturnType<typeof Bun.serve>;
  try {
    server = Bun.serve({ hostname: "127.0.0.1", port: 0, maxRequestBodySize: 300_000,
      async fetch(request) {
        const auth = Buffer.from(request.headers.get("authorization") ?? "");
        const expected = Buffer.from("Bearer " + token);
        if (auth.length !== expected.length || !timingSafeEqual(auth, expected)) return new Response(null, { status: 401 });
        const url = new URL(request.url);
        if (url.hostname !== "127.0.0.1" || url.pathname !== "/mcp" || request.headers.has("origin"))
          return new Response(null, { status: 403 });
        if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
        try {
          const body = await request.text();
          if (Buffer.byteLength(body) > 300_000) return new Response(null, { status: 413 });
          const value = JSON.parse(body);
          if (!allowedMcpRequest(value,arm)) return new Response(null, { status: 400 });
          const reply = await transport.dispatch(value);
          return reply === null ? new Response(null, { status: 202 }) : Response.json(reply);
        } catch { return new Response(null, { status: 502 }); }
      }
    });
  } catch { void transport.close(); throw Error("isolation:mcp-bridge-bind"); }
  return { url: "http://127.0.0.1:" + server.port + "/mcp", token,
    close: async () => { server.stop(true); await transport.close(); } };
}
