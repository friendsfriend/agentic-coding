## Why

Developers cannot tell which changed files contain feedback without opening them, and the trailing status letter is unexplained. The expanded review actions also look detached from the panel.

## What Changes

- Show distinct per-file counts for agent notes and saved developer line or range comments.
- Explain Git status letters in the review tree area without extending keybind help.
- Match the expanded action row background to the panel without changing interactions or spacing.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `developer-review`: Feedback counts and status legend in the tree, and consistent expanded action-row chrome.

## Impact

Developer-review TUI and opt-in shared GitTree presentation. No editor, diff, persistence, or runtime configuration redesign.
