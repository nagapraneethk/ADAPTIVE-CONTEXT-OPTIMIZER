import { VERSION, DATABASE_VERSION } from "./version";
import type { Store } from "./store";
import { defaultConfiguration, type Configuration } from "./configuration";
const escape=(text:string)=>text.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
export function setupSnippet(command:string,args:string[],cwd:string) {
  if(!command||!cwd||!args.length)throw new Error("Missing setup paths");
  return {config:{...defaultConfiguration()},toml:[
    "[mcp_servers.adaptive_context]",`command = ${JSON.stringify(command)}`,
    `args = ${JSON.stringify(args)}`,`cwd = ${JSON.stringify(cwd)}`
  ].join("\n"),instructions:"Review and copy the snippet into your trusted project configuration. Nothing is installed automatically."};
}
export function doctor(config:Configuration) {
  return {version:VERSION,databaseVersion:DATABASE_VERSION,runtime:Bun.version,
    configuredTools:config.tools,rawRetentionAllowed:config.allowRetention,networkRequired:false,
    note:"Configuration validated; no database opened, no credentials or files captured."};
}
export function dashboard(store:Store,config:Configuration) {
  const meta=store.diagnostics();
  const data={...doctor(config),...meta};
  const rows=Object.entries(data).map(([key,value])=>`<tr><th scope="row">${escape(key)}</th><td>${escape(typeof value==="object"?JSON.stringify(value):String(value))}</td></tr>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>ACO diagnostics</title><style>body{font:16px system-ui;max-width:760px;margin:48px auto;padding:0 20px;color:#243047}h1{font-size:28px}table{width:100%;border-collapse:collapse}td,th{padding:12px;border-bottom:1px solid #dbe2ea;text-align:left;overflow-wrap:anywhere}th{width:35%;font-weight:600}caption{text-align:left;margin-bottom:12px;color:#526174}</style></head><body><h1>Adaptive Context Optimizer</h1><p>Local aggregate diagnostics. No stored findings or raw evidence are included.</p><table><caption>Runtime and store status</caption>${rows}</table></body></html>`;
}
