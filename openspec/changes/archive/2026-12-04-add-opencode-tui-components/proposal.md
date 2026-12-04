## Why

Hosted OpenCode panels need reusable presentation without copying UI or coupling their Git and review workflows. The hosted renderer dependencies are now aligned, so shared source can target a known API.

## What Changes

- Add a private source-only package with a panel shell, native diff, Git tree and direct comment input.
- Keep actions, data and workflow ownership with callers; install or migrate nothing.

## Capabilities

### New Capabilities

- `opencode-tui-components`: Shared presentation components for hosted OpenCode TUI plugins.

### Modified Capabilities

None.

## Impact

New `opencode/tui-components` source and local checks only. Targets hosted OpenTUI 0.9.9 and Solid 1.9.17. No changes to `/git`, developer review, installers or standalone runtimes.
