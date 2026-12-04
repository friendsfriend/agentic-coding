## Why

The Environment sidebar waits for an SSE snapshot before checking apps, so push failure can hide otherwise observable inventory. A single generic observation error also hides known incompatibility and authorization failures.

## What Changes

- Initialize the current workspace’s read-only app inventory without waiting for push.
- Display safe, actionable observation failures separately from push health and genuinely unknown app state.
- Hand off a narrowly scoped disposable normal-stop/restart acceptance procedure without claiming live validation.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `environment-push-observability`: independent inventory initialization and actionable observation results.

## Impact

Environment OpenCode sidebar, its existing controller read boundary, local tests and acceptance documentation. No generic Events sidebar, new automation/notification, preferences, runtime authority, or resource ownership changes.
