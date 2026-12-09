## Why

Linked worktrees are execution locations, not separately configured apps. Path-based app identity lets the same repository acquire competing defaults and targets.

## What Changes

- Scope each configured app to its Git repository family, using the primary checkout in configuration.
- **BREAKING** for worktree-scoped or duplicate records: refuse them with actionable diagnostics; never merge or rewrite them automatically.
- Select the shared app from a linked session while keeping synthetic Git browsing entries out of configuration.
- Retain engine worktree execution and explicit targets/profiles.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-environment-controller`: repository-family app identity, validation, diagnosis and worktree inheritance.

## Impact

Environment MCP configuration readers, writes, doctor and capabilities, OpenCode environment forms/session selection, tests and operator documentation. No public schema or runtime adapter change.
