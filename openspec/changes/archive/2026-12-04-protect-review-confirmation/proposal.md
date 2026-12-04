## Why

Opening Finish on mouse-down allows the opening mouse-up to reach the new native confirmation and dismiss or activate it.

## What Changes

- Restore release-based pointer activation for Finish only, retaining the native dialog and focused Enter.
- Keep Minimize and Restore on press and retain draft and review-scope behavior.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `developer-review`: Separate the opening pointer gesture from any native confirmation decision.

## Impact

Developer-review TUI and its local regression test; no dependency, configuration, or RPC changes.
