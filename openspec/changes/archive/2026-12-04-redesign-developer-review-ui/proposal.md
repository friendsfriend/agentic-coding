## Why

The pending composer block puts review controls in the prompt area and splits inspection and feedback across separate views. A dedicated review dialog gives the frozen changes and developer feedback a consistent home.

## What Changes

- Keep a compact above-prompt entry opening one review dialog with implementation summary, changes, and directly editable general feedback.
- Adopt shared tree, native diff and feedback controls; add keyboard tree navigation and visually anchored hunk cues to the shared package.
- Make Finish explicit and draft-safe without changing review authority or outcomes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `developer-review`: Single review dialog, keyboard-first inspection and draft-safe completion.
- `opencode-tui-components`: Opt-in keyboard tree and native hunk cues.

## Impact

Opt-in developer-review TUI and private shared source package; no installer, /git, host upgrade or server trust changes.
