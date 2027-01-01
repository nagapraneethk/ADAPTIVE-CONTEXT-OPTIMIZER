# Suggested contributor issues

These are candidate work items, not existing GitHub issues. Open them only after maintainer review.

| Issue | Scope | Acceptance criteria |
|---|---|---|
| Improve troubleshooting on Windows | Installer and doctor path handling | Add Windows CI fixtures; do not claim native support until tested. |
| Native Claude Code round trip | Verify actual modern Claude Code client | Record tested client version; exact synthetic finding/source round trip; no paid benchmark needed just for registration. |
| Native Cursor round trip | Verify actual Cursor MCP settings | Record tested version, project scoping, and exact synthetic recall. |
| Gemini CLI native round trip | Validate the adapter with a modern client | Verify tool discovery, approval behavior, and synthetic recall. |
| OpenCode native round trip | Validate documented config against pinned OpenCode | Check configuration format, tool list, and synthetic recall. |
| Independent benchmark replication | Reproduce current matched controls | Retain all attempts, pinned protocol, independent grading and sanitized receipts. |
| Improve documentation accessibility | Keyboard, contrast, responsive layouts | Ensure navigation and benchmark tables remain usable at narrow widths. |

### Maintainer workflow
Respond to reproducible bugs, invite independent measurement rather than stars, and keep compatibility claims version-specific. Use `good first issue` only for bounded tasks with clear acceptance criteria; live benchmark replication may need more experienced contributors. Do not require any contributor to expose secrets or spend inference credits without consent.
