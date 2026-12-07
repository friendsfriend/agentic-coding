## Why

The configuration-busy refusal does not tell MCP callers what must become idle before retrying safely.

## What Changes

- Explain the actual blocker categories and safe next steps on configuration-busy refusals.
- Preserve the existing rollback and outward `configuration-refresh-invalid` code when shared refresh refuses a confirmed write as busy, and explain that cause safely.

- Preserve the refusal code, global idle requirement and ownership boundaries; do not stop workloads or change user configuration to diagnose a refusal.

## Capabilities

### New Capabilities

### Modified Capabilities

- `mcp-environment-controller`: actionable, scope-safe configuration busy diagnostics.

## Impact

Environment MCP configuration guards, shared controller refresh, tool results, local tests and documentation. No PoC or write-policy changes.
