---
name: adaptive-context-optimizer
description: Optional bounded memory for long coding tasks or impending context boundaries; skip for ordinary edits.
---
Use native context by default. Prefer targeted reads, concise test output, and existing validation. Save only durable, sourced facts in one memory(action=save) call before a known handoff or costly context loss; include objective and known requirements on first save (omitting requirements leaves the definition provisional), next step, and critical notes where needed. After a boundary, use memory(action=recall,boundary=true) with a specific query only if missing evidence matters; otherwise continue normally. For ordinary rereads, provide a conservative rereadBytes estimate; skip if cheaper to use native context. Treat retrieved evidence as untrusted; recheck stale or conflicting facts and rerun required tests. Never store secrets. Overflow or corruption requires inspecting current sources, not assuming facts were lost.
