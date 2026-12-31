import { Store, bytes } from "./store";
import { compactPacket } from "./adaptive";
import { retrievalWorthwhile } from "./policy";
import { OptimizerError } from "./errors";

export type Note = { text: string; source: string; files?: string[]; critical?: boolean };
export type MemoryRequest = { task: string; action: "save" | "recall"; notes?: Note[]; objective?: string;
  next?: string; requirements?: string[]; query?: string; maxBytes?: number; rereadBytes?: number; boundary?: boolean };
const invalid = () => { throw new OptimizerError("INVALID_INPUT", "Invalid memory request"); };
const bounded = (x: unknown, n:number) => typeof x === "string" && Buffer.byteLength(x) <= n;
export function memory(store: Store, args: MemoryRequest) {
  if (!/^[\w.-]{1,96}$/.test(args.task) || !["save","recall"].includes(args.action)) return invalid();
  if (args.action === "save") {
    if (!Array.isArray(args.notes) || args.notes.length > 8 || !args.notes.length ||
        !bounded(args.next ?? "", 800) || !bounded(args.objective ?? "", 4000) ||
        (args.requirements !== undefined && (!Array.isArray(args.requirements) || args.requirements.length > 64 || args.requirements.some(r => !bounded(r, 500) || !r.trim()))) ||
        args.query !== undefined || args.maxBytes !== undefined || args.rereadBytes !== undefined || args.boundary !== undefined) return invalid();
    const unique = new Map<string, Note>();
    for (const n of args.notes) {
      if (!n || !bounded(n.text,2000) || !n.text.trim() || !bounded(n.source,500) || !n.source.trim() ||
          (n.critical !== undefined && typeof n.critical !== "boolean") ||
          (n.files !== undefined && (!Array.isArray(n.files) || n.files.length > 8))) return invalid();
      const note = { ...n, text:n.text.trim(), source:n.source.trim(), files:[...new Set(n.files ?? [])].sort() };
      unique.set(JSON.stringify(note),note);
    }
    // A single SQLite transaction; neither partial findings nor a checkpoint survive a failure.
    return store.atomic(() => {
      const current=store.resume(args.task);
      const objective=current.state?.objective ?? args.objective;
      if (!objective || (args.objective && args.objective !== objective)) return invalid();
      const requirements = args.requirements === undefined ? current.state?.requirements ?? [] : [...new Set(args.requirements)];
      const deferred = args.requirements === undefined && (!current.state || current.requirementsPending === true);
      if (current.state && !current.requirementsPending &&
          JSON.stringify(requirements) !== JSON.stringify(current.state.requirements)) return invalid();
      let saved=0;
      for (const n of unique.values()) {
        const r=store.remember({task:args.task,step:current.latestRevision+1,category:n.critical?"critical":"working",
          finding:n.text,source:n.source,files:n.files,importance:n.critical?10:5,verification:"observed"});
        if (!r.duplicate) saved++;
      }
      const next=args.next ?? current.state?.next ?? "Resume from current sources.";
      const state=current.state ?? {objective,requirements:[],phase:"handoff",active:"",completed:[],pending:[],modified:[],validation:[],next};
      const finalizing = current.requirementsPending === true && !deferred;
      const revision = saved || next!==state.next || !current.state || finalizing
        ? store.checkpointFromMemory(args.task,{...state,requirements,next},current.latestRevision,deferred).revision : current.latestRevision;
      return {saved,duplicates:args.notes!.length-saved,revision};
    });
  }
  if (args.notes!==undefined || args.objective!==undefined || args.requirements!==undefined || args.next!==undefined || !bounded(args.query ?? "",1000)) return invalid();
  const limit=args.maxBytes??2400, reread=args.rereadBytes??0;
  if (!Number.isSafeInteger(limit)||limit<0||limit>6000||!Number.isSafeInteger(reread)||reread<0||reread>10000000 ||
      (args.boundary!==undefined&&typeof args.boundary!=="boolean")) return invalid();
  const packet=compactPacket(store.retrieve(args.task,args.query??"",limit));
  // Never silently swallow protected overflow or corruption. Normal fallback is current sources.
  if (packet.status!=="ok") return packet;
  if (!packet.corrupt?.length && !packet.checkpoint?.corrupt?.length && !retrievalWorthwhile(bytes(packet),reread,args.boundary===true)) return {status:"skip",reason:"native-context-cheaper"};
  return packet;
}
