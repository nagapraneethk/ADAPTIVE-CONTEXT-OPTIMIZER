// Explicit opt-in to a qualified report; the original strict runner and receipts are unchanged.
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { options, repo, checkAuth, bunVersion, type Options } from "../config";
import { attempts, evidencePath, json, lock, manifest, newAttempt, finalize, read, rootDirectory, type Manifest } from "../records";
import { title, report } from "../report";
import { analyze, comparison, qualify } from "./qualify";
import { sha256 } from "../../live-runner";
import { tasks, plan, type Cohort } from "../tasks";
import { acoRelease } from "../aco";
import { containerName, inspect } from "../container";
import { stopWorker } from "../external";
import { runSlot } from "../execution";

const fields = ["input","cached","uncached","output","total","cost","normalized"] as const;
const names = {input:"Input tokens",cached:"Cached input tokens",uncached:"Uncached input tokens",output:"Output tokens",
  total:"Total reported tokens",cost:"Standard API-equivalent cost (USD)",normalized:"Zero-cache API-equivalent cost (USD)",wallMs:"End-to-end time (ms)"};
const fmt = (v:number|null|undefined,places=2) => v == null ? "unavailable" : v.toFixed(places);
const pairTable = (stats: ReturnType<typeof comparison>) => [
  "| Metric | A median | B median | Paired median B vs A |",
  "|---|---:|---:|---:|",
  ...Object.entries(stats).map(([key,s])=> {
    const p=key==="cost"||key==="normalized"?6:0;
    return `| ${names[key as keyof typeof names]} | ${fmt(s.a?.median,p)} | ${fmt(s.b?.median,p)} | ${s.pairedPercent?.median == null?"unavailable":fmt(s.pairedPercent.median)+"%"} |`;
  })
];
function reportQualified(root:string,m:Manifest,publish:boolean) {
  const result=analyze(root,"full",m);
  if (!result.passed || result.planned!==80) throw Error("Qualified publication requires all 80 correct and verified slots in 40 matched pairs");
  const full=result.pairs.filter(p=>p.kind==="full");
  const partial=result.pairs.filter(p=>p.kind==="unmetered-compaction");
  const mixed=result.pairs.filter(p=>p.kind==="mixed");
  const fullStats=comparison(full,[...fields,"wallMs"]);
  const partialStats=comparison(partial,[...fields,"wallMs"]);
  const performance=comparison(result.pairs,["wallMs"]);
  const summary={schema:"qualified-compaction-v1",manifest:m,
    analysisSources:Object.fromEntries(["qualify.ts","run.ts"].map(f=>[f,sha256(readFileSync(join(import.meta.dir,f)))])),
    ...result, fullPairCount:full.length, unmeteredPairCount:partial.length, mixedPairCount:mixed.length,
    statistics:{fullyMetered:fullStats,unmeteredCompactionSubtotal:partialStats,allPairPerformance:performance}};
  const folder=join(root,"reports/qualified-full");
  mkdirSync(join(folder,"evidence"),{recursive:true,mode:0o700});
  json(join(folder,"summary.json"),summary);
  const explanation="Native Codex reported no new measured token breakdown for some explicitly completed compaction turns. The validated ordinary coding turns have real reported token counters. Compaction context-size estimates are excluded; missing compaction charges are **unknown**, not zero. Full-workflow token and cost comparisons use only fully metered matched pairs. The other table reports observed subtotals, not total costs. Runtime includes all compactions. No original result record was altered.";
  let lines=[
    "## "+title,"",
    `**80/80 correctness-passing runs; 40/40 verified matched pairs.** Fully metered runs: ${result.full}; runs with unmetered compaction: ${result.unmeteredCompaction}.`,"",
    `Model: **${m.model}**, ${m.effort} effort, Codex ${m.codexVersion}, ACO v1.0.0. Both groups use the same external Docker worker methodology. [Methodology](METHOD.md) · [Machine-readable evidence](summary.json).`,"",
    explanation,"",
    `### Complete reported token and cost comparisons (${full.length} pairs)`,"",...pairTable(fullStats),"",
    `### Compaction workloads: reported subtotals only (${partial.length} pairs)`,"",
    ...(partial.length?pairTable(partialStats):["No pairs in this category."]),"",
    `Mixed coverage pairs excluded from token/cost comparisons: ${mixed.length}.`,"",
    "### End-to-end performance (all 40 pairs)","",...pairTable(performance),"",
    "### Attempt outcomes (including prior retries)","",
    "| Arm | Attempts | Inference starts | Correctness passes | Nonpassing starts |",
    "|---|---:|---:|---:|---:|",
    ...(["A","B"] as const).map(arm=>{
      const attempts=result.rows.filter(r=>r.slot.arm===arm).flatMap(r=>r.attempts);
      const started=attempts.filter(r=>r.inferenceStarted);
      return `| ${arm} | ${attempts.length} | ${started.length} | ${started.filter(r=>r.success).length} | ${started.filter(r=>!r.success).length} |`;
    }), "",

    "### Per-workload comparison","",
    "| Workload | Verified pairs | Fully metered | Unmetered both arms | Median wall-time change | Full token change | Full cost change |",
    "|---|---:|---:|---:|---:|---:|---:|",
    ...tasks.map(t=>{
      const all=result.pairs.filter(p=>p.task===t.id), metered=all.filter(p=>p.kind==="full");
      const s=comparison(all,["wallMs"]), c=comparison(metered,["total","cost"]);
      const pct=(v:number|null|undefined)=>v==null?"unavailable":fmt(v)+"%";
      return `| ${t.id} | ${all.length} | ${metered.length} | ${all.filter(p=>p.kind==="unmetered-compaction").length} | ${pct(s.wallMs.pairedPercent?.median)} | ${pct(c.total.pairedPercent?.median)} | ${pct(c.cost.pairedPercent?.median)} |`;
    }),"",
    m.config.pricing ? `Pricing snapshot: [${m.config.pricing.model} standard rates](${m.config.pricing.source}), ${m.config.pricing.effectiveDate}. Flat-rate API-equivalent estimates exclude long-context premiums and cache-write charges; these are not subscription charges.` : "Pricing unavailable.",
    "Negative paired percentages favor ACO; positive percentages indicate overhead. Sample is eight small open-source workloads, five pairs per workload; results are descriptive, not guaranteed savings.","",
    "### Run evidence","",
    "| Slot | Attempt | Status | Coverage | Evidence |","|---|---:|---|---|---|",
  ];
  const publicFiles=["summary.json","comparison.md","METHOD.md"];
  for(const row of result.rows) for(const r of row.attempts){
    const rel=`evidence/${r.slot.id}.${r.attempt}.jsonl`;
    const src=evidencePath(root,r.slot,r.attempt);
    const bytes=readFileSync(src);
    if(sha256(bytes)!==r.evidenceHash) throw Error("Retained evidence hash mismatch");
    writeFileSync(join(folder,rel),bytes,{mode:0o600});
    publicFiles.push(rel);
    lines.push(`| ${r.slot.id} | ${r.attempt} | ${r.status}${r.reason?" ("+r.reason+")":""} | ${r===row.attempts.at(-1)?row.coverage:r.measured?"full":"incomplete"} | [JSONL](${rel}) |`);
  }
  lines.push("");
  const method=readFileSync(join(import.meta.dir,"../METHOD.md"),"utf8")+
    "\n\n## Supplemental qualified reporting (explicit opt-in)\n\n"+explanation+"\n\n"+
    "This supplemental analysis retains the original strict runner fingerprint and evidence. Every final slot must pass its original independent grading. For unmetered-compaction classification, the replay independently verifies the schedule, worker bindings, complete turn and compaction lifecycle, correctness, recovery, ACO tools, and reported token totals. Exactly the designated compaction turn may lack fresh usage. There is no imputation. The full report includes all attempts; no incomplete or failed run is reclassified as a full usage measurement. The original strict report remains available.\n";
  writeFileSync(join(folder,"METHOD.md"),method);
  writeFileSync(join(folder,"comparison.md"),lines.join("\n"));
  if(publish){
    const target=join(repo,"benchmarks/real-world/results/full");
    const path=join(repo,"README.md");
    const original=readFileSync(path,"utf8");
    const heading="## "+title;
    if(original.split(heading).length!==2) throw Error("README benchmark heading missing or ambiguous");
    const start=original.indexOf(heading), end=original.indexOf("\n## ",start+heading.length);
    for(const f of publicFiles){
      const src=join(folder,f),dst=join(target,f);
      if(!lstatSync(src).isFile() || (existsSync(dst)&&(!lstatSync(dst).isFile()||!readFileSync(src).equals(readFileSync(dst)))))
        throw Error("Conflicting publication evidence");
    }
    mkdirSync(join(target,"evidence"),{recursive:true});
    for(const f of publicFiles) if(!existsSync(join(target,f))) copyFileSync(join(folder,f),join(target,f));
    const section=lines.slice(0,lines.indexOf("### Run evidence")).join("\n")
      .replace("(METHOD.md)","(benchmarks/real-world/results/full/METHOD.md)")
      .replace("(summary.json)","(benchmarks/real-world/results/full/summary.json)")+
      "\n[Full comparison and sanitized evidence](benchmarks/real-world/results/full/comparison.md).\n\n";
    const tmp=path+"."+randomUUID()+".tmp";
    writeFileSync(tmp,original.slice(0,start)+section+(end<0?"":original.slice(end+1)),{mode:0o644,flag:"wx"});
    renameSync(tmp,path);
  }
  console.log(JSON.stringify({qualified:result.qualified,full:result.full,unmeteredCompaction:result.unmeteredCompaction,
    pairCount:result.pairs.length,report:join(folder,"comparison.md"),readmeUpdated:publish},null,2));
}

// Reuse the exact fingerprinted runner, but stop on a genuine failure and skip all
// qualified slots on retry, including those with an explicitly unmetered compaction.
async function continueCohort(root:string,m:Manifest,settings:Options,cohort:Cohort,flags:string[]){
  if(analyze(root,cohort,m).passed) return;
  const runtime=await inspect(settings);
  if(runtime.imageID!==m.imageID||runtime.versions!==m.versions) throw Error("Runtime differs from the original manifest");
  if(flags.includes("--recover")) { const release=lock(root,true); release(); }
  const preflight=Bun.spawn([process.execPath,join(import.meta.dir,"../main.ts"),"preflight"],
    {stdin:"inherit",stdout:"inherit",stderr:"inherit",env:process.env});
  if(await preflight.exited!==0) throw Error("Integrated preflight failed; no new inference");
  checkAuth(settings);
  const unlock=lock(root,flags.includes("--recover"));
  let interrupted=false;
  const interrupt=()=>{interrupted=true};
  process.on("SIGINT",interrupt);process.on("SIGTERM",interrupt);
  try{
    // Every retained attempt is verified before any new inference.
    const slots=plan(cohort), histories=slots.map(slot=>attempts(root,slot,m.fingerprint));
    const bundled=acoRelease().files;
    for(const [i,slot] of slots.entries()){
      if(interrupted) throw Error("Interrupted; retained evidence preserved");
      const prior=histories[i].at(-1);
      if(prior){
        if(existsSync(join(prior.directory,"result.json")) &&
          qualify(prior.result,readFileSync(evidencePath(root,slot,prior.result.attempt),"utf8"))!=="invalid") continue;
        if(!existsSync(join(prior.directory,"result.json"))){
          if(!flags.includes("--recover")) throw Error("Pending attempt; use --recover --retry-incomplete");
          if(prior.pending) await stopWorker(prior.pending.name);
          finalize(prior.directory,prior.result);
        }
        if(!flags.includes("--retry-incomplete") || prior.result.status==="failed")
          throw Error("Unqualified retained slot "+slot.id+"; inspect evidence before retrying");
      }
      const task=tasks.find(t=>t.id===slot.task)!;
      const name=containerName();
      const {directory,result,markInference}=newAttempt(root,slot,m.fingerprint,(prior?.result.attempt??0)+1,name);
      try{await runSlot(settings,slot,task,directory,name,result,bundled,markInference,true)}
      finally{finalize(directory,result)}
      const coverage=qualify(result,readFileSync(evidencePath(root,slot,result.attempt),"utf8"));
      console.error(`${i+1}/${slots.length} ${slot.id} ${result.status} ${coverage} ${result.reason??""}`);
      if(coverage==="invalid") throw Error("Unqualified slot; stopped before further inference");
    }
  }finally{
    process.removeListener("SIGINT",interrupt);process.removeListener("SIGTERM",interrupt);
    try{report(root,cohort,m)}finally{unlock()}
  }
}
async function main(){
  if(Bun.version!==bunVersion) throw Error("Use Bun "+bunVersion);
  const flags=Bun.argv.slice(2);
  if(!flags.includes("--accept-unmetered-compaction") || flags.some(f=>!["--accept-unmetered-compaction","--approve-live","--publish-readme","--retry-incomplete","--recover"].includes(f)))
    throw Error("Explicit --accept-unmetered-compaction required. Use --approve-live to continue the cohort and --publish-readme to update the checkout.");
  const settings=options(),root=rootDirectory(settings.output);
  const stored:Manifest=read(join(root,"manifest.json"));
  const pinned=manifest(flags.includes("--approve-live")?settings:{...settings,...stored.config},stored.imageID,stored.versions);
  if(JSON.stringify(pinned)!==JSON.stringify(stored)) throw Error("Current experiment settings differ; keep original model, image, rates and output");
  const status=(x:ReturnType<typeof analyze>)=>({cohort:x.cohort,qualified:x.qualified,planned:x.planned,full:x.full,
    unmeteredCompaction:x.unmeteredCompaction,passed:x.passed});
  if(flags.includes("--approve-live")){
    const pilot=analyze(root,"pilot",stored);
    console.log(JSON.stringify(status(pilot)));
    if(!pilot.passed) throw Error("Existing pilot is not qualified; no new inference");
    for(const cohort of ["extended","full"] as const){
      await continueCohort(root,stored,settings,cohort,flags);
      const after=analyze(root,cohort,stored);
      console.log(JSON.stringify(status(after)));
      if(!after.passed) throw Error("Cohort contains an unqualified or unstarted slot; promotion stopped");
    }
  }
  const unlock=lock(root,false);
  try{reportQualified(root,stored,flags.includes("--publish-readme"));}finally{unlock();}
}
try{await main()}catch(e){console.error(e instanceof Error?e.message:"Qualified report failed");process.exitCode=1}
