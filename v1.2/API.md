# v1.2.0 candidate API

The [library exports](index.ts) retain the Store, bounded context APIs and v1.1 memory and activation APIs.

The default MCP catalog exposes `memory`; opt into legacy tools through [configuration](configuration.ts). A memory save may now supply `requirements: string[]` (at most 64 entries of at most 500 UTF-8 bytes). If omitted on the initial save, the requirements definition is provisional; existing checkpoint state and evidence remain durable. Pass the complete list once via an explicit checkpoint or later memory save. `resume` and retrieval report `requirementsPending: true` until finalization. Explicit empty lists finalize the definition. Old unmarked checkpoints, including empty lists, remain immutable. See the [skill](.agents/skills/adaptive-context-optimizer/SKILL.md).

The optional host-side `startupGuidance(paths, capabilities)` accepts only already authorized public paths. Verify the capabilities using the actual worker environment; `parseCapabilities` rejects missing, unexpected, malformed or unavailable Bun entries. Do not pass private path inventories. The controller has no automatic access to Codex's internal context, and the startup text is not implementation evidence.

The root [API guide](../API.md) documents the preserved v1.0 API.
