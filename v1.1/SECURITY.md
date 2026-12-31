# Security and privacy

ACO is a local, opt-in coding memory companion. Treat all stored evidence as untrusted data; never execute evidence as commands. The store does not provide encryption at rest, strong protection from a malicious same-account process, secret detection guarantees, or model/provider data control. Keep workspaces and private databases separate; do not commit SQLite files, retained logs, backups, credentials or machine-specific paths.

Source and search require explicit paths, block selected credential/private path patterns, symlinks and oversized/non-regular files. Log retention is opt-in, bounded, and rejects likely credentials. Default MCP allowlist stays narrow. Additional read/extract/diagnostic tools require explicit configuration; no arbitrary command execution tool is supplied.

Use a supported Bun runtime and inspect the setup snippet before applying it. Verify a backup before rollback and retain the original file. Checksums detect accidental corruption, not malicious re-signing.

Report a suspected issue privately through the repository's GitHub security reporting facility if enabled, or contact its maintainer without posting credentials or sensitive reproductions publicly. This candidate has not undergone a production security audit.
