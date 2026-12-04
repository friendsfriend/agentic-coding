## Why

Events is bundled into agent-tree despite having no agent-tree or environment-MCP runtime dependency. Users need independent loading and a compact header consistent with Agents.

## What Changes

- Extract the Events view, snapshot reader and tests to `opencode/plugin/events`, with its own public TUI entrypoint and package gates.
- Remove Events registration from agent-tree and preserve agent-tree behavior.
- Title the new section `Events` and put its existing Refresh control on the same header row. Do not invent filter tabs.
- Limit watch reads and visible rows to the currently open session; clear the previous snapshot on navigation.
- Update installation, workflow checks and documentation to support both plugins independently without duplicate mounting.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `event-watch-sidebar`: Independent plugin loading, compact Events header, and exact open-session ownership.

## Impact

Agent-tree and new events packages, repository installer/configuration generation and related tests/docs. No environment-MCP behavior or user-global configuration changes. Manual snapshot, privacy, and read-only contracts remain unchanged.
