## Why

Hosted plugins need reusable interaction and presentation patterns beyond the initial review-oriented components without each recreating navigation, output scrolling and action presentation.

## What Changes

- Add a keyboard-selectable list with caller-rendered rows and no mouse activation.
- Add theme-aware status and details presentation, a scrollable output viewer with optional follow, and a display-only action footer with shortcut hints. Hosts dispatch footer actions.
- Preserve host focus, keybinding and dialog ownership and leave existing consumers unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `opencode-tui-components`: Expand the private hosted presentation API beyond the initial four components.

## Impact

Private source exports, documentation and local tests in `opencode/tui-components`; no dependency or installer changes, `/git` or developer-review adoption.
