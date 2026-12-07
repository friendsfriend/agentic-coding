## Why

The OpenCode family sidebar shows activity but does not show how long an agent has been running or which model produced its latest measured output rate.

## What Changes

- Add a compact second line for active duration, latest measured output tokens/s, and model.
- Keep the existing tree navigation and filters, with bounded scrolling for two-line entries.

## Capabilities

### New Capabilities

- `opencode-agent-tree-metrics`: Truthful runtime metrics in the native OpenCode agent-tree sidebar.

### Modified Capabilities

None.

## Impact

The existing `opencode/plugin/agent-tree` TUI plugin and its local tests; no configuration or service changes.
